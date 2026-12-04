"""Travel alerts: festival rushes coming up, trips that still aren't booked, new matching packages.

`generate` works out which alerts a user should have today and saves the new ones. It runs when
the user opens the app (GET /notifications) and once a day for everyone from Vercel Cron
(GET /cron/notifications), which also emails them to users who turned email on. Each alert has a
`key`, so running it again never repeats one.

No fares are searched here: live price checks would spend the SerpApi quota on every user every
day. Alerts use the festival calendar (app/festivals.py), when demand and fares reliably climb.
"""
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app import config, festivals, mailer
from app.models import Notification, PackageStatus, TravelPackage, Trip, TripStatus, User
from app.preferences import load_preferences
from app.travel_data import PLACES

# Festival alerts go out at most once per step: about a month, two weeks and one week before.
STEPS = (7, 14, 30, 60, 90)
# Trips starting within this many days that aren't decided yet get a reminder.
TRIP_REMINDER_DAYS = 21
OPEN_TRIP = (TripStatus.DRAFT, TripStatus.OPTIMIZED, TripStatus.UNDER_REVIEW, TripStatus.OPTIMIZATION_FAILED)
# A package counts as new for this long after it was approved.
NEW_PACKAGE_DAYS = 14
# Interests that also match these package categories.
INTEREST_CATEGORIES = {"nature": {"hills", "trek", "wildlife", "backwaters"}, "culture": {"heritage", "pilgrimage"}}


def _step(days_left: int) -> int:
    return next(s for s in STEPS if s >= days_left)


def _day(d: date) -> str:
    return f"{d.day} {d.strftime('%b %Y')}"


def _place(code: str) -> str:
    place = PLACES.get(code)
    return place["city"] if place else code


def _in(days: int) -> str:
    return "tomorrow" if days == 1 else f"in {days} days"


def festival_alerts(today: date, lead_days: int) -> list[dict]:
    out = []
    for f in festivals.calendar(today, days=lead_days):
        if f["days_left"] <= 0:
            continue
        where = f" ({f['region']})" if f["region"] else ""
        out.append({
            "key": f"festival:{f['name']}:{f['start']}:{_step(f['days_left'])}",
            "kind": "festival",
            "title": f"{f['name']} {_in(f['days_left'])}: book your tickets early",
            "body": (
                f"The {f['name']} travel rush starts {_day(f['start'])}{where}. Flights, trains and buses fill up "
                "around festivals and fares usually climb as the dates get closer. Book now for better prices and seats."
            ),
            "link": f"/search?date={f['start'].isoformat()}",
        })
    return out


def trip_alerts(session: Session, user: User, today: date) -> list[dict]:
    out = []
    trips = session.exec(
        select(Trip).where(
            Trip.created_by == user.id, Trip.status.in_(OPEN_TRIP),  # type: ignore[union-attr]
            Trip.start_date >= today, Trip.start_date <= today + timedelta(days=60),
        )
    ).all()
    for trip in trips:
        days = (trip.start_date - today).days
        route = f"{_place(trip.origin)} to {_place(trip.destination)}"
        rush = festivals.rush_during(trip.start_date, trip.end_date)
        if days <= TRIP_REMINDER_DAYS:
            step = next(s for s in (3, 7, 14, TRIP_REMINDER_DAYS) if s >= days)
            extra = f" These dates fall in the {rush['name']} rush, so seats go fast." if rush else ""
            out.append({
                "key": f"trip:{trip.id}:{step}",
                "kind": "trip",
                "title": f"Your trip {route} starts {_in(days) if days else 'today'}",
                "body": f"It isn't decided yet. Fares and seats usually get worse close to departure: optimize it and book soon.{extra}",
                "link": f"/trips/{trip.id}",
            })
        elif rush:
            out.append({
                "key": f"trip-rush:{trip.id}:{trip.start_date}",
                "kind": "trip",
                "title": f"Your {route} trip falls in the {rush['name']} rush",
                "body": f"It starts {_day(trip.start_date)}, when travel demand peaks and fares climb. Book it early.",
                "link": f"/trips/{trip.id}",
            })
    return out


def package_alerts(session: Session, interests: list[str], now: datetime) -> list[dict]:
    wanted = set(interests)
    for interest in interests:
        wanted |= INTEREST_CATEGORIES.get(interest, set())
    if not wanted:
        return []
    since = now - timedelta(days=NEW_PACKAGE_DAYS)
    packages = session.exec(
        select(TravelPackage).where(
            TravelPackage.status == PackageStatus.APPROVED, TravelPackage.category.in_(wanted),  # type: ignore[attr-defined]
            TravelPackage.is_sample == False,  # noqa: E712  (the starter listings aren't news)
        )
    ).all()
    out = []
    for p in packages:
        updated = p.updated_at if p.updated_at.tzinfo else p.updated_at.replace(tzinfo=timezone.utc)
        if updated < since:
            continue
        out.append({
            "key": f"package:{p.id}",
            "kind": "package",
            "title": f"New package for you: {p.title}",
            "body": f"{p.duration_days} days in {p.destination} from Rs {int(p.price):,} per person. {p.summary}",
            "link": f"/packages/{p.id}",
        })
    return out[:3]


def generate(session: Session, user: User, today: date | None = None) -> int:
    """Saves the alerts this user should have today and doesn't yet. Returns how many were new."""
    saved = load_preferences(session, user.id)
    prefs = saved.notify
    if not (prefs.in_app or prefs.email):
        return 0
    today = today or date.today()
    wanted: list[dict] = []
    if prefs.festivals:
        wanted += festival_alerts(today, prefs.lead_days)
    if prefs.trip_reminders:
        wanted += trip_alerts(session, user, today)
    if prefs.packages:
        wanted += package_alerts(session, list(saved.trip.interests), datetime.now(timezone.utc))
    if not wanted:
        return 0
    have = set(session.exec(
        select(Notification.key).where(Notification.user_id == user.id, Notification.key.in_([w["key"] for w in wanted]))  # type: ignore[attr-defined]
    ).all())
    new = [Notification(user_id=user.id, **w) for w in wanted if w["key"] not in have]
    if not new:
        return 0
    session.add_all(new)
    try:
        session.commit()
    except IntegrityError:
        # Two requests made the same alert at once: the other one saved it, which is all we want.
        session.rollback()
        return 0
    return len(new)


def email_pending(session: Session, user: User) -> bool:
    """Emails this user's unread, not-yet-emailed alerts as one message. True when one was sent."""
    if not load_preferences(session, user.id).notify.email or not mailer.configured():
        return False
    pending = session.exec(
        select(Notification).where(
            Notification.user_id == user.id, Notification.emailed_at == None, Notification.read_at == None,  # noqa: E711
        ).order_by(Notification.created_at)  # type: ignore[arg-type]
    ).all()
    if not pending:
        return False
    lines = [f"- {n.title}\n  {n.body}\n  {config.APP_URL}{n.link or '/dashboard'}" for n in pending]
    subject = pending[0].title if len(pending) == 1 else f"{len(pending)} travel alerts from AI Trip Optimizer"
    text = (
        f"Hi {user.name or 'there'},\n\n" + "\n\n".join(lines)
        + f"\n\nChange which alerts you get: {config.APP_URL}/settings#notifications\n"
    )
    if not mailer.send(user.email, subject, text):
        return False
    now = datetime.now(timezone.utc)
    for n in pending:
        n.emailed_at = now
        session.add(n)
    session.commit()
    return True
