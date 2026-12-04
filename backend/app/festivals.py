"""Festival and holiday rush periods in India, when flights, trains and buses fill up and fares climb.

The same calendar as the web app's frontend/src/lib/festivals.ts (keep both in step). Festival dates
follow the lunar calendar, so they are listed per year: the 2027 dates are from timeanddate.com's
India holiday list (checked 23 Nov 2026). Each window starts a few days before the festival, when
people travel home, and ends a few days after, when they return. Christmas to New Year and the
summer school holidays repeat every year. Add the next year's festivals before the last one passes.
"""
from datetime import date, timedelta

DATED = [
    {"name": "Makar Sankranti and Pongal", "from": "2027-01-10", "to": "2027-01-18", "region": "Tamil Nadu, Andhra Pradesh, Telangana, Karnataka and Gujarat"},
    {"name": "Eid ul-Fitr", "from": "2027-03-07", "to": "2027-03-12"},
    {"name": "Holi", "from": "2027-03-18", "to": "2027-03-25", "region": "North India"},
    {"name": "Easter weekend", "from": "2027-03-26", "to": "2027-03-28"},
    {"name": "Independence Day and Raksha Bandhan", "from": "2027-08-13", "to": "2027-08-18"},
    {"name": "Ganesh Chaturthi", "from": "2027-09-01", "to": "2027-09-07", "region": "Maharashtra and Goa"},
    {"name": "Onam", "from": "2027-09-08", "to": "2027-09-14", "region": "Kerala"},
    {"name": "Durga Puja and Dussehra", "from": "2027-10-03", "to": "2027-10-11", "region": "West Bengal and East India"},
    {"name": "Diwali and Chhath Puja", "from": "2027-10-24", "to": "2027-11-06"},
]

# Rush periods that repeat every year, as MM-DD (Christmas runs into the next year).
YEARLY = [
    {"name": "Christmas and New Year", "from": "12-20", "to": "01-04"},
    {"name": "Summer school holidays", "from": "05-01", "to": "06-15"},
]


def _yearly_windows(year: int) -> list[dict]:
    out = []
    for y in YEARLY:
        end_year = year + 1 if y["to"] < y["from"] else year
        out.append({"name": y["name"], "from": f"{year}-{y['from']}", "to": f"{end_year}-{y['to']}"})
    return out


def calendar(today: date, days: int = 400) -> list[dict]:
    """Every rush period that hasn't ended yet and starts within `days`, soonest first.

    Each entry: name, start, end (dates), region (or None) and days_left until it starts
    (0 or less while it is on).
    """
    windows = [*DATED, *_yearly_windows(today.year - 1), *_yearly_windows(today.year), *_yearly_windows(today.year + 1)]
    out = []
    for w in windows:
        start, end = date.fromisoformat(w["from"]), date.fromisoformat(w["to"])
        if end < today or start > today + timedelta(days=days):
            continue
        out.append({
            "name": w["name"], "start": start, "end": end, "region": w.get("region"),
            "days_left": (start - today).days,
        })
    out.sort(key=lambda f: f["start"])
    return out


def rush_during(start: date, end: date) -> dict | None:
    """The first rush period that overlaps a trip from `start` to `end`, if any."""
    for f in calendar(start - timedelta(days=1), days=(end - start).days + 2):
        if f["start"] <= end and f["end"] >= start:
            return f
    return None
