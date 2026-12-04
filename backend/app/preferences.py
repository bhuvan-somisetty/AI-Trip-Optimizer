"""A user's saved preferences, with defaults for anything they haven't set."""
import uuid

from sqlmodel import Session

from app.models import UserPreferences
from app.schemas import NotifyPreferences, PreferencesResponse, TripPreferences


def load_preferences(session: Session, user_id: uuid.UUID) -> PreferencesResponse:
    row = session.get(UserPreferences, user_id)
    if row is None:
        return PreferencesResponse()
    # Saved JSON goes back through the schema, so a field added later gets its default.
    return PreferencesResponse(
        trip=TripPreferences.model_validate(row.trip or {}),
        notify=NotifyPreferences.model_validate(row.notify or {}),
        updated_at=row.updated_at,
    )
