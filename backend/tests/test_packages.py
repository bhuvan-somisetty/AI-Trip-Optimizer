"""Travel packages: admins manage them, members browse, compare, get recommendations and enquire."""
import json
from pathlib import Path

import pytest
from sqlmodel import select

from app import dishes
from app.database import get_session
from app.main import app
from app.models import User, UserRole
from app.routers import packages as packages_router

STARTER = json.loads((Path(__file__).parents[1] / "app" / "data" / "packages.json").read_text(encoding="utf-8"))
GOA = next(p for p in STARTER if p["title"] == "Goa beach holiday")
TREK = next(p for p in STARTER if p["title"] == "Netravati Peak weekend trek")
CHAR_DHAM = next(p for p in STARTER if p["title"] == "Char Dham Yatra by road")


@pytest.fixture(autouse=True)
def no_wikipedia(monkeypatch):
    monkeypatch.setattr(dishes, "_summary", lambda title: None)
    monkeypatch.setattr(packages_router, "_photo_tried", set())


@pytest.fixture
def admin_headers(client, auth_headers):
    session = next(app.dependency_overrides[get_session]())
    user = session.exec(select(User).where(User.email == "owner@example.com")).one()
    user.role = UserRole.admin
    session.add(user)
    session.commit()
    session.close()
    return auth_headers


def add(client, headers, body, approve=True):
    response = client.post("/packages", json=body, headers=headers)
    assert response.status_code == 201, response.text
    package = response.json()
    if approve:
        package = client.patch(f"/packages/{package['id']}/status", json={"status": "APPROVED"}, headers=headers).json()
    return package


def test_starter_packages_are_valid_and_cover_the_asked_for_trips():
    titles = " ".join(p["title"] for p in STARTER)
    for wanted in ("Char Dham", "Goa", "Kerala", "Netravati", "Kudremukh", "Manali", "Kashmir", "Ooty"):
        assert wanted in titles


def test_members_cannot_manage_packages(client, other_headers):
    assert client.post("/packages", json=GOA, headers=other_headers).status_code == 403


def test_new_package_is_a_draft_until_approved(client, admin_headers, other_headers):
    package = add(client, admin_headers, GOA, approve=False)
    assert package["status"] == "DRAFT" and package["price"] == 11500
    assert client.get("/packages", headers=other_headers).json() == []
    assert client.get(f"/packages/{package['id']}", headers=other_headers).status_code == 404
    assert [p["id"] for p in client.get("/packages?all=true", headers=admin_headers).json()] == [package["id"]]

    client.patch(f"/packages/{package['id']}/status", json={"status": "APPROVED"}, headers=admin_headers)
    seen = client.get(f"/packages/{package['id']}", headers=other_headers).json()
    assert seen["title"] == "Goa beach holiday" and seen["itinerary"][0]["day"] == 1
    assert seen["inclusions"]["stay"] and seen["exclusions"]


def test_filters_search_and_sort(client, admin_headers, other_headers):
    for body in (GOA, TREK, CHAR_DHAM):
        add(client, admin_headers, body)
    listed = lambda q: [p["title"] for p in client.get(f"/packages?{q}", headers=other_headers).json()]  # noqa: E731
    assert listed("") == ["Netravati Peak weekend trek", "Goa beach holiday", "Char Dham Yatra by road"]
    assert listed("sort=price_desc")[0] == "Char Dham Yatra by road"
    assert listed("category=trek") == ["Netravati Peak weekend trek"]
    assert listed("max_price=12000&min_days=3") == ["Goa beach holiday"]
    assert listed("q=kedarnath") == ["Char Dham Yatra by road"]
    assert listed("travel_type=solo") == ["Netravati Peak weekend trek"]


def test_compare_by_ids(client, admin_headers, other_headers):
    a, b = add(client, admin_headers, GOA), add(client, admin_headers, TREK)
    add(client, admin_headers, CHAR_DHAM)
    got = client.get(f"/packages?ids={a['id']},{b['id']}", headers=other_headers).json()
    assert {p["id"] for p in got} == {a["id"], b["id"]}
    assert client.get("/packages?ids=nope", headers=other_headers).status_code == 422


def test_update_and_validation(client, admin_headers):
    package = add(client, admin_headers, GOA)
    changed = client.put(f"/packages/{package['id']}", json={**GOA, "starting_points": [], "price": 12999, "agency_name": "Coastal Tours"}, headers=admin_headers)
    assert changed.status_code == 200 and changed.json()["price"] == 12999 and changed.json()["agency_name"] == "Coastal Tours"
    for bad in ({"nights": 9}, {"category": "space"}, {"image_url": "http://x.example/a.jpg"}, {"price": 0}):
        assert client.post("/packages", json={**GOA, **bad}, headers=admin_headers).status_code == 422, bad


def test_enquiry_flow_and_delete_rules(client, admin_headers, other_headers):
    package = add(client, admin_headers, TREK)
    enquiry = {"name": "Ravi", "phone": "+91 98765 43210", "email": "ravi@example.com", "travellers": 3, "travel_date": "2027-01-16"}
    made = client.post(f"/packages/{package['id']}/enquiries", json=enquiry, headers=other_headers)
    assert made.status_code == 201 and made.json()["package_title"] == "Netravati Peak weekend trek"
    assert client.post(f"/packages/{package['id']}/enquiries", json={**enquiry, "phone": "call me"}, headers=other_headers).status_code == 422

    assert len(client.get("/package-enquiries", headers=other_headers).json()) == 1
    assert client.get("/package-enquiries?mine=true", headers=admin_headers).json() == []  # the admin booked nothing
    admin_view = client.get("/package-enquiries", headers=admin_headers).json()
    assert admin_view[0]["name"] == "Ravi" and admin_view[0]["status"] == "NEW"
    done = client.patch(f"/package-enquiries/{admin_view[0]['id']}", json={"status": "CONTACTED"}, headers=admin_headers)
    assert done.json()["status"] == "CONTACTED"
    assert client.patch(f"/package-enquiries/{admin_view[0]['id']}", json={"status": "CONTACTED"}, headers=other_headers).status_code == 403

    # A package with enquiries is archived, not deleted.
    assert client.delete(f"/packages/{package['id']}", headers=admin_headers).status_code == 409
    client.patch(f"/packages/{package['id']}/status", json={"status": "ARCHIVED"}, headers=admin_headers)
    assert client.post(f"/packages/{package['id']}/enquiries", json=enquiry, headers=other_headers).status_code == 404
    other = add(client, admin_headers, GOA)
    assert client.delete(f"/packages/{other['id']}", headers=admin_headers).status_code == 204


def test_recommendations_follow_saved_preferences(client, admin_headers, other_headers):
    for body in (GOA, TREK, CHAR_DHAM):
        add(client, admin_headers, body)
    plain = client.get("/packages/recommended", headers=other_headers).json()
    assert plain["personalised"] is False and plain["items"][0]["package"]["title"] == "Netravati Peak weekend trek"

    client.put("/preferences", json={"trip": {"interests": ["pilgrimage"], "budget_max": 25000, "trip_days": 10}}, headers=other_headers)
    picked = client.get("/packages/recommended", headers=other_headers).json()
    assert picked["personalised"] is True
    top = picked["items"][0]
    assert top["package"]["title"] == "Char Dham Yatra by road"
    assert "You like pilgrimages" in top["reasons"] and any("budget" in r for r in top["reasons"])


def test_missing_photo_is_filled_from_wikipedia_once(client, admin_headers, other_headers, monkeypatch):
    calls = []

    def summary(title):
        calls.append(title)
        return {"type": "standard", "originalimage": {"source": "https://upload.wikimedia.org/goa.jpg"}}

    monkeypatch.setattr(dishes, "_summary", summary)
    package = add(client, admin_headers, GOA)
    assert client.get(f"/packages/{package['id']}", headers=other_headers).json()["image_url"] == "https://upload.wikimedia.org/goa.jpg"
    client.get("/packages", headers=other_headers)
    assert calls == ["Palolem Beach"]


LADAKH = next(p for p in STARTER if p["title"] == "Leh Ladakh road trip")
REAL = [p for p in STARTER if p.get("source_url")]


def test_every_starter_package_says_where_it_starts_and_ends():
    for p in STARTER:
        assert p["starting_points"], p["title"]
        assert all(s["pickup"] and s["drop"] for s in p["starting_points"]), p["title"]
        assert p["price"] == min(s["price"] for s in p["starting_points"]), p["title"]


def test_real_listings_name_the_operator_a_phone_and_a_source():
    assert {"Bali holiday (by air, ex Bengaluru)", "Holy Kaashi with Ayodhya Darshan (by air, ex Kochi)"} <= {p["title"] for p in REAL}
    for p in REAL:
        assert p["agency_phone"] and p["source_url"].startswith("https://") and p["source_checked"], p["title"]


def test_price_is_the_cheapest_starting_point(client, admin_headers):
    package = add(client, admin_headers, {**LADAKH, "price": 1})
    assert package["price"] == 21000
    assert [s["label"] for s in package["starting_points"]] == ["Join at Leh", "All inclusive from Delhi", "All inclusive from Bengaluru"]
    dup = {**LADAKH, "starting_points": LADAKH["starting_points"][:1] * 2}
    assert client.post("/packages", json=dup, headers=admin_headers).status_code == 422


def test_filter_by_start_city_and_group_deals(client, admin_headers, other_headers):
    add(client, admin_headers, LADAKH)
    add(client, admin_headers, {**CHAR_DHAM, "group_discounts": []})
    listed = lambda q: [p["title"] for p in client.get(f"/packages?{q}", headers=other_headers).json()]  # noqa: E731
    assert listed("from_city=bengaluru") == ["Leh Ladakh road trip", "Char Dham Yatra by road"]
    assert listed("from_city=leh") == ["Leh Ladakh road trip"]
    assert listed("group_deals=true") == ["Leh Ladakh road trip"]


def test_enquiry_keeps_the_chosen_starting_point(client, admin_headers, other_headers):
    package = add(client, admin_headers, LADAKH)
    body = {"name": "Ravi", "phone": "9876543210", "email": "ravi@example.com", "travellers": 6, "starting_point": "All inclusive from Bengaluru"}
    assert client.post(f"/packages/{package['id']}/enquiries", json=body, headers=other_headers).json()["starting_point"] == "All inclusive from Bengaluru"


def test_photo_falls_back_to_the_destination_then_region(client, admin_headers, other_headers, monkeypatch):
    pages = {"Kudremukh National Park": {"type": "standard", "thumbnail": {"source": "https://upload.wikimedia.org/kudremukh.jpg"}}}
    monkeypatch.setattr(dishes, "_summary", lambda title: pages.get(title))
    package = add(client, admin_headers, TREK)  # "Netravati Peak" has no photo here
    assert client.get(f"/packages/{package['id']}", headers=other_headers).json()["image_url"] == "https://upload.wikimedia.org/kudremukh.jpg"


RISHIKESH = next(p for p in STARTER if p["title"] == "Rishikesh rafting and camping")


def test_booking_quote_drops_removed_and_adds_extras(client, admin_headers, other_headers):
    package = add(client, admin_headers, RISHIKESH)
    base = {"name": "Ravi", "phone": "9876543210", "email": "ravi@example.com", "travellers": 4, "starting_point": "From Delhi"}
    # 4 people: 5,499 - 1,000 rafting + 3,700 bungee = 8,199 each, 8% group discount.
    body = {**base, "removed": ["River rafting, 16 km (Shivpuri to Rishikesh)"], "added": ["Bungee jumping (83 m, Mohan Chatti)"]}
    made = client.post(f"/packages/{package['id']}/enquiries", json=body, headers=other_headers)
    assert made.status_code == 201, made.text
    assert made.json()["estimated_total"] == round(8199 * 4 * 0.92)
    assert made.json()["removed"] == ["River rafting, 16 km (Shivpuri to Rishikesh)"]

    for bad in ({"removed": ["Swiss tent camp, all meals"]}, {"added": ["Bonfire night"]}, {"added": ["Skydiving"]}, {"starting_point": "From Mars"}):
        assert client.post(f"/packages/{package['id']}/enquiries", json={**base, **bad}, headers=other_headers).status_code == 422, bad


def test_admin_can_add_a_real_operator_listing(client, admin_headers, other_headers):
    package = add(client, admin_headers, REAL[0])
    seen = client.get(f"/packages/{package['id']}", headers=other_headers).json()
    assert seen["source_checked"] == "2026-12-04" and seen["agency_phone"] and seen["source_url"]


def test_customer_is_told_when_their_booking_moves_on(client, admin_headers, other_headers):
    package = add(client, admin_headers, TREK)
    body = {"name": "Ravi", "phone": "9876543210", "email": "ravi@example.com", "travellers": 2}
    enquiry = client.post(f"/packages/{package['id']}/enquiries", json=body, headers=other_headers).json()
    client.put("/preferences", json={"notify": {"festivals": False, "trip_reminders": False}}, headers=other_headers)
    for status in ("CONTACTED", "CONFIRMED", "CONFIRMED"):
        assert client.patch(f"/package-enquiries/{enquiry['id']}", json={"status": status}, headers=admin_headers).status_code == 200
    titles = [a["title"] for a in client.get("/notifications", headers=other_headers).json()["items"]]
    assert titles == ["Booking confirmed: Netravati Peak weekend trek",
                      "Booking update: the operator is contacting you about Netravati Peak weekend trek"]
