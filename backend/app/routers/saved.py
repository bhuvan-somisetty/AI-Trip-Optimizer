"""Saved recommendations (/saved): destinations, hotels, restaurants, packages and itineraries."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, select

from app.database import get_session
from app.models import SavedItem, User
from app.schemas import SavedItemCreate, SavedItemResponse
from app.security import get_current_user

router = APIRouter(tags=["saved"])

MAX_SAVED = 500


@router.get("/saved", response_model=list[SavedItemResponse])
def list_saved(
    kind: str | None = Query(None, max_length=20),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    query = select(SavedItem).where(SavedItem.user_id == user.id)
    if kind:
        query = query.where(SavedItem.kind == kind)
    return session.exec(query.order_by(SavedItem.created_at.desc())).all()  # type: ignore[attr-defined]


@router.post("/saved", response_model=SavedItemResponse)
def save_item(body: SavedItemCreate, user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    """Saving something already saved updates it and returns the same row (no duplicates)."""
    row = session.exec(
        select(SavedItem).where(SavedItem.user_id == user.id, SavedItem.kind == body.kind, SavedItem.ref == body.ref)
    ).first()
    if row is None:
        count = len(session.exec(select(SavedItem.id).where(SavedItem.user_id == user.id)).all())
        if count >= MAX_SAVED:
            raise HTTPException(status_code=409, detail=f"You can save up to {MAX_SAVED} items. Remove some first.")
        row = SavedItem(user_id=user.id, **body.model_dump())
    else:
        for key, value in body.model_dump().items():
            setattr(row, key, value)
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


@router.delete("/saved/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_saved(item_id: uuid.UUID, user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    row = session.get(SavedItem, item_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Saved item not found")
    session.delete(row)
    session.commit()
