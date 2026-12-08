from datetime import datetime, timezone
from typing import Annotated
from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, PlainSerializer


def _to_utc_naive(value: datetime | None) -> datetime | None:
    """Accept aware or naive datetimes; store naive UTC (naive input is treated as UTC)."""
    if value is not None and value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _to_iso_z(value: datetime) -> str:
    """Always send UTC with a trailing Z so browsers do not read it as local time."""
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value.isoformat(timespec="seconds") + "Z"


UTCIn = Annotated[datetime, AfterValidator(_to_utc_naive)]
UTCInOpt = Annotated[datetime | None, AfterValidator(_to_utc_naive)]
UTCOut = Annotated[datetime, PlainSerializer(_to_iso_z, return_type=str)]
UTCOutOpt = Annotated[datetime | None, PlainSerializer(lambda v: _to_iso_z(v) if v else None, return_type=str | None)]


class UserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    role: str
    organization_name: str | None = Field(default=None, max_length=180)
    phone: str | None = Field(default=None, max_length=32)
    address: str | None = Field(default=None, max_length=500)
    lat: float | None = None
    lng: float | None = None


class UserOut(BaseModel):
    id: int; name: str; email: str; role: str; organization_name: str | None
    phone: str | None; address: str | None; lat: float | None; lng: float | None
    is_verified: bool
    created_at: UTCOutOpt = None
    model_config = ConfigDict(from_attributes=True)


class AdminCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    organization_name: str | None = Field(default=None, max_length=180)
    phone: str | None = Field(default=None, max_length=32)
    address: str | None = Field(default=None, max_length=500)
    lat: float | None = None
    lng: float | None = None


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class Login(BaseModel):
    email: EmailStr
    password: str
    role: str | None = None


class FirebaseLogin(BaseModel):
    id_token: str
    role: str | None = None
    name: str | None = Field(default=None, max_length=120)
    organization_name: str | None = Field(default=None, max_length=180)


class DonationCreate(BaseModel):
    food_name: str = Field(min_length=2, max_length=180)
    food_type: str
    quantity: float = Field(gt=0)
    unit: str = Field(min_length=1, max_length=32)
    dietary_info: str
    preparation_time: UTCInOpt = None
    expiry_time: UTCIn
    pickup_address: str = Field(min_length=5, max_length=500)
    lat: float | None = None
    lng: float | None = None
    storage_notes: str | None = Field(default=None, max_length=2000)


class DonationOut(BaseModel):
    id: int; donor_id: int; donor_name: str | None = None
    food_name: str; food_type: str; quantity: float; unit: str
    dietary_info: str; preparation_time: UTCOutOpt; expiry_time: UTCOut
    pickup_address: str; lat: float | None; lng: float | None; storage_notes: str | None
    status: str; created_at: UTCOut
    model_config = ConfigDict(from_attributes=True)


class ClaimOut(BaseModel):
    id: int; donation_id: int; ngo_id: int; volunteer_id: int | None; status: str
    notes: str | None; claimed_at: UTCOut; delivered_at: UTCOutOpt
    ngo_name: str | None = None; ngo_address: str | None = None
    ngo_lat: float | None = None; ngo_lng: float | None = None
    volunteer_name: str | None = None
    donation: DonationOut
    model_config = ConfigDict(from_attributes=True)


class AssignVolunteer(BaseModel):
    volunteer_id: int


class PickupVerification(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class NotificationOut(BaseModel):
    id: int; kind: str; message: str; read_status: bool
    created_at: UTCOut
    model_config = ConfigDict(from_attributes=True)


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=4096)
    keys: dict[str, str]


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=4096)


class AssistantRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    provider: str | None = Field(default=None, max_length=20)
