"""Verify Firebase Authentication ID tokens without the Firebase Admin SDK.

Firebase signs ID tokens with rotating Google keys. We fetch the public X.509 certificates, cache them
for as long as Google allows, and check signature, audience, issuer and expiry with python-jose.
"""
import re
import time
import threading
import httpx
from fastapi import HTTPException
from jose import JWTError, jwt
from .config import settings

CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_cache: dict = {"expires": 0.0, "certs": {}}
_lock = threading.Lock()


def _load_certs() -> dict:
    with _lock:
        if _cache["certs"] and _cache["expires"] > time.time():
            return _cache["certs"]
        try:
            response = httpx.get(CERTS_URL, timeout=10)
            response.raise_for_status()
        except httpx.HTTPError:
            if _cache["certs"]:
                return _cache["certs"]
            raise HTTPException(503, "Could not reach Google to verify your sign-in. Please try again.")
        match = re.search(r"max-age=(\d+)", response.headers.get("cache-control", ""))
        _cache["certs"] = response.json()
        _cache["expires"] = time.time() + (int(match.group(1)) if match else 3600)
        return _cache["certs"]


def verify_firebase_token(id_token: str) -> dict:
    project_id = settings.firebase_project_id
    if not project_id:
        raise HTTPException(503, "Firebase sign-in is not configured on the server")
    invalid = HTTPException(401, "Your sign-in could not be verified. Please sign in again.")
    try:
        header = jwt.get_unverified_header(id_token)
        cert = _load_certs().get(header.get("kid"))
        if header.get("alg") != "RS256" or not cert:
            raise invalid
        claims = jwt.decode(id_token, cert, algorithms=["RS256"], audience=project_id, issuer=f"https://securetoken.google.com/{project_id}")
    except JWTError:
        raise invalid
    if not claims.get("sub") or len(claims["sub"]) > 128:
        raise invalid
    return claims
