"""Travel alerts (/notifications) and the daily job that makes and emails them (/cron/notifications)."""
import hmac
import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlmodel import Session, select

from app import config, festivals, notify
from app.database import get_session
from app.models import Notification, User
from app.preferences import load_preferences
from app.schemas import FestivalResponse, NotificationList, NotificationResponse
from app.security import get_current_user

router = APIRouter(tags=["notifications"])


def _response(n: Notification) -> NotificationResponse:
    return NotificationResponse(
        id=n.id, kind=n.kind, title=n.title, body=n.body, link=n.link, read=n.read_at is not None, created_at=n.created_at,
    )


@router.get("/notifications", response_model=NotificationList)
def list_notifications(
    limit: int = Query(30, ge=1, le=100),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    """The user's alerts, newest first. Makes today's new ones first, so they show without waiting for the cron."""
    if not load_preferences(session, user.id).notify.in_app:
        return NotificationList(unread=0, items=[])
    notify.generate(session, user)
    rows = session.exec(
        select(Notification).where(Notification.user_id == user.id).order_by(Notification.created_at.desc()).limit(limit)  # type: ignore[attr-defined]
    ).all()
    unread = len(session.exec(select(Notification.id).where(Notification.user_id == user.id, Notification.read_at == None)).all())  # noqa: E711
    return NotificationList(unread=unread, items=[_response(n) for n in rows])


@router.post("/notifications/{notification_id}/read", response_model=NotificationResponse)
def mark_read(notification_id: uuid.UUID, user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    row = session.get(Notification, notification_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Notification not found")
    if row.read_at is None:
        row.read_at = datetime.now(timezone.utc)
        session.add(row)
        session.commit()
        session.refresh(row)
    return _response(row)


@router.post("/notifications/read-all")
def mark_all_read(user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    now = datetime.now(timezone.utc)
    rows = session.exec(select(Notification).where(Notification.user_id == user.id, Notification.read_at == None)).all()  # noqa: E711
    for row in rows:
        row.read_at = now
        session.add(row)
    session.commit()
    return {"marked": len(rows)}


@router.get("/festivals", response_model=list[FestivalResponse])
def upcoming_festivals(days: int = Query(120, ge=1, le=400), _: User = Depends(get_current_user)):
    """Festival and holiday rush periods that haven't ended and start within `days`."""
    return festivals.calendar(date.today(), days=days)


@router.get("/cron/notifications")
def run_daily(authorization: str | None = Header(None), session: Session = Depends(get_session)):
    """Vercel Cron, once a day: make every user's new alerts and email them to those who asked.

    Vercel sends "Authorization: Bearer <CRON_SECRET>". Closed (403) when no secret is set.
    """
    expected = f"Bearer {config.CRON_SECRET}"
    if not config.CRON_SECRET or not hmac.compare_digest(authorization or "", expected):
        raise HTTPException(status_code=403, detail="Forbidden")
    users = session.exec(select(User)).all()
    made = emailed = 0
    for user in users:
        made += notify.generate(session, user)
        emailed += notify.email_pending(session, user)
    return {"users": len(users), "new_alerts": made, "emails_sent": emailed}
