import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from enum import Enum

from sqlalchemy import Column, JSON, Numeric, UniqueConstraint
from sqlalchemy import Enum as SAEnum
from sqlmodel import SQLModel, Field


class UserRole(str, Enum):
    member = "member"
    admin = "admin"


class TripStatus(str, Enum):
    DRAFT = "DRAFT"
    OPTIMIZING = "OPTIMIZING"
    OPTIMIZED = "OPTIMIZED"
    UNDER_REVIEW = "UNDER_REVIEW"
    DECIDED = "DECIDED"
    OPTIMIZATION_FAILED = "OPTIMIZATION_FAILED"


class DecisionOutcome(str, Enum):
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class User(SQLModel, table=True):
    __tablename__ = "users"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    email: str = Field(unique=True, index=True)
    # Shown on decisions and in the audit trail; None until the user sets it (Settings > Profile).
    name: str | None = Field(default=None, max_length=100)
    # None for accounts created through Google sign-in, which have no password.
    hashed_password: str | None = None
    role: UserRole = Field(default=UserRole.member)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Traveler(SQLModel, table=True):
    __tablename__ = "travelers"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    name: str
    preferences: dict = Field(default_factory=dict, sa_column=Column(JSON))
    created_by: uuid.UUID = Field(foreign_key="users.id", index=True)


class Trip(SQLModel, table=True):
    __tablename__ = "trips"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    traveler_id: uuid.UUID = Field(foreign_key="travelers.id", index=True)
    origin: str = Field(max_length=40)  # IATA airport code ("BLR") or an Indian place ("ayodhya")
    destination: str = Field(max_length=40)
    start_date: date
    end_date: date
    budget: Decimal = Field(sa_column=Column(Numeric(12, 2), nullable=False))
    preferences: dict = Field(default_factory=dict, sa_column=Column(JSON))
    status: TripStatus = Field(
        default=TripStatus.DRAFT,
        sa_column=Column(SAEnum(TripStatus, native_enum=False, length=32), nullable=False, index=True),
    )
    failure_reason: str | None = None  # why the last optimize run failed, cleared on the next run
    created_by: uuid.UUID = Field(foreign_key="users.id", index=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Itinerary(SQLModel, table=True):
    """The pipeline's latest result for a trip; re-optimizing replaces it."""

    __tablename__ = "itineraries"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    trip_id: uuid.UUID = Field(foreign_key="trips.id", unique=True, index=True)
    flight: dict = Field(sa_column=Column(JSON, nullable=False))
    # None when no return fare was found, and on itineraries saved before returns were searched.
    return_flight: dict | None = Field(default=None, sa_column=Column(JSON))
    hotel: dict | None = Field(default=None, sa_column=Column(JSON))  # None for a same-day trip
    total_cost: Decimal = Field(sa_column=Column(Numeric(12, 2), nullable=False))
    # PRD US-010: the median options that met every rule minus the chosen ones. None on
    # itineraries saved before savings were worked out.
    savings: Decimal | None = Field(default=None, sa_column=Column(Numeric(12, 2)))
    within_budget: bool
    flags: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    rationale: str
    tradeoff_ledger: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    # The run's flight/hotel options, so a reviewer can swap a line item without searching
    # again. None for itineraries saved before edits existed; those need a re-run first.
    search_results: dict | None = Field(default=None, sa_column=Column(JSON))
    # Line items ("flight"/"return"/"stay") a reviewer swapped in by hand; empty for the optimizer's own pick.
    picked: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False, server_default="[]"))
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Decision(SQLModel, table=True):
    """A human approve/reject on a trip's itinerary (PRD US-007). Rows are never edited."""

    __tablename__ = "decisions"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    trip_id: uuid.UUID = Field(foreign_key="trips.id", index=True)
    decided_by: uuid.UUID = Field(foreign_key="users.id")
    outcome: DecisionOutcome = Field(
        sa_column=Column(SAEnum(DecisionOutcome, native_enum=False, length=16), nullable=False)
    )
    reason: str | None = None  # required when outcome is REJECTED
    decided_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AuditEventType(str, Enum):
    # Same names as the frontend's AuditEvent["type"], so its audit page can show these as-is.
    TRAVELER_CREATED = "TRAVELER_CREATED"
    TRAVELER_UPDATED = "TRAVELER_UPDATED"
    TRAVELER_DELETED = "TRAVELER_DELETED"
    TRIP_CREATED = "TRIP_CREATED"
    TRIP_UPDATED = "TRIP_UPDATED"
    PIPELINE_RUN = "PIPELINE_RUN"
    PIPELINE_FAILED = "PIPELINE_FAILED"
    REVIEW_STARTED = "REVIEW_STARTED"
    DECISION = "DECISION"
    ITINERARY_EDITED = "ITINERARY_EDITED"
    POLICY_UPDATED = "POLICY_UPDATED"


class AuditEvent(SQLModel, table=True):
    """Append-only history of who did what (PRD: Audit trail). Rows are never edited or deleted.

    Kept separate from itineraries on purpose: re-optimizing replaces a trip's itinerary,
    but every earlier pipeline run stays here with what it chose and why.
    """

    __tablename__ = "audit_events"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    trip_id: uuid.UUID | None = Field(default=None, foreign_key="trips.id", index=True)  # None for traveler events
    user_id: uuid.UUID = Field(foreign_key="users.id", index=True)  # who did it
    event_type: AuditEventType = Field(
        sa_column=Column(SAEnum(AuditEventType, native_enum=False, length=32), nullable=False, index=True)
    )
    summary: str  # one readable line, e.g. "Optimized BLR→DEL: total 11,667, within budget"
    payload: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc), index=True)


class TravelPolicy(SQLModel, table=True):
    """The company travel policy: one row, id 1, edited by admins (Settings > Travel policy).

    No row means the defaults in app/policy.py apply. The optimizer reads it on every run.
    """

    __tablename__ = "travel_policy"

    id: int = Field(default=1, primary_key=True)
    manager_approval_flight_over: Decimal = Field(sa_column=Column(Numeric(12, 2), nullable=False))
    max_nightly_rate: Decimal = Field(sa_column=Column(Numeric(12, 2), nullable=False))
    max_nightly_rate_intl: Decimal = Field(sa_column=Column(Numeric(12, 2), nullable=False))
    business_class_min_hours: float
    advance_booking_days: int
    preferred_airlines: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    updated_by: uuid.UUID | None = Field(default=None, foreign_key="users.id")
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CityPlaces(SQLModel, table=True):
    """Attractions and restaurants for one destination city, as OpenTripMap returned them.

    Kept for PLACES_CACHE_DAYS so each city costs OpenTripMap requests once a month, not per trip.
    """

    __tablename__ = "city_places"

    city: str = Field(primary_key=True, max_length=40)  # the destination's code, e.g. "GOI" or "ayodhya"
    payload: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    fetched_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UserPreferences(SQLModel, table=True):
    """What a user wants on most trips, so the planner starts from it instead of a blank form.

    `trip` holds the planning defaults (budget, transport, interests, food...) and `notify` how and
    when they want travel alerts. Both are validated by app/schemas.py before they are saved.
    """

    __tablename__ = "user_preferences"

    user_id: uuid.UUID = Field(foreign_key="users.id", primary_key=True)
    trip: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    notify: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class SavedItem(SQLModel, table=True):
    """A bookmark: a destination, hotel, restaurant, package or itinerary the user wants to keep.

    `ref` identifies the thing within its kind (a place code, a package id, a trip id...), so the
    same thing can't be saved twice. `data` keeps what the card needs to show it again offline.
    """

    __tablename__ = "saved_items"
    __table_args__ = (UniqueConstraint("user_id", "kind", "ref", name="uq_saved_items_user_kind_ref"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="users.id", index=True)
    kind: str = Field(max_length=20)
    ref: str = Field(max_length=200)
    title: str = Field(max_length=200)
    subtitle: str | None = Field(default=None, max_length=300)
    link: str | None = Field(default=None, max_length=500)  # where the card opens in the app
    data: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PackageStatus(str, Enum):
    DRAFT = "DRAFT"  # being written; admins only
    PENDING = "PENDING"  # waiting for an admin to approve it
    APPROVED = "APPROVED"  # listed for everyone
    ARCHIVED = "ARCHIVED"  # taken down, kept for enquiries that point at it


class TravelPackage(SQLModel, table=True):
    """A ready-made tour or trek (Char Dham Yatra, a Goa beach week, Netravati Peak...).

    Admins add, edit, approve and archive them (Packages > Manage). Members only see APPROVED ones.
    Amounts are INR per person. `is_sample` marks the starter listings shipped with the app, whose
    prices are typical market ranges, not a real agency's offer.
    """

    __tablename__ = "travel_packages"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    title: str = Field(max_length=150)
    destination: str = Field(max_length=120)  # "Kedarnath, Badrinath, Gangotri, Yamunotri"
    region: str = Field(max_length=80)  # state or area, e.g. "Uttarakhand"
    place_code: str | None = Field(default=None, max_length=40)  # links to /destinations/{code}
    category: str = Field(max_length=30, index=True)  # pilgrimage, beach, hills, trek, ...
    travel_types: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))  # family, couple...
    price: Decimal = Field(sa_column=Column(Numeric(12, 2), nullable=False))
    duration_days: int
    nights: int
    start_city: str | None = Field(default=None, max_length=80)
    best_season: str | None = Field(default=None, max_length=120)
    image_url: str | None = Field(default=None, max_length=500)
    # Wikipedia page whose lead photo fills image_url when it is empty (looked up once, then kept).
    photo_title: str | None = Field(default=None, max_length=150)
    summary: str = Field(max_length=400)
    highlights: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    itinerary: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))  # [{day, title, detail}]
    inclusions: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))  # {stay, transport, meals, activities}
    exclusions: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    extra_costs: str | None = Field(default=None, max_length=400)
    agency_name: str = Field(max_length=120)
    agency_contact: str | None = Field(default=None, max_length=200)
    agency_url: str | None = Field(default=None, max_length=500)
    agency_phone: str | None = Field(default=None, max_length=20)  # mobile, shown as call and WhatsApp buttons
    agency_email: str | None = Field(default=None, max_length=200)
    # Ways to take the package: join at the start city, or all-inclusive from your own city.
    # [{label, from_city, price, includes, pickup, drop}]; `price` above is the lowest of them.
    starting_points: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    # Cheaper per person for bigger groups: [{min_people, percent}].
    group_discounts: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    # What the traveller can change: [{name, detail, price, included, removable}]. An included,
    # removable feature takes `price` off when removed; one not included is an add-on for `price`.
    features: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    # Where a real operator's listing was read, and when; None for sample and admin-written packages.
    source_url: str | None = Field(default=None, max_length=500)
    source_checked: date | None = None
    status: PackageStatus = Field(
        default=PackageStatus.DRAFT,
        sa_column=Column(SAEnum(PackageStatus, native_enum=False, length=16), nullable=False, index=True),
    )
    is_sample: bool = False
    created_by: uuid.UUID | None = Field(default=None, foreign_key="users.id")
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PackageEnquiry(SQLModel, table=True):
    """A user asking about a package. Admins see them all and pass them to the agency."""

    __tablename__ = "package_enquiries"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    package_id: uuid.UUID = Field(foreign_key="travel_packages.id", index=True)
    user_id: uuid.UUID = Field(foreign_key="users.id", index=True)
    name: str = Field(max_length=100)
    phone: str = Field(max_length=20)
    email: str = Field(max_length=200)
    travel_date: date | None = None
    travellers: int = 1
    starting_point: str | None = Field(default=None, max_length=80)  # the option they picked, by label
    # Feature names the traveller removed and added, and the price the server worked out for them.
    removed: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False, server_default="[]"))
    added: list = Field(default_factory=list, sa_column=Column(JSON, nullable=False, server_default="[]"))
    estimated_total: Decimal | None = Field(default=None, sa_column=Column(Numeric(12, 2)))
    message: str | None = Field(default=None, max_length=1000)
    status: str = Field(default="NEW", max_length=16)  # NEW, CONTACTED, CONFIRMED, CANCELLED, CLOSED
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Notification(SQLModel, table=True):
    """An alert for one user: a festival rush coming up, or a trip that isn't booked yet.

    `key` stops the same alert being made twice (e.g. "festival:Diwali:2027-10-24:14").
    Shown in the app's bell; also emailed once when the user turned email on.
    """

    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_notifications_user_key"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="users.id", index=True)
    key: str = Field(max_length=200)
    kind: str = Field(max_length=20)  # festival, trip, package
    title: str = Field(max_length=200)
    body: str = Field(max_length=1000)
    link: str | None = Field(default=None, max_length=500)
    read_at: datetime | None = None
    emailed_at: datetime | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc), index=True)
