"""GET /weekend: an hour-by-hour one- or two-day plan from a city or the user's location."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query

from app import weekend
from app.models import User
from app.security import get_current_user
from app.travel_data import PLACES

router = APIRouter(tags=["weekend"])


@router.get("/weekend")
def weekend_plan(
    place: str | None = Query(None, max_length=40, description="a place code, e.g. BLR or mysuru"),
    lat: float | None = Query(None, ge=-90, le=90),
    lon: float | None = Query(None, ge=-180, le=180),
    days: int = Query(1, ge=1, le=2),
    day: date | None = Query(None, description="the first day; defaults to the coming Saturday"),
    sunrise: bool = Query(True, description="start at sunrise when the first stop is a hilltop"),
    to: str | None = Query(None, max_length=40, description="optional destination place code, e.g. mysuru"),
    skip: str | None = Query(None, max_length=600, description="comma-separated place ids to leave out"),
    _: User = Depends(get_current_user),
):
    if lat is not None and lon is not None:
        start, name = (lat, lon), "your location"
    elif place and (p := PLACES.get(place) or PLACES.get(place.upper())):
        start, name = (p["latitude"], p["longitude"]), p["city"]
    else:
        raise HTTPException(status_code=422, detail="Give a place, or your location (lat and lon)")
    first = day or weekend.next_saturday(date.today())
    toward = None
    if to:
        t = PLACES.get(to) or PLACES.get(to.upper())
        if t is None:
            raise HTTPException(status_code=422, detail="Unknown destination")
        toward = (t["latitude"], t["longitude"])
    # With a destination, look for places around it rather than around home.
    places, notice = weekend.candidates(*(toward or start), days, radius_km=weekend.CLUSTER_KM if toward else None)
    left_out = set((skip or "").split(","))
    places = [p for p in places if p["id"] not in left_out]
    result = weekend.plan(start, name, days, first, sunrise, places, toward)
    return {"start": {"name": name, "latitude": start[0], "longitude": start[1]}, "days_asked": days,
            "estimate_note": f"Road distances and times are estimates (straight line x {weekend.ROAD_FACTOR}, {weekend.AVERAGE_KMH} km/h). Open the route in Google Maps for live traffic.",
            "source": "Places: Wikidata and Wikipedia", **result, "notice": notice or result["notice"]}
