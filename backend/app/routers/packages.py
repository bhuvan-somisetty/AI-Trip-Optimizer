"""Tour and trek packages (/packages): browse, compare, recommend, enquire; admins manage them.

Members see APPROVED packages only. Admins see every status (?all=true), add and edit packages,
approve or archive them, and read the enquiries. The starter listings (app/data/packages.json,
added by migration 20261204_100000) are marked is_sample: typical market prices, not live offers.
"""
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app import dishes
from app.database import get_session
from app.models import Notification, PackageEnquiry, PackageStatus, TravelPackage, User, UserRole
from app.preferences import load_preferences
from app.schemas import (
    EnquiryCreate, EnquiryResponse, EnquiryStatusUpdate, PackageBody, PackageResponse, PackageStatusUpdate,
)
from app.security import get_current_user, require_admin

router = APIRouter(tags=["packages"])

BOOKING_NEWS = {
    "CONTACTED": "Booking update: the operator is contacting you about {title}",
    "CONFIRMED": "Booking confirmed: {title}",
    "CANCELLED": "Booking cancelled: {title}",
}

SORTS = {"price_asc", "price_desc", "duration", "newest"}
# Interests that also match these package categories (same as app/notify.py).
INTEREST_CATEGORIES = {"nature": {"hills", "trek", "wildlife", "backwaters"}, "culture": {"heritage", "pilgrimage"}}
CATEGORY_LABEL = {
    "pilgrimage": "pilgrimages", "beach": "beaches", "hills": "hill stations", "trek": "treks",
    "adventure": "adventure", "backwaters": "backwaters", "heritage": "heritage sites",
    "wildlife": "wildlife", "weekend": "weekend trips",
}

# Packages whose photo was already looked up in this process, so a miss isn't retried every request.
_photo_tried: set[uuid.UUID] = set()


def _photo(title: str) -> str | None:
    body = dishes._summary(title)
    if not body:
        return None
    url = (body.get("originalimage") or body.get("thumbnail") or {}).get("source")
    return url if url and url.startswith("https://") and len(url) <= 500 else None


def _photo_for(p: TravelPackage) -> str | None:
    # A page without a photo (a small peak, say) falls back to each destination, then the region.
    places = [d.strip() for d in p.destination.split(",")]
    for title in dict.fromkeys([p.photo_title, *places, p.region]):
        if title and (url := _photo(title)):
            return url
    return None


def fill_photos(session: Session, packages: list[TravelPackage]) -> None:
    """Gives packages without an image a Wikipedia lead photo, once, and saves it."""
    todo = [p for p in packages if not p.image_url and p.id not in _photo_tried]
    if not todo:
        return
    with ThreadPoolExecutor(max_workers=8) as pool:
        found = list(pool.map(_photo_for, todo))
    _photo_tried.update(p.id for p in todo)
    changed = False
    for p, url in zip(todo, found):
        if url:
            p.image_url = url
            session.add(p)
            changed = True
    if changed:
        session.commit()
        for p in todo:
            session.refresh(p)


def _visible(package: TravelPackage | None, user: User) -> TravelPackage:
    if package is None or (package.status != PackageStatus.APPROVED and user.role != UserRole.admin):
        raise HTTPException(status_code=404, detail="Package not found")
    return package


@router.get("/packages", response_model=list[PackageResponse])
def list_packages(
    q: str | None = Query(None, max_length=80),
    category: str | None = None,
    travel_type: str | None = None,
    min_price: float | None = Query(None, ge=0),
    max_price: float | None = Query(None, ge=0),
    min_days: int | None = Query(None, ge=1),
    max_days: int | None = Query(None, ge=1),
    ids: str | None = Query(None, max_length=400, description="comma-separated ids, e.g. for compare"),
    from_city: str | None = Query(None, max_length=60, description="packages you can start from this city"),
    group_deals: bool = Query(False, description="only packages with a group discount"),
    sort: str = "price_asc",
    include_all: bool = Query(False, alias="all", description="admins: every status, not only approved"),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    query = select(TravelPackage)
    if not (include_all and user.role == UserRole.admin):
        query = query.where(TravelPackage.status == PackageStatus.APPROVED)
    if category:
        query = query.where(TravelPackage.category == category)
    if min_price is not None:
        query = query.where(TravelPackage.price >= Decimal(str(min_price)))
    if max_price is not None:
        query = query.where(TravelPackage.price <= Decimal(str(max_price)))
    if min_days is not None:
        query = query.where(TravelPackage.duration_days >= min_days)
    if max_days is not None:
        query = query.where(TravelPackage.duration_days <= max_days)
    if ids:
        try:
            wanted = [uuid.UUID(i.strip()) for i in ids.split(",") if i.strip()]
        except ValueError:
            raise HTTPException(status_code=422, detail="ids must be package ids separated by commas")
        query = query.where(TravelPackage.id.in_(wanted))  # type: ignore[attr-defined]
    rows = list(session.exec(query).all())
    # Text and travel type are matched here: JSON lists and several text fields don't filter the
    # same way on SQLite and Postgres, and the catalogue is small.
    if q:
        words = q.lower().split()
        rows = [p for p in rows if all_words(words, f"{p.title} {p.destination} {p.region} {p.category} {p.start_city or ''}")]
    if travel_type:
        rows = [p for p in rows if travel_type in (p.travel_types or [])]
    if from_city:
        city = from_city.strip().lower()
        rows = [p for p in rows if any(city in (s.get("from_city") or "").lower() for s in p.starting_points or [])
                or city in (p.start_city or "").lower()]
    if group_deals:
        rows = [p for p in rows if p.group_discounts]
    key = {
        "price_desc": lambda p: (-p.price, p.title),
        "duration": lambda p: (p.duration_days, p.price),
        "newest": lambda p: (-p.created_at.timestamp(), p.title),
    }.get(sort if sort in SORTS else "price_asc", lambda p: (p.price, p.title))
    rows.sort(key=key)
    fill_photos(session, rows)
    return rows


def all_words(words: list[str], text: str) -> bool:
    text = text.lower()
    return all(w in text for w in words)


@router.get("/packages/recommended")
def recommended_packages(
    limit: int = Query(6, ge=1, le=20),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    """Approved packages ranked by the user's saved preferences, each with why it was picked.

    Without saved interests, budget or trip length it falls back to the cheapest packages.
    """
    prefs = load_preferences(session, user.id).trip
    wanted = set(prefs.interests)
    for interest in prefs.interests:
        wanted |= INTEREST_CATEGORIES.get(interest, set())
    rows = session.exec(select(TravelPackage).where(TravelPackage.status == PackageStatus.APPROVED)).all()
    scored = []
    for p in rows:
        score, why = 0.0, []
        if p.category in wanted:
            score += 3
            why.append(f"You like {CATEGORY_LABEL.get(p.category, p.category)}")
        price = float(p.price)
        if prefs.budget_max:
            if price <= prefs.budget_max:
                score += 2
                why.append(f"Within your Rs {prefs.budget_max:,} budget")
            elif price > prefs.budget_max * 1.25:
                score -= 3
        if prefs.trip_days and abs(p.duration_days - prefs.trip_days) <= 1:
            score += 1
            why.append(f"{p.duration_days} days, close to your usual {prefs.trip_days}")
        if prefs.travel_with and prefs.travel_with in (p.travel_types or []):
            score += 1
            why.append(f"Good for {prefs.travel_with} trips")
        scored.append((score, price, p, why))
    scored.sort(key=lambda s: (-s[0], s[1]))
    top = scored[:limit]
    fill_photos(session, [p for _, _, p, _ in top])
    personal = bool(wanted or prefs.budget_max or prefs.trip_days or prefs.travel_with)
    return {
        "personalised": personal,
        "items": [{"package": PackageResponse.model_validate(p, from_attributes=True), "reasons": why} for _, _, p, why in top],
    }


@router.get("/packages/{package_id}", response_model=PackageResponse)
def get_package(package_id: uuid.UUID, user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    package = _visible(session.get(TravelPackage, package_id), user)
    fill_photos(session, [package])
    return package


def fields(body: PackageBody) -> dict:
    """The body as column values: JSON-ready lists and dicts, the price and date kept as they are."""
    return {**body.model_dump(mode="json"), "price": body.price, "source_checked": body.source_checked}


@router.post("/packages", response_model=PackageResponse, status_code=status.HTTP_201_CREATED)
def create_package(body: PackageBody, admin: User = Depends(require_admin), session: Session = Depends(get_session)):
    """New packages start as DRAFT; approve them (PATCH .../status) to list them."""
    package = TravelPackage(**fields(body), created_by=admin.id)
    session.add(package)
    session.commit()
    session.refresh(package)
    return package


@router.put("/packages/{package_id}", response_model=PackageResponse)
def update_package(package_id: uuid.UUID, body: PackageBody, _: User = Depends(require_admin), session: Session = Depends(get_session)):
    package = session.get(TravelPackage, package_id)
    if package is None:
        raise HTTPException(status_code=404, detail="Package not found")
    for key, value in fields(body).items():
        setattr(package, key, value)
    package.updated_at = datetime.now(timezone.utc)
    session.add(package)
    session.commit()
    session.refresh(package)
    return package


@router.patch("/packages/{package_id}/status", response_model=PackageResponse)
def set_package_status(
    package_id: uuid.UUID, body: PackageStatusUpdate, _: User = Depends(require_admin), session: Session = Depends(get_session),
):
    package = session.get(TravelPackage, package_id)
    if package is None:
        raise HTTPException(status_code=404, detail="Package not found")
    package.status = PackageStatus(body.status)
    package.updated_at = datetime.now(timezone.utc)
    session.add(package)
    session.commit()
    session.refresh(package)
    return package


@router.delete("/packages/{package_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_package(package_id: uuid.UUID, _: User = Depends(require_admin), session: Session = Depends(get_session)):
    package = session.get(TravelPackage, package_id)
    if package is None:
        raise HTTPException(status_code=404, detail="Package not found")
    if session.exec(select(PackageEnquiry.id).where(PackageEnquiry.package_id == package_id)).first():
        raise HTTPException(status_code=409, detail="This package has enquiries. Archive it instead, so they keep their package.")
    session.delete(package)
    session.commit()


def quote(package: TravelPackage, body: EnquiryCreate) -> Decimal:
    """Total for all travellers: the chosen start (or the listed price), minus removed and plus added
    features, less the best group discount. 422 for a start or feature the package doesn't have."""
    per_person = Decimal(package.price)
    if body.starting_point:
        start = next((s for s in package.starting_points or [] if s["label"] == body.starting_point), None)
        if start is None:
            raise HTTPException(status_code=422, detail=f"No starting point called {body.starting_point!r}")
        per_person = Decimal(str(start["price"]))
    features = {f["name"]: f for f in package.features or []}
    for name in body.removed:
        f = features.get(name)
        if f is None or not f.get("included") or not f.get("removable", True):
            raise HTTPException(status_code=422, detail=f"{name!r} can't be removed from this package")
        per_person -= Decimal(str(f["price"]))
    for name in body.added:
        f = features.get(name)
        if f is None or f.get("included"):
            raise HTTPException(status_code=422, detail=f"{name!r} isn't an add-on for this package")
        per_person += Decimal(str(f["price"]))
    percent = max((g["percent"] for g in package.group_discounts or [] if body.travellers >= g["min_people"]), default=0)
    total = max(per_person, Decimal(0)) * body.travellers * (100 - percent) / 100
    return total.quantize(Decimal("1"))


@router.post("/packages/{package_id}/enquiries", response_model=EnquiryResponse, status_code=status.HTTP_201_CREATED)
def enquire(package_id: uuid.UUID, body: EnquiryCreate, user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    package = session.get(TravelPackage, package_id)
    if package is None or package.status != PackageStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Package not found")
    enquiry = PackageEnquiry(package_id=package.id, user_id=user.id, **body.model_dump(), estimated_total=quote(package, body))
    session.add(enquiry)
    session.commit()
    session.refresh(enquiry)
    return EnquiryResponse(**enquiry.model_dump(), package_title=package.title)


@router.get("/package-enquiries", response_model=list[EnquiryResponse])
def list_enquiries(
    mine: bool = Query(False, description="only your own, also for admins (My bookings)"),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    """Admins see every enquiry; members see their own."""
    query = select(PackageEnquiry, TravelPackage.title).join(TravelPackage)
    if mine or user.role != UserRole.admin:
        query = query.where(PackageEnquiry.user_id == user.id)
    rows = session.exec(query.order_by(PackageEnquiry.created_at.desc())).all()  # type: ignore[attr-defined]
    return [EnquiryResponse(**e.model_dump(), package_title=title) for e, title in rows]


@router.patch("/package-enquiries/{enquiry_id}", response_model=EnquiryResponse)
def update_enquiry(
    enquiry_id: uuid.UUID, body: EnquiryStatusUpdate, _: User = Depends(require_admin), session: Session = Depends(get_session),
):
    enquiry = session.get(PackageEnquiry, enquiry_id)
    if enquiry is None:
        raise HTTPException(status_code=404, detail="Enquiry not found")
    changed = enquiry.status != body.status
    enquiry.status = body.status
    session.add(enquiry)
    package = session.get(TravelPackage, enquiry.package_id)
    title = package.title if package else "your package"
    if changed and body.status in BOOKING_NEWS:
        # The customer sees it in the bell (and by email with the daily job, when they turned email on).
        session.add(Notification(
            user_id=enquiry.user_id, key=f"booking:{enquiry.id}:{body.status}", kind="package",
            title=BOOKING_NEWS[body.status].format(title=title),
            body=f"{enquiry.travellers} traveller{'s' if enquiry.travellers > 1 else ''}"
                 + (f", from {enquiry.starting_point}" if enquiry.starting_point else "") + ". See My bookings for details.",
            link="/packages/bookings",
        ))
    try:
        session.commit()
    except IntegrityError:  # the same status was announced before (set back and forth)
        session.rollback()
        enquiry = session.get(PackageEnquiry, enquiry_id)
        enquiry.status = body.status
        session.add(enquiry)
        session.commit()
    session.refresh(enquiry)
    return EnquiryResponse(**enquiry.model_dump(), package_title=package.title if package else None)
