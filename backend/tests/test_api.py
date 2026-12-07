"""End-to-end API checks. Run from backend/:  python -m pytest -q   (uses a throwaway SQLite database)."""
import os
import tempfile
import time
from datetime import datetime, timedelta, timezone

_db = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_db}"
os.environ["JWT_SECRET"] = "test-secret"

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi.testclient import TestClient
from jose import jwt

from app import firebase_auth
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import User
from app.security import hash_password


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def default_admin(client):
    r = client.post("/api/auth/login", json={"email": "admin123@surplusreach.com", "password": "admin123"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["name"] == "Admin123" and r.json()["user"]["role"] == "admin"
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def register(client, email, role, name=None, org=None):
    r = client.post("/api/auth/register", json={"name": name or email.split("@")[0], "email": email, "password": "password123", "role": role, "organization_name": org})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json()["user"]


def future(hours=5):
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat().replace("+00:00", "Z")


def donation_body(**kw):
    return {"food_name": "Veg biryani", "food_type": "cooked meal", "quantity": 40, "unit": "meals", "dietary_info": "veg", "expiry_time": future(), "pickup_address": "14 Church Street, Bengaluru", "lat": 12.97, "lng": 77.6, **kw}


def test_full_redistribution_flow(client):
    admin = default_admin(client)
    donor, donor_u = register(client, "donor@x.org", "donor", org="Juniper & Co.")
    ngo, ngo_u = register(client, "ngo@x.org", "ngo", org="Second Harvest")
    vol, vol_u = register(client, "vol@x.org", "volunteer", name="Jordan Davis")

    # admin was told a new NGO is waiting
    assert any("waiting for verification" in n["message"] for n in client.get("/api/notifications", headers=admin).json())

    # role checks
    assert client.post("/api/donations", json=donation_body(), headers=ngo).status_code == 403
    r = client.post("/api/donations", json=donation_body(), headers=donor)
    assert r.status_code == 201 and r.json()["donor_name"] == "Juniper & Co."
    assert r.json()["expiry_time"].endswith("Z")
    did = r.json()["id"]
    assert client.post("/api/donations", json=donation_body(expiry_time=future(-1)), headers=donor).status_code == 422

    # unverified NGO cannot claim; admin verifies
    assert client.post(f"/api/claims?donation_id={did}", headers=ngo).status_code == 403
    assert client.patch(f"/api/admin/users/{ngo_u['id']}/verify", headers=donor).status_code == 403
    assert client.patch(f"/api/admin/users/{ngo_u['id']}/verify", headers=admin).json()["is_verified"] is True

    # NGO profile address powers the drop-off point
    assert client.patch("/api/auth/me", json={"address": "5 MG Road, Bengaluru", "lat": 12.975, "lng": 77.61}, headers=ngo).json()["address"].startswith("5 MG")

    assert [d["id"] for d in client.get("/api/donations", headers=ngo).json()] == [did]
    claim = client.post(f"/api/claims?donation_id={did}", headers=ngo)
    assert claim.status_code == 201
    c = claim.json()
    assert c["ngo_name"] == "Second Harvest" and c["ngo_address"].startswith("5 MG") and c["donation"]["donor_name"] == "Juniper & Co."
    assert client.post(f"/api/claims?donation_id={did}", headers=ngo).status_code == 409
    assert client.get("/api/donations", headers=ngo).json() == []

    # volunteer sees the open task and accepts it
    open_tasks = client.get("/api/pickups/available", headers=vol).json()
    assert [t["id"] for t in open_tasks] == [c["id"]]
    assert client.post(f"/api/claims/{c['id']}/accept", headers=ngo).status_code == 403
    accepted = client.post(f"/api/claims/{c['id']}/accept", headers=vol)
    assert accepted.status_code == 200 and accepted.json()["status"] == "assigned" and accepted.json()["volunteer_name"] == "Jordan Davis"
    assert client.post(f"/api/claims/{c['id']}/accept", headers=vol).status_code == 409
    assert client.get("/api/pickups/available", headers=vol).json() == []

    # handover code: wrong then right, and brute-force lock
    code = client.post(f"/api/donations/{did}/pickup-code", headers=donor).json()["pickup_code"]
    assert len(code) == 6
    wrong = "000000" if code != "000000" else "111111"
    assert client.post(f"/api/claims/{c['id']}/deliver", headers=vol).status_code == 409
    assert client.post(f"/api/claims/{c['id']}/pickup", json={"code": wrong}, headers=vol).status_code == 422
    assert client.post(f"/api/claims/{c['id']}/pickup", json={"code": code}, headers=vol).json()["status"] == "in_transit"
    done = client.post(f"/api/claims/{c['id']}/deliver", headers=vol)
    assert done.json()["status"] == "completed" and done.json()["donation"]["status"] == "completed"

    # impact numbers and notifications reflect the delivery
    for headers in (donor, ngo, vol, admin):
        s = client.get("/api/analytics/summary", headers=headers).json()
        assert s["completed"] == 1 and s["meals"] == 40 and s["kg_rescued"] == 14.0
        assert len(s["series"]) == 7 and s["series"][-1]["meals"] == 40
    assert client.get("/api/analytics/summary", headers=admin).json()["users"]["ngo"] == 1
    msgs = [n["message"] for n in client.get("/api/notifications", headers=donor).json()]
    assert any("reserved" in m for m in msgs) and any("reached" in m for m in msgs)
    assert client.post("/api/notifications/read-all", headers=donor).status_code == 204
    assert all(n["read_status"] for n in client.get("/api/notifications", headers=donor).json())

    log = client.get("/api/admin/audit", headers=admin).json()
    assert log[0]["action"] == "claim.delivered" and log[0]["actor_name"] == "Jordan Davis"


def test_ngo_assigns_cancels_and_donor_edits(client):
    donor, _ = register(client, "d2@x.org", "donor")
    ngo, _ = register(client, "n2@x.org", "ngo")
    vol, vu = register(client, "v2@x.org", "volunteer")
    with SessionLocal() as db:
        db.query(User).filter(User.email == "n2@x.org").update({"is_verified": True}); db.commit()
    did = client.post("/api/donations", json=donation_body(food_name="Bread"), headers=donor).json()["id"]
    upd = client.put(f"/api/donations/{did}", json=donation_body(food_name="Fresh bread", quantity=10), headers=donor)
    assert upd.json()["food_name"] == "Fresh bread"
    cid = client.post(f"/api/claims?donation_id={did}", headers=ngo).json()["id"]
    assert client.put(f"/api/donations/{did}", json=donation_body(), headers=donor).status_code == 409
    assert client.patch(f"/api/claims/{cid}/assign", json={"volunteer_id": vu["id"]}, headers=ngo).json()["status"] == "assigned"
    assert any("assigned you" in n["message"] for n in client.get("/api/notifications", headers=vol).json())
    assert client.delete(f"/api/claims/{cid}", headers=ngo).status_code == 204
    assert client.get("/api/donations", headers=ngo).json()[0]["status"] == "available"
    assert client.delete(f"/api/donations/{did}", headers=donor).status_code == 204


def test_pickup_code_lockout(client):
    donor, _ = register(client, "d3@x.org", "donor")
    ngo, _ = register(client, "n3@x.org", "ngo")
    vol, _ = register(client, "v3@x.org", "volunteer")
    with SessionLocal() as db:
        db.query(User).filter(User.email == "n3@x.org").update({"is_verified": True}); db.commit()
    did = client.post("/api/donations", json=donation_body(), headers=donor).json()["id"]
    cid = client.post(f"/api/claims?donation_id={did}", headers=ngo).json()["id"]
    client.post(f"/api/claims/{cid}/accept", headers=vol)
    codes = [client.post(f"/api/claims/{cid}/pickup", json={"code": "12345" + str(i)}, headers=vol).status_code for i in range(7)]
    assert 429 in codes


# ------------------------------------------------------------ Firebase
@pytest.fixture()
def firebase(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test")])
    now = datetime.now(timezone.utc)
    cert = x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1).not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1)).sign(key, hashes.SHA256())
    pem = cert.public_bytes(serialization.Encoding.PEM).decode()
    private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    monkeypatch.setattr(settings, "firebase_project_id", "demo-project")
    monkeypatch.setattr(firebase_auth, "_load_certs", lambda: {"kid1": pem})

    def make(uid="uid-1", email="new@x.org", verified=True, aud="demo-project", exp=3600, name="Priya Nair"):
        claims = {"sub": uid, "email": email, "email_verified": verified, "name": name, "aud": aud, "iss": f"https://securetoken.google.com/{aud}", "iat": int(time.time()), "exp": int(time.time()) + exp, "firebase": {"sign_in_provider": "google.com"}}
        return jwt.encode(claims, private, algorithm="RS256", headers={"kid": "kid1"})
    return make


def test_firebase_sign_in(client, firebase):
    # brand-new user must pick a role first
    r = client.post("/api/auth/firebase", json={"id_token": firebase()})
    assert r.status_code == 428
    r = client.post("/api/auth/firebase", json={"id_token": firebase(), "role": "admin"})
    assert r.status_code == 428  # admin can never be self-selected
    r = client.post("/api/auth/firebase", json={"id_token": firebase(), "role": "ngo", "organization_name": "Hope Kitchen"})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["role"] == "ngo" and body["user"]["is_verified"] is False and body["user"]["name"] == "Priya Nair"
    # our own session token works on protected routes
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"}).json()["email"] == "new@x.org"
    # signing in again returns the same account and keeps its role
    again = client.post("/api/auth/firebase", json={"id_token": firebase(), "role": "donor"}).json()
    assert again["user"]["id"] == body["user"]["id"] and again["user"]["role"] == "ngo"


def test_firebase_rejects_bad_tokens(client, firebase):
    assert client.post("/api/auth/firebase", json={"id_token": firebase(verified=False, uid="u2", email="u2@x.org"), "role": "donor"}).status_code == 403
    assert client.post("/api/auth/firebase", json={"id_token": firebase(aud="other-project", uid="u3", email="u3@x.org"), "role": "donor"}).status_code == 401
    assert client.post("/api/auth/firebase", json={"id_token": firebase(exp=-60, uid="u4", email="u4@x.org"), "role": "donor"}).status_code == 401
    assert client.post("/api/auth/firebase", json={"id_token": "garbage", "role": "donor"}).status_code == 401
    # same verified email, different Firebase uid than the one already linked
    client.post("/api/auth/firebase", json={"id_token": firebase(uid="uid-A", email="shared@x.org"), "role": "donor"})
    assert client.post("/api/auth/firebase", json={"id_token": firebase(uid="uid-B", email="shared@x.org"), "role": "donor"}).status_code == 409


def test_firebase_links_existing_verified_email(client, firebase):
    register(client, "legacy@x.org", "volunteer")
    r = client.post("/api/auth/firebase", json={"id_token": firebase(uid="uid-L", email="legacy@x.org")})
    assert r.status_code == 200 and r.json()["user"]["role"] == "volunteer"


def test_firebase_not_configured(client, monkeypatch):
    monkeypatch.setattr(settings, "firebase_project_id", "")
    assert client.post("/api/auth/firebase", json={"id_token": "x"}).status_code == 503


# ------------------------------------------------------------ Gemini
def test_assistant_unconfigured_then_mocked(client, monkeypatch):
    headers, _ = register(client, "chat@x.org", "donor", name="Chat Donor")
    monkeypatch.setattr(settings, "gemini_api_key", "")
    assert client.post("/api/assistant/chat", json={"message": "hi"}, headers=headers).status_code == 503

    import httpx
    from app import services
    seen = {}

    class FakeResponse:
        status_code = 200
        text = ""
        def json(self): return {"candidates": [{"content": {"parts": [{"text": "hidden thoughts", "thought": True}, {"text": "Keep hot food above 60°C."}]}}]}

    class FakeClient:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
        async def post(self, url, headers=None, json=None):
            seen.update(url=url, headers=headers, body=json); return FakeResponse()

    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(services.httpx, "AsyncClient", FakeClient)
    r = client.post("/api/assistant/chat", json={"message": "How hot?"}, headers=headers)
    assert r.json()["reply"] == "Keep hot food above 60°C."
    assert seen["headers"]["x-goog-api-key"] == "test-key" and "key=" not in seen["url"]
    assert "gemini-3.5-flash-lite" in seen["url"]
    assert "Chat Donor" in seen["body"]["systemInstruction"]["parts"][0]["text"] and seen["body"]["contents"][-1]["role"] == "user"
    hist = client.get("/api/assistant/history", headers=headers).json()
    assert [m["role"] for m in hist] == ["user", "assistant"]
    assert client.delete("/api/assistant/history", headers=headers).status_code == 204
    assert client.get("/api/assistant/history", headers=headers).json() == []


# ------------------------------------------------------------ Admin powers
def test_admin_cap_and_account_deletion(client):
    admin = default_admin(client)
    donor, du = register(client, "gone-donor@x.org", "donor", org="Gone Cafe")
    ngo, nu = register(client, "gone-ngo@x.org", "ngo", org="Gone NGO")
    vol, vu = register(client, "gone-vol@x.org", "volunteer")
    with SessionLocal() as db:
        db.query(User).filter(User.email == "gone-ngo@x.org").update({"is_verified": True}); db.commit()

    # only admins can add admins, and only one more is allowed
    assert client.post("/api/admin/admins", json={"name": "Nope", "email": "nope@x.org", "password": "password123"}, headers=donor).status_code == 403
    second = client.post("/api/admin/admins", json={"name": "Second Admin", "email": "second@x.org", "password": "password123"}, headers=admin)
    assert second.status_code == 201 and second.json()["role"] == "admin"
    assert client.post("/api/admin/admins", json={"name": "Third", "email": "third@x.org", "password": "password123"}, headers=admin).status_code == 409
    assert client.post("/api/auth/login", json={"email": "second@x.org", "password": "password123"}).status_code == 200

    # volunteer deleted mid-pickup: task reopens for others
    did = client.post("/api/donations", json=donation_body(), headers=donor).json()["id"]
    cid = client.post(f"/api/claims?donation_id={did}", headers=ngo).json()["id"]
    client.post(f"/api/claims/{cid}/accept", headers=vol)
    assert client.delete(f"/api/admin/users/{vu['id']}", headers=donor).status_code == 403
    assert client.delete(f"/api/admin/users/{vu['id']}", headers=admin).status_code == 204
    assert client.post("/api/auth/login", json={"email": "gone-vol@x.org", "password": "password123"}).status_code == 401
    claim = client.get("/api/claims", headers=ngo).json()[0]
    assert claim["status"] == "claimed" and claim["volunteer_id"] is None

    # NGO deleted: reservation released, donation visible again
    assert client.delete(f"/api/admin/users/{nu['id']}", headers=admin).status_code == 204
    assert client.get("/api/donations", headers=donor).json()[0]["status"] == "available"
    assert any("cancelled" in n["message"] for n in client.get("/api/notifications", headers=donor).json())

    # donor deleted: their listings go with them
    assert client.delete(f"/api/admin/users/{du['id']}", headers=admin).status_code == 204
    assert not any(u["email"] == "gone-donor@x.org" for u in client.get("/api/admin/users", headers=admin).json())

    # cannot delete yourself; deleting the second admin frees the slot
    me = client.get("/api/auth/me", headers=admin).json()
    assert client.delete(f"/api/admin/users/{me['id']}", headers=admin).status_code == 409
    assert client.delete(f"/api/admin/users/{second.json()['id']}", headers=admin).status_code == 204
    assert client.post("/api/admin/admins", json={"name": "Again", "email": "again@x.org", "password": "password123"}, headers=admin).status_code == 201
    assert client.delete("/api/admin/users/999999", headers=admin).status_code == 404


def test_analytics_days_use_ist(client):
    from app.main import IST
    headers, _ = register(client, "ist@x.org", "donor")
    days = client.get("/api/analytics/summary", headers=headers).json()["series"]
    assert days[-1]["date"] == datetime.now(IST).date().isoformat()


# ------------------------------------------------------------ Free assistants
def test_free_assistant_fallback(client, monkeypatch):
    from app import services
    headers, _ = register(client, "multi@x.org", "ngo", org="Multi")
    for key in ("gemini_api_key", "groq_api_key", "openrouter_api_key"): monkeypatch.setattr(settings, key, "")
    monkeypatch.setattr(settings, "ollama_model", "")
    assert client.get("/api/assistant/providers", headers=headers).json()["providers"] == []
    assert client.post("/api/assistant/chat", json={"message": "hi"}, headers=headers).status_code == 503

    monkeypatch.setattr(settings, "gemini_api_key", "g"); monkeypatch.setattr(settings, "groq_api_key", "q"); monkeypatch.setattr(settings, "openrouter_api_key", "o")
    assert [p["id"] for p in client.get("/api/assistant/providers", headers=headers).json()["providers"]] == ["gemini", "groq", "openrouter"]
    calls = []

    class R:
        def __init__(self, code, body): self.status_code, self._b, self.text = code, body, ""
        def json(self): return self._b

    class Fake:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
        async def post(self, url, headers=None, json=None):
            calls.append(url)
            if "generativelanguage" in url: return R(429, {})          # Gemini rate limited
            if "groq" in url: return R(200, {"choices": [{"message": {"content": "Groq says keep it hot."}}]})
            return R(200, {"choices": [{"message": {"content": "OpenRouter answer"}}]})

    monkeypatch.setattr(services.httpx, "AsyncClient", Fake)
    r = client.post("/api/assistant/chat", json={"message": "hi"}, headers=headers).json()
    assert r == {"reply": "Groq says keep it hot.", "provider": "groq"} and "generativelanguage" in calls[0]
    calls.clear()
    r = client.post("/api/assistant/chat", json={"message": "hi", "provider": "openrouter"}, headers=headers).json()
    assert r["provider"] == "openrouter" and len(calls) == 1
    # Ollama needs no key
    monkeypatch.setattr(settings, "ollama_model", "llama3.2")
    assert "ollama" in [p["id"] for p in client.get("/api/assistant/providers", headers=headers).json()["providers"]]
