"""Saved preferences (GET/PUT /preferences): trip defaults and how the user wants alerts."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlmodel import Session

from app.database import get_session
from app.models import User, UserPreferences
from app.preferences import load_preferences
from app.schemas import PreferencesBody, PreferencesResponse
from app.security import get_current_user

router = APIRouter(tags=["preferences"])


@router.get("/preferences", response_model=PreferencesResponse)
def get_preferences(user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    return load_preferences(session, user.id)


@router.put("/preferences", response_model=PreferencesResponse)
def put_preferences(body: PreferencesBody, user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    """Replaces both parts; send what GET returned with your changes."""
    row = session.get(UserPreferences, user.id) or UserPreferences(user_id=user.id)
    row.trip = body.trip.model_dump()
    row.notify = body.notify.model_dump()
    row.updated_at = datetime.now(timezone.utc)
    session.add(row)
    session.commit()
    return load_preferences(session, user.id)
