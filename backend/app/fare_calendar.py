"""The cheapest flight fare on each day of a month, so a traveller can pick a cheap day to fly.

From Travelpayouts' grouped prices (the same TRAVELPAYOUTS_TOKEN as the flight fallback): the lowest
fare other travellers found for each departure day in the last few days. These are cached fares,
not a live search, so the page says so; the trip's own optimize run then searches the chosen day
live. It spends no SerpApi searches.
"""
import re

from app import config
from app.travel_data import TRAVELPAYOUTS_URL, TravelDataError, _cached, _request, flight_airport

GROUPED_URL = TRAVELPAYOUTS_URL.rsplit("/", 1)[0] + "/grouped_prices"
SOURCE = "Travelpayouts (fares other travellers found in the last few days)"
MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def month_fares(origin: str, destination: str, month: str) -> dict:
    """{month, days: [{date, price, airline, transfers}], cheapest: [dates], source}. Towns use their
    nearest airport. Raises TravelDataError when fares can't be read."""
    if not MONTH.match(month):
        raise ValueError("month must look like 2026-12")
    if not config.TRAVELPAYOUTS_TOKEN:
        raise TravelDataError("The fare calendar isn't set up on the server (no TRAVELPAYOUTS_TOKEN)")
    frm, to = flight_airport(origin), flight_airport(destination)

    def fetch():
        return _request("Travelpayouts", "GET", GROUPED_URL, params={
            "origin": frm, "destination": to, "departure_at": month, "group_by": "departure_at",
            "currency": "inr", "market": "in", "token": config.TRAVELPAYOUTS_TOKEN,
        })

    body = _cached(("fare_calendar", frm, to, month), fetch) or {}
    if body.get("success") is False:
        raise TravelDataError(f"Fare calendar failed: {body.get('error') or 'unknown error'}")
    days = []
    for day, v in sorted((body.get("data") or {}).items()):
        if not day.startswith(month) or not isinstance(v.get("price"), (int, float)):
            continue
        days.append({"date": day[:10], "price": float(v["price"]), "airline": v.get("airline"), "transfers": v.get("transfers")})
    cheapest = [d["date"] for d in sorted(days, key=lambda d: d["price"])[:3]]
    return {"origin": frm, "destination": to, "month": month, "days": days, "cheapest": cheapest, "source": SOURCE,
            "note": "Cached fares, not a live search: the trip's own search checks the day you pick."}
