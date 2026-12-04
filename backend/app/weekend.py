"""Weekend planner: what to cover in one or two days from where you are, hour by hour.

Places are famous sights around the start point from Wikidata (forts, temples, waterfalls, hills,
lakes, viewpoints...), most famous first. The plan keeps to one direction so the day isn't spent
driving, starts at sunrise when the first stop is a hilltop, puts breakfast and lunch where they
fall, warns when an open-air stop lands in the afternoon heat, and comes home (or, on a two-day
plan, stops for the night and comes home on day 2).

Road distance and time are estimates: straight-line distance x ROAD_FACTOR at AVERAGE_KMH, said as
"about". The Google Maps link per day gives the live route.
"""
import math
from datetime import date, datetime, time, timedelta
from urllib.parse import quote

from app import wikidata

ROAD_FACTOR = 1.3  # roads are about this much longer than the straight line
AVERAGE_KMH = 45  # Indian highways and village roads together
REACH_KM = {1: 110, 2: 230}  # farthest first stop for a one-day and a two-day plan
CLUSTER_KM = 70  # later stops stay this close to the first one
MAX_STOPS_PER_DAY = 6
DAY_END = time(22, 30)  # home (or the night's stay) by about this time; real day trips run 4:30 am to 10:30 pm
RELAXED_START = time(7, 0)
SUNRISE_TYPES = {"Hill", "Mountain", "Viewpoint", "Hill station"}
OPEN_AIR = {"Fort", "Hill", "Mountain", "Viewpoint", "Archaeological site", "Monument", "Hill station", "Beach"}
HOT = (time(12, 0), time(15, 30))

# Wikidata classes for a weekend: the day-trip ones plus hills, peaks, viewpoints, dams and statues.
TYPES = {
    **wikidata.DAY_TRIP_TYPES,
    "Q8502": "Mountain",
    "Q54050": "Hill",
    "Q6017969": "Viewpoint",  # scenic viewpoint
    "Q12323": "Dam",
    "Q131681": "Lake",  # reservoir
    "Q179700": "Statue",
    "Q43501": "Zoo",
    "Q167346": "Botanical garden",
}
VISIT_MINUTES = {
    "Fort": 90, "Palace": 75, "Temple": 45, "Mosque": 30, "Church": 30, "Archaeological site": 90, "Monument": 40,
    "Museum": 90, "National park": 150, "Protected area": 120, "Wildlife sanctuary": 150, "Lake": 60, "Waterfall": 90,
    "Beach": 120, "Hill station": 150, "World Heritage Site": 120, "Historic district": 90, "Mountain": 120,
    "Hill": 120, "Viewpoint": 60, "Dam": 60, "Statue": 60, "Tourist attraction": 60, "Zoo": 150, "Botanical garden": 75,
}


def km_between(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Straight-line (haversine) km."""
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def drive(a: tuple[float, float], b: tuple[float, float]) -> tuple[int, int]:
    """(road km, minutes) estimated; minutes rounded to 5."""
    km = km_between(a, b) * ROAD_FACTOR
    minutes = max(5, round(km / AVERAGE_KMH * 60 / 5) * 5)
    return round(km), minutes


def sun_times(day: date, lat: float, lon: float, tz_hours: float = 5.5) -> tuple[time, time]:
    """Sunrise and sunset, local time (NOAA's approximation; within a few minutes)."""
    n = day.timetuple().tm_yday
    gamma = 2 * math.pi / 365 * (n - 1)
    eqtime = 229.18 * (0.000075 + 0.001868 * math.cos(gamma) - 0.032077 * math.sin(gamma)
                       - 0.014615 * math.cos(2 * gamma) - 0.040849 * math.sin(2 * gamma))
    decl = (0.006918 - 0.399912 * math.cos(gamma) + 0.070257 * math.sin(gamma) - 0.006758 * math.cos(2 * gamma)
            + 0.000907 * math.sin(2 * gamma) - 0.002697 * math.cos(3 * gamma) + 0.00148 * math.sin(3 * gamma))
    phi = math.radians(lat)
    cos_ha = math.cos(math.radians(90.833)) / (math.cos(phi) * math.cos(decl)) - math.tan(phi) * math.tan(decl)
    ha = math.degrees(math.acos(max(-1.0, min(1.0, cos_ha))))

    def clock(minutes_utc: float) -> time:
        m = int(round(minutes_utc + tz_hours * 60)) % (24 * 60)
        return time(m // 60, m % 60)

    return clock(720 - 4 * (lon + ha) - eqtime), clock(720 - 4 * (lon - ha) - eqtime)


def next_saturday(today: date) -> date:
    return today + timedelta(days=(5 - today.weekday()) % 7)


def candidates(lat: float, lon: float, days: int, radius_km: int | None = None) -> tuple[list[dict], str | None]:
    """Famous places within reach, from Wikidata (cached a week per rounded point)."""
    radius = radius_km or REACH_KM[days] + 20
    key = ("weekend", round(lat, 2), round(lon, 2), radius)
    hit = wikidata._cache.get(key)
    if hit and (datetime.now().timestamp() - hit[0]) < wikidata.CACHE_HOURS * 3600:
        return hit[1], None
    sparql = wikidata.QUERY % {
        "lat": lat, "lon": lon, "radius": radius, "min_km": 0 if radius_km else 8, "min_links": 3,
        "types": " ".join(f"wd:{q}" for q in TYPES),
    }
    try:
        found = wikidata.rows_to_places(wikidata._query(sparql), TYPES, "weekend", 40)
    except Exception as e:  # noqa: BLE001  (any failure: say so, don't break the page)
        return [], f"Wikidata couldn't be reached right now: {e}"
    found = [p for p in found if p["latitude"] is not None]
    wikidata._cache[key] = (datetime.now().timestamp(), found)
    return found, None


def _at(d: date, t: time) -> datetime:
    return datetime.combine(d, t)


def _hhmm(dt: datetime) -> str:
    return dt.strftime("%I:%M %p").lstrip("0")


def maps_link(points: list[tuple[float, float]]) -> str:
    """Google Maps directions through every point (Maps allows 9 waypoints)."""
    fmt = [f"{a:.5f},{b:.5f}" for a, b in points]
    url = f"https://www.google.com/maps/dir/?api=1&origin={fmt[0]}&destination={fmt[-1]}&travelmode=driving"
    if len(fmt) > 2:
        url += "&waypoints=" + quote("|".join(fmt[1:-1][:9]), safe=",")
    return url


def plan(start: tuple[float, float], start_name: str, days: int, day: date, sunrise_start: bool, places: list[dict],
         toward: tuple[float, float] | None = None) -> dict:
    """The whole plan: per day a list of timed rows, plus totals, sun times and a route link.

    `toward` (a chosen destination, e.g. Mysuru) keeps the trip around that place; otherwise it
    heads for the most famous place within reach.
    """
    limit = REACH_KM[days] + (60 if toward else 0)
    reach = [p for p in places if km_between(start, (p["latitude"], p["longitude"])) <= limit]
    if not reach:
        return {"days": [], "notice": "No well-known places found within reach of this start point."}
    a_point = toward or (reach[0]["latitude"], reach[0]["longitude"])
    pool = [p for p in reach if km_between(a_point, (p["latitude"], p["longitude"])) <= CLUSTER_KM]
    out_days = []
    # Spread the stops over the days, so day 2 isn't left empty.
    per_day = max(2, min(MAX_STOPS_PER_DAY, math.ceil(len(pool) / days)))
    at = start
    used: set[str] = set()
    for n in range(days):
        today = day + timedelta(days=n)
        sunrise, sunset = sun_times(today, *start)
        last_day = n == days - 1
        rows: list[dict] = []
        route = [at]
        # Today's stops: the most famous ones left (plus a hilltop for sunrise), then visited
        # nearest-first, so the day covers the best places rather than whatever is on the way.
        todo = sorted((p for p in pool if p["id"] not in used), key=lambda p: -p["fame"])[:per_day]
        # Nearest first from where we are, but begin at a hilltop for sunrise when one is close.
        first = None
        if sunrise_start and n == 0:
            hills = [p for p in pool if p["id"] not in used and p["category"] in SUNRISE_TYPES
                     and drive(at, (p["latitude"], p["longitude"]))[1] <= 150]
            first = hills[0] if hills else None
            if first is not None and first not in todo:
                todo = [first, *todo[:-1]]
        if first is None and todo:
            first = min(todo, key=lambda p: km_between(at, (p["latitude"], p["longitude"])))
        if first is None:
            break
        km, mins = drive(at, (first["latitude"], first["longitude"]))
        if first["category"] in SUNRISE_TYPES and sunrise_start and n == 0:
            clock = _at(today, sunrise) - timedelta(minutes=mins + 20)
        else:
            clock = _at(today, RELAXED_START if n == 0 else time(8, 0))
            if n == 0 and mins > 120:  # a long drive: leave early to arrive by about 8:30
                clock = min(clock, _at(today, time(8, 30)) - timedelta(minutes=mins))
        rows.append({"kind": "start", "time": _hhmm(clock), "title": f"Leave {start_name if n == 0 else 'your stay'}", "notes": ""})
        had_breakfast = had_lunch = False
        stops = 0
        current = first
        total_km = 0
        while current is not None and stops < per_day:
            point = (current["latitude"], current["longitude"])
            km, mins = drive(at, point)
            # Would we still get home (or to tonight's stay) in time after this stop?
            visit = VISIT_MINUTES.get(current["category"] or "", 60)
            home_km, home_mins = drive(point, start) if last_day else (0, 0)
            if stops and clock + timedelta(minutes=mins + visit + home_mins) > _at(today, DAY_END):
                break
            rows.append({"kind": "drive", "time": _hhmm(clock), "end": _hhmm(clock + timedelta(minutes=mins)),
                         "title": f"Drive to {current['name']}", "notes": f"About {km} km, {mins} min", "km": km, "minutes": mins})
            clock += timedelta(minutes=mins)
            total_km += km
            if not had_breakfast and clock.time() >= time(7, 30) and clock.time() <= time(10, 30):
                rows.append({"kind": "meal", "time": _hhmm(clock), "end": _hhmm(clock + timedelta(minutes=45)),
                             "title": f"Breakfast near {current['name']}", "notes": "Local eateries around the stop"})
                clock += timedelta(minutes=45)
                had_breakfast = True
            notes = []
            if current["category"] in SUNRISE_TYPES and abs((clock - _at(today, sunrise)).total_seconds()) <= 45 * 60:
                notes.append(f"Sunrise about {_hhmm(_at(today, sunrise))}; carry a torch for the walk up")
            if current["category"] in OPEN_AIR and HOT[0] <= clock.time() <= HOT[1]:
                notes.append("Afternoon sun: carry water and a cap, or swap with an indoor stop")
            if current.get("description"):
                notes.append(current["description"])
            rows.append({"kind": "visit", "time": _hhmm(clock), "end": _hhmm(clock + timedelta(minutes=visit)),
                         "title": current["name"], "notes": "; ".join(notes), "category": current["category"],
                         "place": {k: current.get(k) for k in ("id", "name", "category", "latitude", "longitude", "image", "wikipedia")}})
            clock += timedelta(minutes=visit)
            if not had_breakfast and time(7, 30) <= clock.time() <= time(10, 30):
                rows.append({"kind": "meal", "time": _hhmm(clock), "end": _hhmm(clock + timedelta(minutes=45)),
                             "title": f"Breakfast near {current['name']}", "notes": "Local eateries around the stop"})
                clock += timedelta(minutes=45)
                had_breakfast = True
            elif clock.time() > time(10, 30):
                had_breakfast = True  # too late for breakfast now; lunch covers it
            if not had_lunch and clock.time() >= time(12, 30):
                rows.append({"kind": "meal", "time": _hhmm(clock), "end": _hhmm(clock + timedelta(minutes=60)),
                             "title": f"Lunch near {current['name']}", "notes": "Local restaurants near the stop"})
                clock += timedelta(minutes=60)
                had_lunch = True
            used.add(current["id"])
            route.append(point)
            at = point
            stops += 1
            rest = [p for p in todo if p["id"] not in used]
            if not rest:
                current = None
                break
            # Next: the nearest; in the midday heat, a shaded stop if one is about as near.
            rest.sort(key=lambda p: km_between(at, (p["latitude"], p["longitude"])))
            current = rest[0]
            if HOT[0] <= clock.time() <= HOT[1] and current["category"] in OPEN_AIR:
                shaded = [p for p in rest[:4] if p["category"] not in OPEN_AIR
                          and km_between(at, (p["latitude"], p["longitude"])) <= km_between(at, point) + 15 + km_between(at, (current["latitude"], current["longitude"]))]
                current = shaded[0] if shaded else current
            # On a one-day plan, leave the far-off ones out rather than end the day 150 km away.
            if last_day and km_between(start, (current["latitude"], current["longitude"])) > limit:
                current = None
        if first_time := rows[0]["time"]:
            sunset_at = _at(today, sunset)
            if _at(today, datetime.strptime(first_time, "%I:%M %p").time()) < sunset_at < clock:
                rows.append({"kind": "note", "time": _hhmm(sunset_at), "title": "Sunset", "notes": "Good light for the stop you're at"})
        if last_day:
            km, mins = drive(at, start)
            rows.append({"kind": "drive", "time": _hhmm(clock), "end": _hhmm(clock + timedelta(minutes=mins)),
                         "title": f"Drive back to {start_name}", "notes": f"About {km} km, {mins} min", "km": km, "minutes": mins})
            total_km += km
            if (clock + timedelta(minutes=mins)).time() >= time(20, 0) or clock.time() >= time(19, 0):
                rows.append({"kind": "meal", "time": _hhmm(clock + timedelta(minutes=mins // 2)), "title": "Dinner stop on the way back", "notes": ""})
            clock += timedelta(minutes=mins)
            rows.append({"kind": "end", "time": _hhmm(clock), "title": f"Back at {start_name}", "notes": ""})
            route.append(start)
        else:
            rows.append({"kind": "stay", "time": _hhmm(clock), "title": f"Night near {current_name(route, pool, at)}",
                         "notes": "Book a homestay or hotel nearby; start day 2 from here"})
        rows.sort(key=lambda r: _sort_key(r, today))
        out_days.append({
            "day": n + 1, "date": today.isoformat(), "sunrise": _hhmm(_at(today, sunrise)), "sunset": _hhmm(_at(today, sunset)),
            "total_km": total_km, "rows": rows, "maps_url": maps_link(route),
            "stops": [r["place"] for r in rows if r["kind"] == "visit"],
        })
    return {"days": out_days, "notice": None}


def current_name(route: list, pool: list[dict], at: tuple[float, float]) -> str:
    near = min(pool, key=lambda p: km_between(at, (p["latitude"], p["longitude"])))
    return near["name"]


def _sort_key(row: dict, day: date):
    t = datetime.strptime(row["time"], "%I:%M %p").time()
    order = {"start": 0, "drive": 1, "meal": 2, "visit": 3, "note": 4, "stay": 5, "end": 6}
    return (t, order.get(row["kind"], 9))
