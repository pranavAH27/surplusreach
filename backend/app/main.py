import hmac
import hashlib
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from secrets import randbelow, token_urlsafe
from urllib.parse import urlsplit
from sqlalchemy import func, inspect, text
from sqlalchemy.orm import Session, joinedload
from fastapi import FastAPI, BackgroundTasks, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from .config import settings
from .database import Base, SessionLocal, engine, get_db
from .firebase_auth import verify_firebase_token
from .models import User, Donation, Claim, ChatMessage, AuditLog, Notification, PushSubscription
from .schemas import (UserCreate, UserOut, ProfileUpdate, Login, FirebaseLogin, Token, DonationCreate, DonationOut, ClaimOut,
                      AssignVolunteer, PickupVerification, NotificationOut, PushSubscriptionIn, PushUnsubscribeIn, AssistantRequest, AdminCreate)
from .security import hash_password, verify_password, create_access_token, current_user, require_roles
from .services import distance_km, geocode, ask_ai, configured_providers, build_system_prompt, estimate_kg, estimate_meals
from .push import send_new_donation_push

SELF_SERVE_ROLES = {"donor", "ngo", "volunteer"}
IST = timezone(timedelta(hours=5, minutes=30), "IST")  # India Standard Time: used for day boundaries on dashboards


def utcnow() -> datetime:
    """Naive UTC timestamp, matching how datetimes are stored."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def migrate():
    """Create missing tables and add columns introduced after the first release."""
    Base.metadata.create_all(bind=engine)
    columns = {c["name"] for c in inspect(engine).get_columns("users")}
    if "firebase_uid" not in columns:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ADD COLUMN firebase_uid VARCHAR(128) NULL"))
            conn.execute(text("CREATE UNIQUE INDEX ux_users_firebase_uid ON users (firebase_uid)"))


def ensure_default_admin():
    email = settings.default_admin_email.strip().lower()
    if not email:
        return
    with SessionLocal() as db:
        if not db.query(User).filter(func.lower(User.email) == email).first():
            db.add(User(name=settings.default_admin_name, email=email, password_hash=hash_password(settings.default_admin_password), role="admin", is_verified=True))
            db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    migrate()
    ensure_default_admin()
    yield


app = FastAPI(title="SurplusReach API", version="1.1.0", description="Surplus food redistribution and NGO coordination API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=[x.strip() for x in settings.cors_origins.split(",") if x.strip()], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

CLAIM_LOAD = [joinedload(Claim.donation).joinedload(Donation.donor), joinedload(Claim.ngo), joinedload(Claim.volunteer)]


def claim_query(db: Session):
    return db.query(Claim).options(*CLAIM_LOAD)


def audit(db: Session, actor: User | None, action: str, entity: str | None = None, entity_id: int | None = None, details: dict | None = None):
    db.add(AuditLog(actor_id=actor.id if actor else None, action=action, entity_type=entity, entity_id=entity_id, details=details))


def notify(db: Session, user_id: int | None, message: str, kind: str = "info"):
    if user_id:
        db.add(Notification(user_id=user_id, kind=kind, message=message[:500]))


def expire_stale(db: Session):
    db.query(Donation).filter(Donation.status == "available", Donation.expiry_time <= utcnow()).update({"status": "expired"}, synchronize_session=False)
    db.commit()


# ---------------------------------------------------------------- health & auth
@app.get("/api/health")
def health():
    return {"status": "ok", "service": "surplusreach", "firebase": bool(settings.firebase_project_id), "assistants": [p["id"] for p in configured_providers()], "maps": bool(settings.google_maps_api_key)}


@app.post("/api/auth/register", response_model=Token, status_code=201)
def register(payload: UserCreate, db: Session = Depends(get_db)):
    if payload.role not in SELF_SERVE_ROLES:
        raise HTTPException(422, "Role must be donor, ngo, or volunteer")
    email = payload.email.lower()
    if db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(409, "Email already registered")
    user = User(name=payload.name, email=email, password_hash=hash_password(payload.password), role=payload.role, organization_name=payload.organization_name, phone=payload.phone, address=payload.address, lat=payload.lat, lng=payload.lng, is_verified=payload.role != "ngo")
    db.add(user); db.flush()
    announce_new_member(db, user)
    db.commit(); db.refresh(user)
    return Token(access_token=create_access_token(user), user=user)


def announce_new_member(db: Session, user: User):
    if user.role == "ngo":
        for admin in db.query(User).filter(User.role == "admin").all():
            notify(db, admin.id, f"{user.organization_name or user.name} registered and is waiting for verification.", "verification")


@app.post("/api/auth/login", response_model=Token)
def login(payload: Login, db: Session = Depends(get_db)):
    user = db.query(User).filter(func.lower(User.email) == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    if payload.role and user.role != payload.role:
        raise HTTPException(401, "This account is registered as a different user type")
    return Token(access_token=create_access_token(user), user=user)


@app.post("/api/auth/firebase", response_model=Token)
def firebase_login(payload: FirebaseLogin, db: Session = Depends(get_db)):
    """Exchange a verified Firebase ID token (email/password or Google) for a SurplusReach session token."""
    claims = verify_firebase_token(payload.id_token)
    email = (claims.get("email") or "").lower()
    if not email:
        raise HTTPException(422, "Your account has no email address")
    if not claims.get("email_verified"):
        raise HTTPException(403, "Please verify your email address first. Check your inbox for the link.")
    uid = claims["sub"]
    user = db.query(User).filter(User.firebase_uid == uid).first() or db.query(User).filter(func.lower(User.email) == email).first()
    if user:
        if user.firebase_uid and user.firebase_uid != uid:
            raise HTTPException(409, "This email is linked to a different sign-in")
        if not user.firebase_uid:
            user.firebase_uid = uid; db.commit()
    else:
        if payload.role not in SELF_SERVE_ROLES:
            raise HTTPException(428, "role_required")
        name = (payload.name or claims.get("name") or email.split("@")[0]).strip()[:120]
        if len(name) < 2:
            name = email.split("@")[0]
        user = User(name=name, email=email, firebase_uid=uid, password_hash=hash_password(token_urlsafe(32)), role=payload.role, organization_name=payload.organization_name, is_verified=payload.role != "ngo")
        db.add(user); db.flush()
        announce_new_member(db, user)
        audit(db, user, "user.registered", "user", user.id, {"provider": (claims.get("firebase") or {}).get("sign_in_provider")})
        db.commit(); db.refresh(user)
    return Token(access_token=create_access_token(user), user=user)


@app.get("/api/auth/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@app.patch("/api/auth/me", response_model=UserOut)
def update_me(payload: ProfileUpdate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    for key, value in payload.model_dump(exclude_unset=True).items():
        if key == "organization_name" and user.role == "volunteer":
            continue
        setattr(user, key, value)
    audit(db, user, "profile.updated", "user", user.id); db.commit(); db.refresh(user)
    return user


# ---------------------------------------------------------------- donations
@app.get("/api/donations", response_model=list[DonationOut])
def list_donations(status: str | None = None, dietary: str | None = None, urgency_hours: int | None = Query(None, ge=1, le=168), lat: float | None = None, lng: float | None = None, radius_km: float = Query(30, gt=0, le=500), db: Session = Depends(get_db), user: User = Depends(current_user)):
    expire_stale(db)
    query = db.query(Donation).options(joinedload(Donation.donor))
    if user.role == "donor": query = query.filter(Donation.donor_id == user.id)
    elif user.role in {"ngo", "volunteer"}: query = query.filter(Donation.status == "available")
    if status and user.role in {"donor", "admin"}: query = query.filter(Donation.status == status)
    if dietary: query = query.filter(Donation.dietary_info == dietary)
    if urgency_hours: query = query.filter(Donation.expiry_time <= utcnow() + timedelta(hours=urgency_hours))
    rows = query.order_by(Donation.expiry_time.asc()).all()
    if lat is not None and lng is not None:
        rows = [row for row in rows if row.lat is not None and row.lng is not None and distance_km(lat, lng, float(row.lat), float(row.lng)) <= radius_km]
    return rows


def validate_donation(payload: DonationCreate):
    if payload.expiry_time <= utcnow(): raise HTTPException(422, "Use-by time must be in the future")
    if payload.food_type not in {"cooked meal", "raw produce", "bakery", "packaged"} or payload.dietary_info not in {"veg", "non-veg", "vegan"}:
        raise HTTPException(422, "Invalid food type or dietary value")


@app.post("/api/donations", response_model=DonationOut, status_code=201)
def create_donation(payload: DonationCreate, background_tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Depends(require_roles("donor"))):
    validate_donation(payload)
    item = Donation(**payload.model_dump(), donor_id=user.id, status="available")
    db.add(item); db.flush(); audit(db, user, "donation.created", "donation", item.id)
    for ngo in db.query(User).filter(User.role == "ngo", User.is_verified.is_(True)).all():
        notify(db, ngo.id, f'New food donation: "{item.food_name}" is available. Open Find food to view it.', "donation")
    db.commit(); db.refresh(item)
    background_tasks.add_task(send_new_donation_push, item.food_name)
    return item


@app.get("/api/donations/{donation_id}", response_model=DonationOut)
def get_donation(donation_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    item = db.get(Donation, donation_id)
    if not item: raise HTTPException(404, "Donation not found")
    if user.role == "donor" and item.donor_id != user.id: raise HTTPException(403, "Not your donation")
    return item


@app.put("/api/donations/{donation_id}", response_model=DonationOut)
def update_donation(donation_id: int, payload: DonationCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("donor"))):
    item = db.get(Donation, donation_id)
    if not item or item.donor_id != user.id: raise HTTPException(404, "Donation not found")
    if item.status != "available": raise HTTPException(409, "Only available donations can be edited")
    validate_donation(payload)
    for key, value in payload.model_dump().items(): setattr(item, key, value)
    audit(db, user, "donation.updated", "donation", item.id); db.commit(); db.refresh(item)
    return item


@app.delete("/api/donations/{donation_id}", status_code=204)
def delete_donation(donation_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("donor"))):
    item = db.get(Donation, donation_id)
    if not item or item.donor_id != user.id: raise HTTPException(404, "Donation not found")
    if item.status not in {"available", "expired"}: raise HTTPException(409, "Only available or expired donations can be removed")
    if db.query(Claim).filter(Claim.donation_id == item.id).first():
        item.status = "expired"  # keep history for claims that referenced it
    else:
        db.delete(item)
    audit(db, user, "donation.deleted", "donation", donation_id); db.commit()


@app.post("/api/donations/{donation_id}/pickup-code")
def get_pickup_code(donation_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("donor"))):
    item = db.get(Donation, donation_id)
    if not item or item.donor_id != user.id: raise HTTPException(404, "Donation not found")
    claim = db.query(Claim).filter(Claim.donation_id == donation_id, Claim.status.in_(["claimed", "assigned", "in_transit"])).first()
    if not claim: raise HTTPException(409, "Donation has no active claim")
    if not item.pickup_code:
        item.pickup_code = f"{randbelow(1_000_000):06d}"; db.commit()
    return {"pickup_code": item.pickup_code}


# ---------------------------------------------------------------- claims & pickups
@app.post("/api/claims", response_model=ClaimOut, status_code=201)
def claim_donation(donation_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("ngo"))):
    if not user.is_verified: raise HTTPException(403, "Your organisation is awaiting verification by an administrator")
    item = db.query(Donation).filter(Donation.id == donation_id).with_for_update().first()
    if not item or item.status != "available": raise HTTPException(409, "Donation is no longer available")
    if item.expiry_time <= utcnow():
        item.status = "expired"; db.commit(); raise HTTPException(409, "Donation has expired")
    item.status = "claimed"
    item.pickup_code = f"{randbelow(1_000_000):06d}"
    claim = Claim(donation_id=item.id, ngo_id=user.id, status="claimed")
    db.add(claim); db.flush()
    notify(db, item.donor_id, f"{user.organization_name or user.name} reserved \"{item.food_name}\". Share the handover code with the volunteer at pickup.", "claim")
    audit(db, user, "claim.created", "claim", claim.id); db.commit()
    return db.get(Claim, claim.id, options=CLAIM_LOAD)


@app.get("/api/claims", response_model=list[ClaimOut])
def list_claims(db: Session = Depends(get_db), user: User = Depends(current_user)):
    query = claim_query(db)
    if user.role == "ngo": query = query.filter(Claim.ngo_id == user.id)
    elif user.role == "volunteer": query = query.filter(Claim.volunteer_id == user.id)
    elif user.role == "donor": query = query.join(Donation, Claim.donation_id == Donation.id).filter(Donation.donor_id == user.id)
    return query.order_by(Claim.claimed_at.desc()).all()


@app.get("/api/pickups/available", response_model=list[ClaimOut])
def available_pickups(db: Session = Depends(get_db), user: User = Depends(require_roles("volunteer"))):
    """Reserved donations that still need a volunteer."""
    return claim_query(db).filter(Claim.status == "claimed", Claim.volunteer_id.is_(None)).order_by(Claim.claimed_at.asc()).all()


@app.post("/api/claims/{claim_id}/accept", response_model=ClaimOut)
def accept_pickup(claim_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("volunteer"))):
    claim = db.query(Claim).filter(Claim.id == claim_id).with_for_update().first()
    if not claim or claim.status != "claimed" or claim.volunteer_id is not None:
        raise HTTPException(409, "This pickup has already been taken")
    claim.volunteer_id = user.id; claim.status = "assigned"
    food = claim.donation.food_name
    notify(db, claim.ngo_id, f"{user.name} accepted the pickup for \"{food}\".", "pickup")
    notify(db, claim.donation.donor_id, f"{user.name} will collect \"{food}\".", "pickup")
    audit(db, user, "claim.volunteer_accepted", "claim", claim.id); db.commit()
    return db.get(Claim, claim_id, options=CLAIM_LOAD)


@app.get("/api/volunteers", response_model=list[UserOut])
def list_volunteers(db: Session = Depends(get_db), user: User = Depends(require_roles("ngo"))):
    return db.query(User).filter(User.role == "volunteer", User.is_verified.is_(True)).order_by(User.name.asc()).all()


@app.delete("/api/claims/{claim_id}", status_code=204)
def cancel_claim(claim_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("ngo"))):
    claim = claim_query(db).filter(Claim.id == claim_id, Claim.ngo_id == user.id).first()
    if not claim: raise HTTPException(404, "Claim not found")
    if claim.status in {"in_transit", "completed", "cancelled"}: raise HTTPException(409, "This pickup can no longer be cancelled")
    claim.status = "cancelled"
    claim.donation.pickup_code = None
    claim.donation.status = "available" if claim.donation.expiry_time > utcnow() else "expired"
    notify(db, claim.donation.donor_id, f"The reservation for \"{claim.donation.food_name}\" was cancelled. It is available again.", "claim")
    notify(db, claim.volunteer_id, f"The pickup for \"{claim.donation.food_name}\" was cancelled.", "pickup")
    audit(db, user, "claim.cancelled", "claim", claim.id); db.commit()


@app.patch("/api/claims/{claim_id}/assign", response_model=ClaimOut)
def assign_volunteer(claim_id: int, payload: AssignVolunteer, db: Session = Depends(get_db), user: User = Depends(require_roles("ngo"))):
    claim = claim_query(db).filter(Claim.id == claim_id, Claim.ngo_id == user.id).first()
    volunteer = db.get(User, payload.volunteer_id)
    if not claim: raise HTTPException(404, "Claim not found")
    if claim.status not in {"claimed", "assigned"}: raise HTTPException(409, "A volunteer can only be assigned before pickup")
    if not volunteer or volunteer.role != "volunteer": raise HTTPException(422, "Select a registered volunteer")
    claim.volunteer_id = volunteer.id; claim.status = "assigned"
    notify(db, volunteer.id, f"{user.organization_name or user.name} assigned you a pickup: \"{claim.donation.food_name}\".", "pickup")
    audit(db, user, "claim.volunteer_assigned", "claim", claim.id); db.commit()
    return db.get(Claim, claim_id, options=CLAIM_LOAD)


_failed_codes: dict[int, tuple[int, float]] = {}
MAX_CODE_ATTEMPTS, CODE_LOCK_SECONDS = 5, 600


@app.post("/api/claims/{claim_id}/pickup", response_model=ClaimOut)
def verify_pickup(claim_id: int, payload: PickupVerification, db: Session = Depends(get_db), user: User = Depends(require_roles("volunteer"))):
    claim = claim_query(db).filter(Claim.id == claim_id, Claim.volunteer_id == user.id).first()
    if not claim or claim.status not in {"assigned", "claimed"}: raise HTTPException(409, "No assigned pickup is ready")
    count, since = _failed_codes.get(claim_id, (0, 0.0))
    if count >= MAX_CODE_ATTEMPTS and time.time() - since < CODE_LOCK_SECONDS:
        raise HTTPException(429, "Too many incorrect codes. Ask the donor to confirm the code and try again in a few minutes.")
    expected = claim.donation.pickup_code
    if not expected or not hmac.compare_digest(payload.code.strip(), expected):
        _failed_codes[claim_id] = (count + 1 if time.time() - since < CODE_LOCK_SECONDS else 1, time.time())
        raise HTTPException(422, "That code doesn't match. Check it with the donor.")
    _failed_codes.pop(claim_id, None)
    claim.status = "in_transit"; claim.donation.status = "in_transit"
    notify(db, claim.ngo_id, f"\"{claim.donation.food_name}\" was collected and is on its way.", "pickup")
    notify(db, claim.donation.donor_id, f"\"{claim.donation.food_name}\" was collected by {user.name}.", "pickup")
    audit(db, user, "claim.pickup_verified", "claim", claim.id); db.commit()
    return db.get(Claim, claim_id, options=CLAIM_LOAD)


@app.post("/api/claims/{claim_id}/deliver", response_model=ClaimOut)
def confirm_delivery(claim_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("volunteer"))):
    claim = claim_query(db).filter(Claim.id == claim_id, Claim.volunteer_id == user.id).first()
    if not claim or claim.status != "in_transit": raise HTTPException(409, "Pickup must be verified before delivery")
    claim.status = "completed"; claim.delivered_at = utcnow(); claim.donation.status = "completed"; claim.donation.pickup_code = None
    notify(db, claim.ngo_id, f"\"{claim.donation.food_name}\" was delivered. Thank you!", "delivery")
    notify(db, claim.donation.donor_id, f"Your donation \"{claim.donation.food_name}\" reached {claim.ngo_name}. Thank you!", "delivery")
    audit(db, user, "claim.delivered", "claim", claim.id); db.commit()
    return db.get(Claim, claim_id, options=CLAIM_LOAD)


# ---------------------------------------------------------------- notifications
def _push_endpoint_hash(endpoint: str) -> str:
    try:
        parsed = urlsplit(endpoint)
        port = parsed.port
    except ValueError as exc:
        raise HTTPException(422, "Invalid browser push service endpoint.") from exc
    host = (parsed.hostname or "").lower()
    trusted_push_hosts = (
        host == "fcm.googleapis.com"
        or host == "push.services.mozilla.com"
        or host.endswith(".push.services.mozilla.com")
        or host.endswith(".push.apple.com")
    )
    if parsed.scheme != "https" or parsed.username or parsed.password or port not in (None, 443) or not trusted_push_hosts:
        raise HTTPException(422, "This browser's push service endpoint is not supported.")
    return hashlib.sha256(endpoint.encode("utf-8")).hexdigest()


@app.get("/api/push/public-key")
def get_push_public_key():
    configured = bool(settings.vapid_public_key and settings.vapid_private_key)
    return {"enabled": configured, "public_key": settings.vapid_public_key if configured else None}


@app.post("/api/push/subscriptions", status_code=204)
def save_push_subscription(payload: PushSubscriptionIn, db: Session = Depends(get_db), user: User = Depends(require_roles("ngo"))):
    if not user.is_verified:
        raise HTTPException(403, "Your organisation must be verified before enabling phone alerts.")
    if not settings.vapid_public_key or not settings.vapid_private_key:
        raise HTTPException(503, "Phone alerts are not configured yet. Ask the SurplusReach administrator.")
    if not payload.keys.get("p256dh") or not payload.keys.get("auth"):
        raise HTTPException(422, "The browser push subscription is missing encryption keys.")
    endpoint_hash = _push_endpoint_hash(payload.endpoint)
    saved = db.query(PushSubscription).filter(PushSubscription.endpoint_hash == endpoint_hash).first()
    if saved:
        saved.user_id = user.id
        saved.endpoint = payload.endpoint
        saved.subscription = payload.model_dump()
    else:
        db.add(PushSubscription(user_id=user.id, endpoint_hash=endpoint_hash, endpoint=payload.endpoint, subscription=payload.model_dump()))
    db.commit()


@app.delete("/api/push/subscriptions", status_code=204)
def remove_push_subscription(payload: PushUnsubscribeIn, db: Session = Depends(get_db), user: User = Depends(require_roles("ngo"))):
    endpoint_hash = _push_endpoint_hash(payload.endpoint)
    saved = db.query(PushSubscription).filter(PushSubscription.endpoint_hash == endpoint_hash, PushSubscription.user_id == user.id).first()
    if saved:
        db.delete(saved); db.commit()


@app.get("/api/notifications", response_model=list[NotificationOut])
def list_notifications(limit: int = Query(30, ge=1, le=100), db: Session = Depends(get_db), user: User = Depends(current_user)):
    return db.query(Notification).filter(Notification.user_id == user.id).order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit).all()


@app.post("/api/notifications/read-all", status_code=204)
def read_all_notifications(db: Session = Depends(get_db), user: User = Depends(current_user)):
    db.query(Notification).filter(Notification.user_id == user.id, Notification.read_status.is_(False)).update({"read_status": True}); db.commit()


@app.patch("/api/notifications/{notification_id}/read", status_code=204)
def read_notification(notification_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    db.query(Notification).filter(Notification.id == notification_id, Notification.user_id == user.id).update({"read_status": True}); db.commit()


# ---------------------------------------------------------------- analytics
@app.get("/api/analytics/summary")
def analytics_summary(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Impact numbers scoped to the signed-in role (admins see the whole platform)."""
    expire_stale(db)
    claims_q = claim_query(db)
    if user.role == "ngo": claims_q = claims_q.filter(Claim.ngo_id == user.id)
    elif user.role == "volunteer": claims_q = claims_q.filter(Claim.volunteer_id == user.id)
    elif user.role == "donor": claims_q = claims_q.join(Donation, Claim.donation_id == Donation.id).filter(Donation.donor_id == user.id)
    claims = claims_q.all()
    done = [c for c in claims if c.status == "completed" and c.delivered_at]

    today = datetime.now(IST).date()
    days = [today - timedelta(days=i) for i in range(13, -1, -1)]
    per_day = {d: {"kg": 0.0, "meals": 0} for d in days}
    for c in done:
        bucket = per_day.get(c.delivered_at.replace(tzinfo=timezone.utc).astimezone(IST).date())
        if bucket is not None:
            bucket["kg"] += estimate_kg(c.donation.quantity, c.donation.unit)
            bucket["meals"] += estimate_meals(c.donation.quantity, c.donation.unit)
    series = [{"date": d.isoformat(), "label": d.strftime("%a"), "kg": round(per_day[d]["kg"], 1), "meals": per_day[d]["meals"]} for d in days]
    this_week, last_week = series[7:], series[:7]

    don_q = db.query(Donation.status, func.count(Donation.id))
    if user.role == "donor": don_q = don_q.filter(Donation.donor_id == user.id)
    donations = {s: 0 for s in ["available", "claimed", "in_transit", "completed", "expired"]}
    donations.update({s: n for s, n in don_q.group_by(Donation.status).all()})
    claim_counts = {s: 0 for s in ["claimed", "assigned", "in_transit", "completed", "cancelled"]}
    for c in claims: claim_counts[c.status] += 1

    if user.role == "donor": partners = len({c.ngo_id for c in claims})
    elif user.role in {"ngo", "volunteer"}: partners = len({c.donation.donor_id for c in claims})
    else: partners = db.query(func.count(User.id)).filter(User.role != "admin").scalar() or 0
    summary = {
        "kg_rescued": round(sum(estimate_kg(c.donation.quantity, c.donation.unit) for c in done), 1),
        "meals": sum(estimate_meals(c.donation.quantity, c.donation.unit) for c in done),
        "completed": len(done),
        "active_pickups": sum(1 for c in claims if c.status in {"claimed", "assigned", "in_transit"}),
        "active_listings": donations["available"],
        "partners": partners,
        "week_kg": round(sum(d["kg"] for d in this_week), 1), "week_meals": sum(d["meals"] for d in this_week),
        "prev_week_kg": round(sum(d["kg"] for d in last_week), 1), "prev_week_meals": sum(d["meals"] for d in last_week),
        "series": this_week, "donations": donations, "claims": claim_counts,
    }
    if user.role == "admin":
        summary["users"] = {r: n for r, n in db.query(User.role, func.count(User.id)).group_by(User.role).all()}
        summary["pending_ngos"] = db.query(func.count(User.id)).filter(User.role == "ngo", User.is_verified.is_(False)).scalar() or 0
    return summary


# ---------------------------------------------------------------- administration
@app.get("/api/admin/overview")
def admin_overview(db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    return analytics_summary(db, user)


@app.get("/api/admin/users", response_model=list[UserOut])
def admin_users(role: str | None = None, pending: bool = False, db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    query = db.query(User)
    if role: query = query.filter(User.role == role)
    if pending: query = query.filter(User.role == "ngo", User.is_verified.is_(False))
    return query.order_by(User.created_at.desc()).all()


def set_ngo_verification(db: Session, admin: User, user_id: int, verified: bool):
    target = db.get(User, user_id)
    if not target or target.role != "ngo": raise HTTPException(404, "NGO not found")
    target.is_verified = verified
    notify(db, target.id, "Your organisation is verified. You can now reserve donations." if verified else "Your organisation's verification was removed. Contact the administrator.", "verification")
    audit(db, admin, "ngo.verified" if verified else "ngo.unverified", "user", target.id); db.commit(); db.refresh(target)
    return target


@app.patch("/api/admin/users/{user_id}/verify", response_model=UserOut)
def verify_ngo(user_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    return set_ngo_verification(db, user, user_id, True)


@app.patch("/api/admin/users/{user_id}/unverify", response_model=UserOut)
def unverify_ngo(user_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    return set_ngo_verification(db, user, user_id, False)


@app.post("/api/admin/admins", response_model=UserOut, status_code=201)
def create_admin(payload: AdminCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    if (db.query(func.count(User.id)).filter(User.role == "admin").scalar() or 0) >= settings.max_admins:
        raise HTTPException(409, f"Only {settings.max_admins} administrator accounts are allowed. Delete one before adding another.")
    email = payload.email.lower()
    if db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(409, "Email already registered")
    new = User(name=payload.name.strip(), email=email, password_hash=hash_password(payload.password), role="admin", is_verified=True)
    db.add(new); db.flush(); audit(db, user, "admin.created", "user", new.id, {"email": email}); db.commit(); db.refresh(new)
    return new


@app.delete("/api/admin/users/{user_id}", status_code=204)
def delete_user(user_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    """Remove an account and tidy up everything that depended on it so no pickup is left stranded."""
    target = db.get(User, user_id)
    if not target: raise HTTPException(404, "Account not found")
    if target.id == user.id: raise HTTPException(409, "You cannot delete your own account")
    active = {"claimed", "assigned", "in_transit"}
    if target.role == "donor":
        for donation in db.query(Donation).filter(Donation.donor_id == target.id).all():
            for claim in db.query(Claim).filter(Claim.donation_id == donation.id).all():
                if claim.status in active:
                    notify(db, claim.ngo_id, f"\"{donation.food_name}\" was withdrawn because the donor account was removed.", "claim")
                    notify(db, claim.volunteer_id, f"The pickup for \"{donation.food_name}\" was cancelled.", "pickup")
                db.delete(claim)
            db.delete(donation)
    elif target.role == "ngo":
        for claim in claim_query(db).filter(Claim.ngo_id == target.id).all():
            if claim.status in active:
                claim.donation.status = "available" if claim.donation.expiry_time > utcnow() else "expired"
                claim.donation.pickup_code = None
                notify(db, claim.donation.donor_id, f"The reservation for \"{claim.donation.food_name}\" was cancelled. It is available again.", "claim")
                notify(db, claim.volunteer_id, f"The pickup for \"{claim.donation.food_name}\" was cancelled.", "pickup")
            db.delete(claim)
    elif target.role == "volunteer":
        for claim in claim_query(db).filter(Claim.volunteer_id == target.id).all():
            if claim.status in {"assigned", "in_transit"}:
                claim.status = "claimed"; claim.donation.status = "claimed"
                notify(db, claim.ngo_id, f"{target.name} is no longer available for \"{claim.donation.food_name}\". It is open for another volunteer.", "pickup")
            claim.volunteer_id = None
    db.flush()
    db.query(ChatMessage).filter(ChatMessage.user_id == target.id).delete()
    db.query(Notification).filter(Notification.user_id == target.id).delete()
    db.query(AuditLog).filter(AuditLog.actor_id == target.id).update({"actor_id": None})
    audit(db, user, "user.deleted", "user", target.id, {"email": target.email, "role": target.role})
    db.delete(target); db.commit()


@app.get("/api/admin/audit")
def audit_logs(limit: int = Query(100, ge=1, le=500), db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    rows = db.query(AuditLog).options(joinedload(AuditLog.actor)).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit).all()
    return [{"id": x.id, "actor_id": x.actor_id, "actor_name": x.actor.name if x.actor else None, "action": x.action, "entity_type": x.entity_type, "entity_id": x.entity_id, "created_at": x.created_at.isoformat(timespec="seconds") + "Z"} for x in rows]


# ---------------------------------------------------------------- maps & assistant
@app.post("/api/maps/geocode")
async def geocode_address(address: str = Query(min_length=4, max_length=500), user: User = Depends(current_user)):
    return await geocode(address)


def platform_snapshot(db: Session, user: User) -> str:
    available = db.query(func.count(Donation.id)).filter(Donation.status == "available", Donation.expiry_time > utcnow()).scalar() or 0
    if user.role == "donor":
        mine = dict(db.query(Donation.status, func.count(Donation.id)).filter(Donation.donor_id == user.id).group_by(Donation.status).all())
        return f"This donor has {mine.get('available', 0)} listing(s) available, {mine.get('claimed', 0)} reserved, {mine.get('in_transit', 0)} in transit and {mine.get('completed', 0)} delivered."
    if user.role == "ngo":
        active = db.query(func.count(Claim.id)).filter(Claim.ngo_id == user.id, Claim.status.in_(["claimed", "assigned", "in_transit"])).scalar() or 0
        return f"{available} donation(s) are currently available on the platform. This organisation has {active} active pickup(s). Verified: {'yes' if user.is_verified else 'no, awaiting administrator review'}."
    if user.role == "volunteer":
        mine = db.query(func.count(Claim.id)).filter(Claim.volunteer_id == user.id, Claim.status.in_(["assigned", "in_transit"])).scalar() or 0
        open_tasks = db.query(func.count(Claim.id)).filter(Claim.status == "claimed", Claim.volunteer_id.is_(None)).scalar() or 0
        return f"This volunteer has {mine} active pickup(s). {open_tasks} reserved pickup(s) still need a volunteer."
    pending = db.query(func.count(User.id)).filter(User.role == "ngo", User.is_verified.is_(False)).scalar() or 0
    return f"{available} donation(s) available; {pending} NGO account(s) awaiting verification."


@app.get("/api/assistant/history")
def assistant_history(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.query(ChatMessage).filter(ChatMessage.user_id == user.id).order_by(ChatMessage.id.desc()).limit(30).all()
    return [{"role": m.role, "content": m.content} for m in reversed(rows)]


@app.delete("/api/assistant/history", status_code=204)
def clear_assistant_history(db: Session = Depends(get_db), user: User = Depends(current_user)):
    db.query(ChatMessage).filter(ChatMessage.user_id == user.id).delete(); db.commit()


@app.post("/api/assistant/chat")
async def assistant(payload: AssistantRequest, db: Session = Depends(get_db), user: User = Depends(current_user)):
    history = db.query(ChatMessage).filter(ChatMessage.user_id == user.id).order_by(ChatMessage.id.desc()).limit(12).all()
    history.reverse()
    system_prompt = build_system_prompt(user.name, user.role, platform_snapshot(db, user))
    answer, provider = await ask_ai(payload.message, [{"role": m.role, "content": m.content} for m in history], system_prompt, payload.provider)
    db.add(ChatMessage(user_id=user.id, role="user", content=payload.message)); db.add(ChatMessage(user_id=user.id, role="assistant", content=answer)); db.commit()
    return {"reply": answer, "provider": provider}


@app.get("/api/assistant/providers")
def assistant_providers(user: User = Depends(current_user)):
    return {"providers": configured_providers(), "default": settings.ai_provider}
