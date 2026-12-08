"""Best-effort Web Push delivery for newly posted food donations."""
import json
import logging

from pywebpush import WebPushException, webpush

from .config import settings
from .database import SessionLocal
from .models import PushSubscription, User

logger = logging.getLogger(__name__)


def send_new_donation_push(food_name: str) -> None:
    if not settings.vapid_public_key or not settings.vapid_private_key:
        return

    with SessionLocal() as db:
        subscriptions = (
            db.query(PushSubscription)
            .join(User, PushSubscription.user_id == User.id)
            .filter(User.role == "ngo", User.is_verified.is_(True))
            .all()
        )
        for saved in subscriptions:
            try:
                webpush(
                    subscription_info=saved.subscription,
                    data=json.dumps({
                        "title": "New food donation",
                        "body": f"{food_name} is available. Open SurplusReach to view it.",
                        "url": "/",
                    }),
                    vapid_private_key=settings.vapid_private_key,
                    vapid_claims={"sub": settings.vapid_subject},
                    ttl=3600,
                    timeout=5,
                )
            except WebPushException as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                if status in {404, 410}:
                    db.delete(saved)
                else:
                    logger.warning("Web Push delivery failed (HTTP %s).", status or "unknown")
            except Exception as exc:
                logger.warning("Web Push delivery failed (%s).", type(exc).__name__)
        db.commit()
