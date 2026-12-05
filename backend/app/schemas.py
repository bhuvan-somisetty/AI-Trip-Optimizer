import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_serializer, field_validator, model_validator

from app.models import AuditEventType, DecisionOutcome, TripStatus, UserRole
from app.travel_data import INDIA_PLACES

# A trip end: an IATA airport code, or the code of an Indian city or town ("ayodhya", "rampur-up").
PLACE_CODE = r"^([A-Za-z]{3}|[a-z0-9][a-z0-9-]{1,39})$"


def place_code(value: str) -> str:
    """Airport codes upper case ("blr" -> "BLR"); an Indian place's code as it is, if it exists."""
    if value in INDIA_PLACES:
        return value
    if len(value) == 3 and value.isalpha():
        return value.upper()
    raise ValueError(f"Unknown place {value!r}")


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str
    name: str | None = Field(default=None, max_length=100)  # optional display name


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class GoogleLoginRequest(BaseModel):
    # The ID token (JWT) that Google's sign-in button hands the browser.
    credential: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    id: uuid.UUID
    email: str
    name: str | None = None
    role: UserRole


class ProfileUpdate(BaseModel):
    """PATCH /me. The email is the sign-in identity, so only the display name can change."""

    name: str = Field(min_length=1, max_length=100)

    @field_validator("name")
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Name cannot be blank")
        return value.strip()


class TravelPolicyBody(BaseModel):
    """PUT /policy: the whole company policy. Amounts are INR."""

    # A flight fare (per traveler, per leg) above this is flagged for manager approval.
    manager_approval_flight_over: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    # Hotel caps per night: domestic, and international destinations.
    max_nightly_rate: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    max_nightly_rate_intl: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    # Business class is only allowed on flights at least this long.
    business_class_min_hours: float = Field(ge=0, le=24)
    # Trips should start at least this many days after they're optimized.
    advance_booking_days: int = Field(ge=0, le=365)
    # Preferred vendors: they win price ties, never at a higher price.
    preferred_airlines: list[str] = Field(default_factory=list, max_length=50)

    @field_serializer("manager_approval_flight_over", "max_nightly_rate", "max_nightly_rate_intl")
    def amount_as_number(self, value: Decimal) -> float:
        return float(value)


class TravelPolicyResponse(TravelPolicyBody):
    updated_at: datetime | None = None  # None while the built-in defaults apply
    updated_by: str | None = None  # email of the admin who last changed it


class TravelerCreate(BaseModel):
    name: str
    preferences: dict = {}

    @field_validator("preferences")
    @classmethod
    def saved_trip_preferences(cls, value: dict) -> dict:
        # preferences["saved"]: this traveller's trip defaults, saved from the planner and used to fill in
        # their next trip. Same rules as GET/PUT /preferences.
        if value.get("saved") is not None:
            value = {**value, "saved": TripPreferences.model_validate(value["saved"]).model_dump()}
        return value


class TravelerResponse(BaseModel):
    id: uuid.UUID
    name: str
    preferences: dict
    created_by: uuid.UUID


class TripCreate(BaseModel):
    traveler_id: uuid.UUID
    # A 3-letter IATA airport code ("BLR"), or an Indian city or town ("ayodhya"); see
    # travel_data.PLACES. A town without an airport flies from its nearest one.
    origin: str = Field(pattern=PLACE_CODE)
    destination: str = Field(pattern=PLACE_CODE)
    dates: tuple[date, date]  # [start, end], matches 07_API_Specification.md
    budget: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    preferences: dict = {}

    @field_validator("origin", "destination")
    @classmethod
    def uppercase_code(cls, value: str) -> str:
        return place_code(value)

    @model_validator(mode="after")
    def end_not_before_start(self):
        if self.dates[1] < self.dates[0]:
            raise ValueError("End date cannot be before start date")
        return self

    @model_validator(mode="after")
    def origin_differs_from_destination(self):
        if self.origin == self.destination:
            raise ValueError("Origin and destination must be different")
        return self


class TripUpdate(BaseModel):
    """PATCH /trips/{id}: send only the fields that change. `preferences` replaces the whole dict."""

    traveler_id: uuid.UUID | None = None
    origin: str | None = Field(default=None, pattern=PLACE_CODE)
    destination: str | None = Field(default=None, pattern=PLACE_CODE)
    dates: tuple[date, date] | None = None
    budget: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    preferences: dict | None = None

    @field_validator("origin", "destination")
    @classmethod
    def uppercase_code(cls, value: str | None) -> str | None:
        return place_code(value) if value else value

    @model_validator(mode="after")
    def end_not_before_start(self):
        if self.dates and self.dates[1] < self.dates[0]:
            raise ValueError("End date cannot be before start date")
        return self


class TripResponse(BaseModel):
    id: uuid.UUID
    traveler_id: uuid.UUID
    origin: str
    destination: str
    dates: tuple[date, date]
    budget: Decimal
    preferences: dict
    status: TripStatus
    failure_reason: str | None = None
    created_by: uuid.UUID

    @field_serializer("budget")
    def budget_as_number(self, value: Decimal) -> float:
        # Pydantic would emit a Decimal as the string "60000.00"; the API spec (and
        # the frontend) expect a JSON number.
        return float(value)

    @model_validator(mode="before")
    @classmethod
    def build_dates(cls, data):
        # Trip rows store start_date/end_date; the API exposes them as one `dates` pair.
        if hasattr(data, "start_date"):
            return {
                "id": data.id,
                "traveler_id": data.traveler_id,
                "origin": data.origin,
                "destination": data.destination,
                "dates": (data.start_date, data.end_date),
                "budget": data.budget,
                "preferences": data.preferences,
                "status": data.status,
                "failure_reason": data.failure_reason,
                "created_by": data.created_by,
            }
        return data


class ItineraryResponse(BaseModel):
    flight: dict
    # None when no return fare was found on the end date (the flags say so), and on
    # itineraries saved before return flights were searched.
    return_flight: dict | None = None
    hotel: dict | None
    total_cost: float
    # PRD US-010: the median options that met every rule minus the chosen ones, summed.
    # None on itineraries saved before savings were worked out.
    savings: float | None = None
    within_budget: bool
    flags: list[str]
    rationale: str
    # "flight"/"return"/"stay" line items a reviewer swapped in by hand; empty when untouched.
    picked: list[str] = []
    # False for itineraries saved before edits existed: re-optimize to make them editable.
    editable: bool = True
    # Every hotel found (up to 30, cheapest first), to choose a different one.
    hotel_options: list[dict] = []


class ItineraryEdit(BaseModel):
    """PATCH /trips/{id}/itinerary: swap one line item for another option from the same search."""

    kind: Literal["flight", "return", "stay"]
    option_id: str


class LedgerEntryResponse(BaseModel):
    # "flight", "return" or "stay"; None for itineraries saved before the pipeline recorded it.
    kind: str | None = None
    alternative: str
    # None for a train or bus whose fare isn't published (a trip by train or bus).
    price: float | None = None
    won: bool
    reason: str


class TripResultResponse(BaseModel):
    """What POST /trips/{id}/optimize and GET /trips/{id}/itinerary return.

    On success `itinerary` and `tradeoff_ledger` are filled and `reason` is null;
    on OPTIMIZATION_FAILED `itinerary` is null and `reason` says why.
    """

    status: TripStatus
    itinerary: ItineraryResponse | None
    tradeoff_ledger: list[LedgerEntryResponse]
    reason: str | None


class WhatIfRequest(BaseModel):
    """POST /trips/{id}/preview and /preview/apply (PRD US-011): the inputs to change.

    Only the fields sent are changed. Sending a preference as null removes it, so the
    optimizer stops screening on it; leaving it out keeps the trip's current value.
    """

    budget: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    cabin_class: Literal["economy", "premium_economy", "business"] | None = None
    max_stops: int | None = Field(default=None, ge=0, le=2)
    min_hotel_rating: float | None = Field(default=None, ge=0, le=5)

    @model_validator(mode="after")
    def something_changes(self):
        if not self.model_fields_set:
            raise ValueError("Change at least one input: budget, cabin_class, max_stops or min_hotel_rating")
        if "budget" in self.model_fields_set and self.budget is None:
            raise ValueError("budget can't be removed, only changed")
        return self


class Change(BaseModel):
    """One field that differs between the saved trip and the preview."""

    field: str
    before: str | float | int | bool | None
    after: str | float | int | bool | None


class WhatIfResponse(BaseModel):
    """The preview next to what is saved. Nothing is saved by POST /trips/{id}/preview."""

    inputs: list[Change]  # the inputs that were changed
    preview: TripResultResponse  # status is what the trip would become: OPTIMIZED or OPTIMIZATION_FAILED
    diff: list[Change]  # what that changes in the itinerary; empty if the result is the same


class DashboardResponse(BaseModel):
    """GET /dashboard (PRD US-010). Money is in INR."""

    period: str  # e.g. "2026-Q4", "2026-11", "2026", or "all"
    trips_created: int
    trips_decided: int
    approved: int
    rejected: int
    total_spend: float  # sum of approved itineraries' totals
    avg_savings: float | None  # over approved itineraries that have a savings figure
    avg_turnaround_hours: float | None  # trip created -> decided, over decided trips


class DecisionCreate(BaseModel):
    outcome: DecisionOutcome
    reason: str | None = None

    @field_validator("reason")
    @classmethod
    def blank_reason_is_none(cls, value: str | None) -> str | None:
        # "   " is not a reason; the endpoint then treats it as missing.
        return value.strip() or None if value is not None else None


class DecisionResponse(BaseModel):
    id: uuid.UUID
    trip_id: uuid.UUID
    outcome: DecisionOutcome
    reason: str | None
    decided_by: uuid.UUID
    decided_at: datetime


class AuditEventResponse(BaseModel):
    id: uuid.UUID
    trip_id: uuid.UUID | None
    event_type: AuditEventType
    actor: str  # email of the user who did it (stable: use it to filter by person)
    actor_name: str | None = None  # their display name, None until they set one
    summary: str
    payload: dict
    created_at: datetime


# ---- saved preferences (GET/PUT /preferences) ---------------------------------------------------

INTERESTS = ("pilgrimage", "beach", "hills", "trek", "adventure", "backwaters", "heritage", "wildlife", "nature", "food", "culture",
             "nightlife", "sunrise", "waterfalls")
PACKAGE_CATEGORIES = ("pilgrimage", "beach", "hills", "trek", "adventure", "backwaters", "heritage", "wildlife", "weekend")
TRAVEL_TYPES = ("solo", "couple", "family", "friends", "group")


class TripPreferences(BaseModel):
    """Defaults for new trips. Every field is optional: unset means "ask me each time"."""

    home_city: str | None = Field(default=None, pattern=PLACE_CODE)
    budget_min: int | None = Field(default=None, ge=0, le=10_000_000)
    budget_max: int | None = Field(default=None, ge=1000, le=10_000_000)
    trip_days: int | None = Field(default=None, ge=1, le=60)
    modes: list[Literal["flight", "train", "bus"]] = Field(default_factory=list, max_length=3)
    priority: Literal["cheapest", "balanced", "comfort", "fastest"] | None = None
    cabin: Literal["economy", "premium_economy", "business"] | None = None
    hotel_style: Literal["budget", "standard", "premium", "luxury"] | None = None
    min_hotel_rating: float | None = Field(default=None, ge=3, le=5)
    amenities: list[str] = Field(default_factory=list, max_length=10)
    travel_with: Literal["solo", "couple", "family", "friends", "group"] | None = None
    interests: list[Literal[INTERESTS]] = Field(default_factory=list, max_length=len(INTERESTS))  # type: ignore[valid-type]
    food: Literal["any", "veg", "non_veg", "vegan", "jain"] | None = None
    # Fill the trip planner from these automatically (the planner still shows and lets you change them).
    auto_apply: bool = True

    @field_validator("home_city")
    @classmethod
    def known_place(cls, value: str | None) -> str | None:
        return place_code(value) if value else None

    @model_validator(mode="after")
    def budget_range(self):
        if self.budget_min is not None and self.budget_max is not None and self.budget_min > self.budget_max:
            raise ValueError("Lowest budget cannot be above the highest")
        return self


class NotifyPreferences(BaseModel):
    in_app: bool = True
    email: bool = False
    festivals: bool = True  # festival and holiday rush alerts
    trip_reminders: bool = True  # "your trip starts in 10 days and isn't booked"
    packages: bool = True  # new packages that match your interests
    lead_days: int = Field(default=30, ge=7, le=90)  # how early festival alerts start


class PreferencesBody(BaseModel):
    trip: TripPreferences = Field(default_factory=TripPreferences)
    notify: NotifyPreferences = Field(default_factory=NotifyPreferences)


class PreferencesResponse(PreferencesBody):
    updated_at: datetime | None = None  # None until the user saves preferences once


# ---- saved recommendations (/saved) -------------------------------------------------------------

class SavedItemCreate(BaseModel):
    kind: Literal["destination", "hotel", "restaurant", "place", "package", "itinerary"]
    ref: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=200)
    subtitle: str | None = Field(default=None, max_length=300)
    link: str | None = Field(default=None, max_length=500, pattern=r"^/")  # in-app links only
    data: dict = Field(default_factory=dict)


class SavedItemResponse(SavedItemCreate):
    id: uuid.UUID
    created_at: datetime


# ---- travel packages (/packages) ----------------------------------------------------------------

class ItineraryDay(BaseModel):
    day: int = Field(ge=1, le=60)
    title: str = Field(min_length=1, max_length=150)
    detail: str = Field(default="", max_length=1000)


class PackageInclusions(BaseModel):
    stay: list[str] = Field(default_factory=list, max_length=20)
    transport: list[str] = Field(default_factory=list, max_length=20)
    meals: list[str] = Field(default_factory=list, max_length=20)
    activities: list[str] = Field(default_factory=list, max_length=30)


class StartingPoint(BaseModel):
    """One way to take a package, e.g. "Join at Leh" or "All inclusive from Bengaluru"."""

    label: str = Field(min_length=2, max_length=80)
    from_city: str = Field(min_length=2, max_length=60)  # where the traveller sets off
    price: Decimal = Field(gt=0, max_digits=12, decimal_places=2)  # per person
    includes: str = Field(default="", max_length=300)  # travel to the start, e.g. "Return flights Bengaluru-Leh"
    pickup: str = Field(min_length=2, max_length=200)  # where and when the package picks you up
    drop: str = Field(min_length=2, max_length=200)  # where it leaves you at the end

    @field_serializer("price")
    def price_as_number(self, value: Decimal) -> float:
        return float(value)


class PackageFeature(BaseModel):
    """Something in or around a package the traveller can keep, drop or add, e.g. "Bungee jumping"."""

    name: str = Field(min_length=2, max_length=80)
    detail: str = Field(default="", max_length=200)
    price: Decimal = Field(ge=0, max_digits=12, decimal_places=2)  # per person
    included: bool = True  # in the listed price
    removable: bool = True  # an included feature the traveller may drop for `price` off

    @field_serializer("price")
    def price_as_number(self, value: Decimal) -> float:
        return float(value)


class GroupDiscount(BaseModel):
    min_people: int = Field(ge=2, le=50)
    percent: int = Field(ge=1, le=50)


class PackageBody(BaseModel):
    """POST/PUT /packages (admins). Price is INR per person."""

    title: str = Field(min_length=3, max_length=150)
    destination: str = Field(min_length=2, max_length=120)
    region: str = Field(min_length=2, max_length=80)
    place_code: str | None = Field(default=None, pattern=PLACE_CODE)
    category: Literal[PACKAGE_CATEGORIES]  # type: ignore[valid-type]
    travel_types: list[Literal[TRAVEL_TYPES]] = Field(default_factory=list, max_length=5)  # type: ignore[valid-type]
    price: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    duration_days: int = Field(ge=1, le=60)
    nights: int = Field(ge=0, le=60)
    start_city: str | None = Field(default=None, max_length=80)
    best_season: str | None = Field(default=None, max_length=120)
    image_url: str | None = Field(default=None, max_length=500, pattern=r"^https://")
    photo_title: str | None = Field(default=None, max_length=150)  # Wikipedia page for a photo
    summary: str = Field(min_length=10, max_length=400)
    highlights: list[str] = Field(default_factory=list, max_length=12)
    itinerary: list[ItineraryDay] = Field(default_factory=list, max_length=60)
    inclusions: PackageInclusions = Field(default_factory=PackageInclusions)
    exclusions: list[str] = Field(default_factory=list, max_length=20)
    extra_costs: str | None = Field(default=None, max_length=400)
    agency_name: str = Field(min_length=2, max_length=120)
    agency_contact: str | None = Field(default=None, max_length=200)
    agency_url: str | None = Field(default=None, max_length=500, pattern=r"^https?://")
    agency_phone: str | None = Field(default=None, pattern=r"^\+?[0-9 -]{7,20}$")
    agency_email: EmailStr | None = None
    starting_points: list[StartingPoint] = Field(default_factory=list, max_length=6)
    group_discounts: list[GroupDiscount] = Field(default_factory=list, max_length=5)
    features: list[PackageFeature] = Field(default_factory=list, max_length=20)
    source_url: str | None = Field(default=None, max_length=500, pattern=r"^https://")  # the operator's own listing
    source_checked: date | None = None  # when its price and details were last checked

    @field_validator("place_code")
    @classmethod
    def known_place(cls, value: str | None) -> str | None:
        return place_code(value) if value else None

    @model_validator(mode="after")
    def nights_fit_days(self):
        if self.nights > self.duration_days:
            raise ValueError("A package cannot have more nights than days")
        if len({s.label for s in self.starting_points}) < len(self.starting_points):
            raise ValueError("Each starting point needs its own label")
        if len({f.name for f in self.features}) < len(self.features):
            raise ValueError("Each feature needs its own name")
        if len({g.min_people for g in self.group_discounts}) < len(self.group_discounts):
            raise ValueError("Each group discount needs a different group size")
        # The listed price is the cheapest way to take the package ("from Rs ...").
        if self.starting_points:
            self.price = min(s.price for s in self.starting_points)
        self.group_discounts.sort(key=lambda g: g.min_people)
        return self

    @field_serializer("price")
    def price_as_number(self, value: Decimal) -> float:
        return float(value)


class PackageResponse(PackageBody):
    id: uuid.UUID
    status: Literal["DRAFT", "PENDING", "APPROVED", "ARCHIVED"]
    is_sample: bool
    created_at: datetime
    updated_at: datetime


class PackageStatusUpdate(BaseModel):
    status: Literal["DRAFT", "PENDING", "APPROVED", "ARCHIVED"]


class EnquiryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    phone: str = Field(pattern=r"^\+?[0-9 -]{7,20}$")
    email: EmailStr
    travel_date: date | None = None
    travellers: int = Field(default=1, ge=1, le=50)
    starting_point: str | None = Field(default=None, max_length=80)
    removed: list[str] = Field(default_factory=list, max_length=20)  # included features to drop
    added: list[str] = Field(default_factory=list, max_length=20)  # add-ons wanted
    message: str | None = Field(default=None, max_length=1000)


class EnquiryResponse(EnquiryCreate):
    estimated_total: Decimal | None = None  # all travellers, after group discount

    @field_serializer("estimated_total")
    def total_as_number(self, value: Decimal | None) -> float | None:
        return None if value is None else float(value)

    id: uuid.UUID
    package_id: uuid.UUID
    package_title: str | None = None
    status: str
    created_at: datetime


class EnquiryStatusUpdate(BaseModel):
    # NEW: in review; CONTACTED: the operator called; CONFIRMED: booked; CANCELLED or CLOSED: ended.
    status: Literal["NEW", "CONTACTED", "CONFIRMED", "CANCELLED", "CLOSED"]


# ---- notifications (/notifications) -------------------------------------------------------------

class NotificationResponse(BaseModel):
    id: uuid.UUID
    kind: str
    title: str
    body: str
    link: str | None
    read: bool
    created_at: datetime


class NotificationList(BaseModel):
    unread: int
    items: list[NotificationResponse]


class FestivalResponse(BaseModel):
    name: str
    start: date
    end: date
    region: str | None
    days_left: int
