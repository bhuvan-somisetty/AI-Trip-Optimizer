"""Weekend planner: a timed one- or two-day plan from a start point."""
from datetime import date, time

import pytest

from app import weekend

BLR = (12.9716, 77.5946)


def place(i, name, category, lat, lon, fame):
    return {"id": f"wd-Q{i}", "name": name, "category": category, "latitude": lat, "longitude": lon, "fame": fame,
            "description": None, "image": None, "wikipedia": None}


NORTH = [
    place(1, "Nandi Hills", "Hill", 13.3702, 77.6835, 40),
    place(2, "Bhoga Nandeeshwara Temple", "Temple", 13.3807, 77.6966, 20),
    place(3, "Adiyogi Shiva statue", "Statue", 13.4170, 77.6870, 30),
    place(4, "Gudibande Fort", "Fort", 13.6700, 77.7030, 10),
    place(5, "Lepakshi", "Temple", 13.8040, 77.6100, 35),
    place(6, "Far away falls", "Waterfall", 15.5, 74.0, 90),  # out of reach for a day
]


def rows(plan, kind=None):
    return [r for d in plan["days"] for r in d["rows"] if kind is None or r["kind"] == kind]


def test_drive_estimate_matches_real_trips():
    # A friends' real day trip: about 80 km took 1 h 45 min, 70 km took 1 h 40 min.
    assert 40 <= weekend.AVERAGE_KMH <= 50
    km, minutes = weekend.drive(BLR, (13.3702, 77.6835))
    assert 55 <= km <= 70 and 70 <= minutes <= 95


def test_sun_times_for_bengaluru_in_december():
    rise, sets = weekend.sun_times(date(2026, 12, 5), *BLR)
    assert time(6, 15) <= rise <= time(6, 40) and time(17, 40) <= sets <= time(18, 5)


def test_one_day_plan_starts_at_sunrise_and_comes_home():
    p = weekend.plan(BLR, "Bengaluru", 1, date(2026, 12, 5), True, NORTH)
    day = p["days"][0]
    visits = [r["title"] for r in rows(p, "visit")]
    assert visits[0] == "Nandi Hills" and "Far away falls" not in visits
    assert len(visits) >= 4
    assert "Sunrise" in rows(p, "visit")[0]["notes"]
    assert rows(p)[0]["kind"] == "start" and rows(p)[-1]["title"] == "Back at Bengaluru"
    assert any(r["title"].startswith("Breakfast") for r in rows(p, "meal"))
    assert all(r["km"] > 0 and r["minutes"] > 0 for r in rows(p, "drive"))
    assert day["maps_url"].startswith("https://www.google.com/maps/dir/?api=1") and "waypoints=" in day["maps_url"]
    assert day["total_km"] == sum(r["km"] for r in rows(p, "drive"))


def test_relaxed_start_and_two_days_with_a_night_stop():
    p = weekend.plan(BLR, "Bengaluru", 2, date(2026, 12, 5), False, NORTH)
    assert rows(p)[0]["time"] == "7:00 AM"
    assert len(p["days"]) == 2 and p["days"][0]["rows"][-1]["kind"] == "stay"
    assert p["days"][1]["rows"][-1]["title"] == "Back at Bengaluru"
    seen = [r["title"] for r in rows(p, "visit")]
    assert len(seen) == len(set(seen))  # nothing visited twice


def test_nothing_in_reach():
    assert weekend.plan(BLR, "Bengaluru", 1, date(2026, 12, 5), True, NORTH[5:])["days"] == []


@pytest.fixture
def north(monkeypatch):
    monkeypatch.setattr(weekend, "candidates", lambda lat, lon, days, radius_km=None: (list(NORTH), None))


def test_endpoint_by_place_or_location_and_skip(client, auth_headers, north):
    by_city = client.get("/weekend?place=BLR&day=2026-12-05", headers=auth_headers).json()
    assert by_city["start"]["name"] == "Bangalore" and by_city["days"]
    by_gps = client.get("/weekend?lat=12.93&lon=77.73&day=2026-12-05", headers=auth_headers).json()
    assert by_gps["start"]["name"] == "your location"
    skipped = client.get("/weekend?place=BLR&day=2026-12-05&skip=wd-Q1", headers=auth_headers).json()
    assert "Nandi Hills" not in [s["name"] for d in skipped["days"] for s in d["stops"]]
    assert client.get("/weekend", headers=auth_headers).status_code == 422
    assert client.get("/weekend?place=BLR").status_code == 401


MYSURU = [
    place(11, "Mysore Palace", "Palace", 12.3052, 76.6552, 60),
    place(12, "Chamundeshwari Temple", "Temple", 12.2726, 76.6714, 30),
    place(13, "Mysore Zoo", "Zoo", 12.3023, 76.6644, 25),
    place(14, "Srirangapatna", "Historic district", 12.4144, 76.7041, 35),
    place(15, "Brindavan Gardens", "Botanical garden", 12.4216, 76.5720, 20),
]


def test_a_chosen_destination_keeps_the_day_there_and_leaves_early():
    # A real day trip: Brookefield to Mysuru, out at 4:30 am, back about 10:30 pm.
    brookefield = (12.9667, 77.7167)
    p = weekend.plan(brookefield, "Brookefield", 1, date(2026, 12, 5), False, MYSURU + NORTH, toward=(12.2958, 76.6394))
    visits = [r["title"] for r in rows(p, "visit")]
    assert "Mysore Palace" in visits and "Nandi Hills" not in visits and "Mysore Zoo" in visits
    first = rows(p)[0]["time"]
    assert first.endswith("AM") and int(first.split(":")[0]) < 7
    assert rows(p)[-1]["title"] == "Back at Brookefield"
