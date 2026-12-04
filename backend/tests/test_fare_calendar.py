"""GET /fare-calendar: the cheapest cached fare for each day of a month."""
import pytest

from app import config, fare_calendar, travel_data


@pytest.fixture
def grouped(monkeypatch):
    calls = []

    def fake(provider, method, url, **kwargs):
        calls.append(kwargs["params"])
        return {"success": True, "data": {
            "2026-12-14": {"price": 9922, "airline": "6E", "transfers": 0},
            "2026-12-24": {"price": 11897, "airline": "6E", "transfers": 1},
            "2026-12-31": {"price": 9100, "airline": "QP", "transfers": 0},
            "2026-12-28": {"price": 9445, "airline": "QP", "transfers": 0},
        }}

    monkeypatch.setattr(config, "TRAVELPAYOUTS_TOKEN", "t")
    monkeypatch.setattr(fare_calendar, "_request", fake)
    monkeypatch.setattr(travel_data, "_cache", {}, raising=False)
    return calls


def test_month_of_fares_with_the_cheapest_days(client, auth_headers, grouped):
    body = client.get("/fare-calendar?origin=BLR&destination=DEL&month=2026-12", headers=auth_headers).json()
    assert [d["date"] for d in body["days"]] == ["2026-12-14", "2026-12-24", "2026-12-28", "2026-12-31"]
    assert body["cheapest"] == ["2026-12-31", "2026-12-28", "2026-12-14"]
    assert grouped[0]["departure_at"] == "2026-12" and grouped[0]["group_by"] == "departure_at"


def test_a_town_uses_its_nearest_airport(client, auth_headers, grouped):
    body = client.get("/fare-calendar?origin=mysuru&destination=DEL&month=2026-12", headers=auth_headers).json()
    assert body["origin"] == travel_data.flight_airport("mysuru")


def test_bad_input_and_no_token(client, auth_headers, monkeypatch):
    assert client.get("/fare-calendar?origin=BLR&destination=DEL&month=2026-13", headers=auth_headers).status_code == 422
    assert client.get("/fare-calendar?origin=nowhere-x&destination=DEL&month=2026-12", headers=auth_headers).status_code == 422
    monkeypatch.setattr(config, "TRAVELPAYOUTS_TOKEN", "")
    body = client.get("/fare-calendar?origin=BLR&destination=DEL&month=2026-12", headers=auth_headers).json()
    assert body["days"] == [] and "TRAVELPAYOUTS_TOKEN" in body["notice"]
    assert client.get("/fare-calendar?origin=BLR&destination=DEL&month=2026-12").status_code == 401
