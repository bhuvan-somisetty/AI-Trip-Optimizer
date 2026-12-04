"""Saved preferences, saved recommendations, festival calendar and travel alerts."""
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlmodel import select

from app import config, festivals, mailer, notify
from app.database import get_session
from app.main import app
from app.models import Notification, User


@pytest.fixture
def db(client):
    sessions = app.dependency_overrides[get_session]()
    yield next(sessions)
    sessions.close()


# ---- /preferences -------------------------------------------------------------------------------

def test_preferences_start_empty_with_alert_defaults(client, auth_headers):
    body = client.get("/preferences", headers=auth_headers).json()
    assert body["updated_at"] is None
    assert body["trip"]["interests"] == [] and body["trip"]["auto_apply"] is True
    assert body["notify"] == {"in_app": True, "email": False, "festivals": True, "trip_reminders": True, "packages": True, "lead_days": 30}


def test_preferences_save_and_are_private(client, auth_headers, other_headers):
    trip = {
        "home_city": "blr", "budget_min": 10000, "budget_max": 15000, "trip_days": 4, "modes": ["train"],
        "priority": "cheapest", "hotel_style": "budget", "interests": ["heritage", "hills"], "food": "veg",
    }
    saved = client.put("/preferences", json={"trip": trip, "notify": {"email": True, "lead_days": 45}}, headers=auth_headers)
    assert saved.status_code == 200, saved.text
    body = client.get("/preferences", headers=auth_headers).json()
    assert body["trip"]["home_city"] == "BLR" and body["trip"]["food"] == "veg" and body["trip"]["modes"] == ["train"]
    assert body["notify"]["email"] is True and body["notify"]["lead_days"] == 45 and body["updated_at"]
    assert client.get("/preferences", headers=other_headers).json()["trip"]["food"] is None


def test_preferences_reject_bad_values(client, auth_headers):
    for trip in ({"budget_min": 20000, "budget_max": 10000}, {"interests": ["casinos"]}, {"home_city": "nowhere-land"}, {"modes": ["boat"]}):
        assert client.put("/preferences", json={"trip": trip}, headers=auth_headers).status_code == 422, trip
    assert client.put("/preferences", json={"notify": {"lead_days": 3}}, headers=auth_headers).status_code == 422


# ---- /saved -------------------------------------------------------------------------------------

def test_save_list_and_remove(client, auth_headers, other_headers):
    item = {"kind": "destination", "ref": "GOI", "title": "Goa", "subtitle": "India", "link": "/destinations/GOI"}
    first = client.post("/saved", json=item, headers=auth_headers).json()
    again = client.post("/saved", json={**item, "subtitle": "Beaches"}, headers=auth_headers).json()
    assert first["id"] == again["id"] and again["subtitle"] == "Beaches"  # no duplicates
    client.post("/saved", json={"kind": "hotel", "ref": "h1", "title": "Sea View", "data": {"price": 3000}}, headers=auth_headers)

    assert len(client.get("/saved", headers=auth_headers).json()) == 2
    assert [s["kind"] for s in client.get("/saved?kind=hotel", headers=auth_headers).json()] == ["hotel"]
    assert client.get("/saved", headers=other_headers).json() == []
    assert client.delete(f"/saved/{first['id']}", headers=other_headers).status_code == 404
    assert client.delete(f"/saved/{first['id']}", headers=auth_headers).status_code == 204
    assert len(client.get("/saved", headers=auth_headers).json()) == 1


def test_saved_links_stay_inside_the_app(client, auth_headers):
    bad = {"kind": "destination", "ref": "x", "title": "x", "link": "https://evil.example"}
    assert client.post("/saved", json=bad, headers=auth_headers).status_code == 422


# ---- festival calendar --------------------------------------------------------------------------

def test_calendar_has_christmas_and_sankranti_in_order():
    upcoming = festivals.calendar(date(2026, 12, 4), days=60)
    assert [f["name"] for f in upcoming] == ["Christmas and New Year", "Makar Sankranti and Pongal"]
    assert upcoming[0]["start"] == date(2026, 12, 20) and upcoming[0]["days_left"] == 16
    assert upcoming[1]["days_left"] == 37


def test_calendar_keeps_a_rush_that_is_on_now():
    on = festivals.calendar(date(2027, 1, 2), days=5)
    assert on[0]["name"] == "Christmas and New Year" and on[0]["days_left"] < 0


def test_rush_during_a_trip():
    assert festivals.rush_during(date(2027, 10, 28), date(2027, 10, 30))["name"] == "Diwali and Chhath Puja"
    assert festivals.rush_during(date(2027, 2, 10), date(2027, 2, 12)) is None


# ---- alerts -------------------------------------------------------------------------------------

def owner(db) -> User:
    return db.exec(select(User).where(User.email == "owner@example.com")).one()


def test_festival_alerts_once_per_step(client, auth_headers, db):
    user = owner(db)
    assert notify.generate(db, user, today=date(2026, 12, 4)) == 1  # Christmas (16 days); Sankranti is 37 > 30
    assert notify.generate(db, user, today=date(2026, 12, 4)) == 0
    assert notify.generate(db, user, today=date(2026, 12, 5)) == 0  # still the same "30 days" step
    assert notify.generate(db, user, today=date(2026, 12, 6)) == 1  # 14 days left: the next step
    titles = [n.title for n in db.exec(select(Notification)).all()]
    assert titles[0].startswith("Christmas and New Year in 16 days")


def test_lead_days_and_switches(client, auth_headers, db):
    client.put("/preferences", json={"notify": {"lead_days": 60}}, headers=auth_headers)
    assert notify.generate(db, owner(db), today=date(2026, 12, 4)) == 2  # Sankranti now within reach
    client.put("/preferences", json={"notify": {"festivals": False, "lead_days": 90}}, headers=auth_headers)
    assert notify.generate(db, owner(db), today=date(2026, 12, 4)) == 0


def test_trip_reminders(client, auth_headers, trip_payload, db):
    today = date.today()
    soon = {**trip_payload, "dates": [str(today + timedelta(days=10)), str(today + timedelta(days=12))]}
    trip = client.post("/trip", json=soon, headers=auth_headers).json()
    client.put("/preferences", json={"notify": {"festivals": False}}, headers=auth_headers)
    assert notify.generate(db, owner(db), today=today) == 1
    alert = db.exec(select(Notification)).one()
    assert alert.kind == "trip" and "starts in 10 days" in alert.title and alert.link == f"/trips/{trip['id']}"


def test_notifications_endpoint_reads_and_marks(client, auth_headers):
    body = client.get("/notifications", headers=auth_headers).json()
    assert body["unread"] == len(body["items"])
    if body["items"]:  # depends on how close today is to a rush; the unit tests above pin dates
        one = body["items"][0]["id"]
        assert client.post(f"/notifications/{one}/read", headers=auth_headers).json()["read"] is True
    client.post("/notifications/read-all", headers=auth_headers)
    assert client.get("/notifications", headers=auth_headers).json()["unread"] == 0


def test_in_app_off_hides_the_bell(client, auth_headers):
    client.put("/preferences", json={"notify": {"in_app": False}}, headers=auth_headers)
    assert client.get("/notifications", headers=auth_headers).json() == {"unread": 0, "items": []}


def test_notifications_are_private(client, auth_headers, other_headers, db):
    notify.generate(db, owner(db), today=date(2026, 12, 4))
    mine = db.exec(select(Notification)).first()
    assert client.post(f"/notifications/{mine.id}/read", headers=other_headers).status_code == 404


def test_festivals_endpoint(client, auth_headers):
    assert isinstance(client.get("/festivals?days=400", headers=auth_headers).json(), list)


# ---- daily cron and email -----------------------------------------------------------------------

def test_cron_is_closed_without_the_secret(client, monkeypatch):
    monkeypatch.setattr(config, "CRON_SECRET", "")
    assert client.get("/cron/notifications").status_code == 403
    monkeypatch.setattr(config, "CRON_SECRET", "s3cret")
    assert client.get("/cron/notifications", headers={"Authorization": "Bearer wrong"}).status_code == 403


def test_cron_emails_only_users_who_asked(client, auth_headers, other_headers, monkeypatch, db):
    monkeypatch.setattr(config, "CRON_SECRET", "s3cret")
    monkeypatch.setattr(config, "RESEND_API_KEY", "key")
    monkeypatch.setattr(config, "MAIL_FROM", "alerts@example.com")
    sent = []
    monkeypatch.setattr(mailer, "send", lambda to, subject, text: sent.append((to, subject, text)) or True)
    monkeypatch.setattr(notify, "festival_alerts", lambda today, lead: [{
        "key": "festival:test", "kind": "festival", "title": "Diwali in 20 days: book your tickets early",
        "body": "Fares climb.", "link": "/search",
    }])
    client.put("/preferences", json={"notify": {"email": True}}, headers=auth_headers)

    result = client.get("/cron/notifications", headers={"Authorization": "Bearer s3cret"}).json()
    assert result == {"users": 2, "new_alerts": 2, "emails_sent": 1}
    assert sent[0][0] == "owner@example.com" and sent[0][1].startswith("Diwali in 20 days")
    # Emailed once only.
    assert client.get("/cron/notifications", headers={"Authorization": "Bearer s3cret"}).json()["emails_sent"] == 0


def test_mailer_is_off_without_keys(monkeypatch):
    monkeypatch.setattr(config, "RESEND_API_KEY", "")
    assert mailer.send("a@example.com", "s", "t") is False


def test_new_matching_package_alert(client, auth_headers, db):
    from app.models import TravelPackage, PackageStatus
    db.add(TravelPackage(
        title="Dandeli rafting", destination="Dandeli", region="Karnataka", category="adventure", travel_types=[],
        price=4000, duration_days=2, nights=1, summary="Rafting on the Kali river.", highlights=[], itinerary=[],
        inclusions={}, exclusions=[], agency_name="River Co", status=PackageStatus.APPROVED,
        updated_at=datetime.now(timezone.utc),
    ))
    db.commit()
    client.put("/preferences", json={"trip": {"interests": ["adventure"]}, "notify": {"festivals": False}}, headers=auth_headers)
    assert notify.generate(db, owner(db)) == 1
    assert db.exec(select(Notification)).one().title == "New package for you: Dandeli rafting"
