"""Explore a trip's destination: tourist attractions and restaurants (app/places.py), famous
local dishes (app/dishes.py), and day trips and famous hotels around the city (app/wikidata.py).

Kept apart from the optimizer on purpose: places never change a trip's prices, budget checks
or Trade-off Ledger.
"""
import logging
import math
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlmodel import Session

from app import google_places, photos, roads, wikidata
from app.database import get_session
from app.dishes import DishesUnavailable, local_dishes
from app.ground import search_ground
from app.models import CityPlaces, Trip
from app.places import PlacesUnavailable, explore_city
from app.routers.trips import get_owned_trip, saved_itinerary
from app.access import LAST_LEG_KM
from app.access import plan as access_plan
from app.journeys import DEFAULT_VALUE_OF_TIME
from app.routing import haversine_m, path_to, road_matrix, visiting_order
from app.travel_data import CITIES, PLACES, TravelDataError, country_name, place_label

router = APIRouter(tags=["explore"])
logger = logging.getLogger(__name__)

# Bumped when dishes changed shape: version 2 keeps only dishes with a Wikipedia article on them.
DISHES_VERSION = 2


def dishes_for(session: Session, city: str) -> tuple[list[dict], str | None]:
    """The city's dishes and, when there are none, why. Saved with the city's places, so the
    AI and Wikipedia are asked once per city; a failure is not saved, so it is retried."""
    row = session.get(CityPlaces, city)
    if row is not None and "dishes" in (row.payload or {}) and row.payload.get("dishes_version") == DISHES_VERSION:
        return row.payload["dishes"], None
    if city not in CITIES:
        return [], f"Local dishes don't know the city for airport {city} yet"
    name, country = CITIES[city]
    try:
        found = local_dishes(name, country_name(country))
    except DishesUnavailable as e:
        return [], str(e)
    except Exception:
        logger.warning("Local dishes failed for %s", city, exc_info=True)
        return [], "Local dishes couldn't be loaded right now, please try again"
    if not found:
        return [], "No famous dishes with a Wikipedia article were found for this city"
    if row is not None:
        row.payload = {**row.payload, "dishes": found, "dishes_version": DISHES_VERSION}
        session.add(row)
        session.commit()
    return found, None


SAME_PLACE_M = 1500  # a day trip this close to a listed attraction is the same place


def around_city(city: str, centre: dict | None, attractions: list[dict]) -> dict:
    """Day trips (famous places 15 to 150 km away) and famous hotels around the city centre
    (the airport when the centre isn't known), without the attractions already listed."""
    airport = PLACES.get(city)
    point = centre or (airport and {"latitude": airport["latitude"], "longitude": airport["longitude"]})
    if not point:
        return {"day_trips": [], "famous_stays": [], "around_source": None, "around_from": None, "around_notice": None}
    lat, lon = point["latitude"], point["longitude"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        trips, stays = pool.map(lambda kind: wikidata.around(kind, lat, lon), ("day_trip", "stay"))
    names = {(a.get("name") or "").strip().lower() for a in attractions}

    def listed(p: dict) -> bool:
        if p["name"].strip().lower() in names:
            return True
        return p["latitude"] is not None and any(
            a.get("latitude") is not None and a.get("longitude") is not None
            and haversine_m(p["latitude"], p["longitude"], a["latitude"], a["longitude"]) < SAME_PLACE_M
            for a in attractions
        )

    return {
        "day_trips": [p for p in trips[0] if not listed(p)],
        "famous_stays": stays[0],
        "around_source": wikidata.SOURCE,
        "around_from": "the city centre" if centre else "the airport",
        "around_notice": trips[1] or stays[1],
    }


def destination_view(session: Session, city: str) -> dict:
    """A city's attractions (each in its "explore" or "history_culture" section), restaurants,
    food markets and dishes. Restaurants get Google's photo, rating and hours when Google Places
    is set up (never cached). When places can't be fetched, the lists are empty and `notice`
    says why; nothing is ever made up."""
    empty = {
        "city": city,
        "city_name": CITIES.get(city, (city, ""))[0],
        "attractions": [],
        "restaurants": [],
        "food_spots": [],
        "source": None,
        "fetched_at": None,
        "cached": False,
    }
    try:
        result = {**empty, **explore_city(session, city), "notice": None}
    except PlacesUnavailable as e:
        result = {**empty, "notice": str(e)}
    except TravelDataError as e:
        result = {**empty, "notice": f"Tourist places couldn't be loaded right now: {e}"}
    result["restaurants"], result["google_notice"] = google_places.enrich(result["restaurants"], result["city_name"])
    dishes, dishes_notice = dishes_for(session, city)
    around = around_city(city, result.get("centre"), result["attractions"])
    # Google Maps restaurants, and a real photo on every place card (saved with the city).
    view = photos.apply(session, city, place_label(city) if city in PLACES else result["city_name"], {**result, **around})
    return {**view, "dishes": dishes, "dishes_notice": dishes_notice}


@router.get("/trips/{trip_id}/explore")
def explore_trip(trip: Trip = Depends(get_owned_trip), session: Session = Depends(get_session)):
    """The trip destination's places, restaurants, food markets and dishes (destination_view)."""
    return destination_view(session, trip.destination)


MAX_PATH_POINTS = 150  # per leg, enough for a map line, small enough to send


def thin(points: list[list[float]]) -> list[list[float]]:
    if len(points) <= MAX_PATH_POINTS:
        return points
    step = math.ceil(len(points) / MAX_PATH_POINTS)
    return points[::step] + [points[-1]]


def along(graph: dict, path: list[int]) -> float:
    """Total weight of a path: the lightest edge between each pair of consecutive nodes."""
    return sum(min(w for n, w in graph.get(a, []) if n == b) for a, b in zip(path, path[1:]))


@router.get("/trips/{trip_id}/route")
def route_trip(
    stops: int = Query(default=6, ge=1, le=10),
    trip: Trip = Depends(get_owned_trip),
    session: Session = Depends(get_session),
):
    """Shortest road routes from the trip's hotel to its top attractions (Dijkstra on the real
    OpenStreetMap road network), and a visiting order: the nearest attraction by road next.

    Every leg gives its real road metres; no driving time is guessed. When a route can't be
    built, `notice` says why and nothing is made up."""
    result = {"city": trip.destination, "hotel": None, "stops": [], "legs": [], "total_road_m": None,
              "unreachable": [], "source": roads.SOURCE, "data_label": "Map data", "notice": None}
    itinerary = saved_itinerary(session, trip)
    hotel = itinerary.hotel if itinerary else None
    if not hotel:
        return {**result, "notice": "Optimize the trip first: the route starts at its hotel"}
    if hotel.get("latitude") is None or hotel.get("longitude") is None:
        return {**result, "notice": "This trip's hotel has no map location; optimize the trip again"}
    try:
        places = explore_city(session, trip.destination)
    except TravelDataError as e:
        return {**result, "notice": f"Attractions couldn't be loaded: {e}"}
    sights = [a for a in places["attractions"] if a.get("latitude") is not None][:stops]
    if not sights:
        return {**result, "notice": "No attractions with a map location were found for this city"}

    points = [(hotel["latitude"], hotel["longitude"])] + [(a["latitude"], a["longitude"]) for a in sights]
    names = [hotel["name"]] + [a["name"] for a in sights]
    try:
        graph = roads.road_graph(points)
    except TravelDataError as e:
        return {**result, "notice": str(e)}
    snapped = [graph.nearest(lat, lon) for lat, lon in points]
    nodes = [node for node, _ in snapped]
    matrix, prevs = road_matrix(graph.graph, nodes)
    order = visiting_order(matrix)

    legs, from_hotel = [], {}
    for a, b in zip(order, order[1:]):
        path = path_to(prevs[a], nodes[a], nodes[b])
        legs.append({
            "from": names[a],
            "to": names[b],
            "road_m": round(along(graph.graph, path)),
            "straight_m": round(haversine_m(*points[a], *points[b])),
            "path": thin([list(graph.coords[n]) for n in path]),
        })
    for i in order[1:]:
        from_hotel[i] = round(along(graph.graph, path_to(prevs[0], nodes[0], nodes[i])))
    hotel_out = {"name": hotel["name"], "latitude": hotel["latitude"], "longitude": hotel["longitude"],
                 "to_road_m": round(snapped[0][1])}
    stops_out = [
        {"order": position, "name": sights[i - 1]["name"], "category": sights[i - 1].get("category"),
         "latitude": points[i][0], "longitude": points[i][1], "to_road_m": round(snapped[i][1]),
         "road_m_from_hotel": from_hotel[i]}
        for position, i in enumerate(order[1:], start=1)
    ]
    return {
        **result,
        "hotel": hotel_out,
        "stops": stops_out,
        "legs": legs,
        "total_road_m": round(sum(leg["road_m"] for leg in legs)),
        "unreachable": [names[i] for i in range(1, len(names)) if i not in order],
    }


def flight_option(flight: dict | None) -> dict | None:
    if not flight or flight.get("mode") in ("train", "bus"):
        return None  # a trip by train or bus: its trains and buses are listed already
    departs = (flight.get("departure_time") or "")[11:16] or None
    arrives = (flight.get("arrival_time") or "")[11:16] or None
    return {
        "kind": "flight",
        "service": " ".join(x for x in (flight.get("airline"), flight.get("flight_number")) if x) or flight.get("id"),
        "departs": departs,
        "arrives": arrives,
        "duration_minutes": flight.get("duration_minutes"),
        "stops": flight.get("stops"),
        "fare": flight.get("price"),
        "currency": flight.get("currency") or "INR",
        "fare_label": "Flight fare used by the optimizer",
        "source": flight.get("source"),
        "data_label": "Live" if flight.get("price_status") == "live" else "Cached",
    }


def access(code: str) -> dict | None:
    """How a trip end is reached: its nearest airport, railway station and bus station, with distances."""
    p = PLACES.get(code)
    if p is None:
        return None
    return {"code": code, "name": p["city"], "state": p.get("state"), "serves": p["serves"],
            "airport": {"code": p["airport_code"], "name": p.get("airport"), "km": p["airport_km"]},
            "station": p.get("station"), "bus_station": p.get("bus_station")}


def recommended(rows: list[dict]) -> dict | None:
    """The row to take: the best balance of fare and time among the ones with a fare, counting each
    hour of travel as DEFAULT_VALUE_OF_TIME rupees (the journeys search's "best value"); the fastest
    when no row has a fare to compare."""
    priced = [r for r in rows if r["fare"] is not None and r["duration_minutes"] is not None]
    if priced:
        best = min(priced, key=lambda r: r["fare"] + DEFAULT_VALUE_OF_TIME * r["duration_minutes"] / 60)
        cheapest = min(priced, key=lambda r: r["fare"])
        why = ("cheapest and quick enough" if best is cheapest else
               f"worth the extra over the {cheapest['mode'].lower()} for the time it saves")
        return {"mode": best["mode"], "reason": f"Best value: {why}, counting each hour of travel as "
                                                f"Rs {DEFAULT_VALUE_OF_TIME:,}"}
    timed = [r for r in rows if r["duration_minutes"] is not None]
    if timed:
        best = min(timed, key=lambda r: r["duration_minutes"])
        return {"mode": best["mode"], "reason": "Fastest; no fares are published to compare"}
    return None


MAX_FLIGHTS_LISTED = 20


def flights_of_the_day(options: list[dict], day) -> list[dict]:
    """Every flight the optimizer's run found for `day`, cheapest first, as transport rows."""
    same_day = [f for f in options if (f.get("departure_time") or "").startswith(day.isoformat())]
    rows = []
    for f in sorted(same_day, key=lambda f: (f.get("price") is None, f.get("price") or 0))[:MAX_FLIGHTS_LISTED]:
        row = flight_option(f)
        if row:
            rows.append({**row, "id": f.get("id"), "fare_label": "Flight fare", "cabin_class": f.get("cabin_class")})
    return rows


@router.get("/trips/{trip_id}/transport")
def transport_trip(
    direction: str = Query("out", pattern="^(out|back)$", description="out: the trip's first day; back: the way home"),
    trip: Trip = Depends(get_owned_trip),
    session: Session = Depends(get_session),
):
    """Flight, train, bus and ferry for the trip's outbound day, side by side.

    Trains, buses and ferries come from Google Maps transit (via SerpApi), for any two cities:
    real services with times and durations. A fare is shown only when Google gives one, otherwise
    it is null and labelled "Not available". Kept apart from the optimizer: it never changes the
    itinerary or its total."""
    itinerary = saved_itinerary(session, trip)
    back = direction == "back"
    if back and trip.end_date <= trip.start_date:
        raise HTTPException(status_code=422, detail="This trip has no way back to show")
    frm, to = (trip.destination, trip.origin) if back else (trip.origin, trip.destination)
    day = trip.end_date if back else trip.start_date
    chosen = (itinerary.return_flight if back else itinerary.flight) if itinerary else None
    flight = flight_option(chosen)
    stored = (itinerary.search_results or {}) if itinerary else {}
    result = {"origin": frm, "destination": to, "date": day.isoformat(), "direction": direction,
              "flight": flight, "flights": flights_of_the_day(stored.get("return_options" if back else "flight_options") or [], day),
              "trains": [], "buses": [], "ferries": [], "comparison": [],
              "recommended": None, "notice": None,
              "access": {"origin": access(frm), "destination": access(to)}}
    try:
        options = search_ground(frm, to, day)
    except TravelDataError as e:
        options, result["notice"] = [], str(e)
    trains = [o for o in options if o["kind"] == "train"]
    buses = [o for o in options if o["kind"] == "bus"]
    ferries = [o for o in options if o["kind"] == "ferry"]
    fastest = lambda items: min((o for o in items if o["duration_minutes"] is not None),
                                key=lambda o: o["duration_minutes"], default=None)

    def cheapest(items):
        # Same rule as every other price summary: the cheapest published fare, else the fastest.
        priced = [o for o in items if o.get("fare") is not None and o.get("currency") in (None, "INR")]
        return min(priced, key=lambda o: (o["fare"], o.get("duration_minutes") or 10**6)) if priced else fastest(items)
    cheapest_flight = min((f for f in result["flights"] if f["fare"] is not None), key=lambda f: f["fare"], default=None)
    rows = [("Flight", cheapest_flight or flight), ("Train", cheapest(trains)), ("Bus", cheapest(buses)),
            ("Ferry", cheapest(ferries))]
    result["comparison"] = [
        {"mode": mode, "service": o["service"], "departs": o["departs"], "duration_minutes": o["duration_minutes"],
         "fare": o["fare"], "currency": o["currency"], "fare_label": o["fare_label"]}
        for mode, o in rows if o
    ]
    result["recommended"] = recommended(result["comparison"])
    result["budget_pick"] = None if back else budget_pick(trip, itinerary, result["comparison"])
    if not options and result["notice"] is None:
        result["notice"] = "Google Maps lists no trains, buses or ferries for this route and day"
    result["routes"] = access_plan(frm, to)["routes"]
    result["last_leg"] = last_leg(to, day)
    return {**result, "trains": trains, "buses": buses, "ferries": ferries}


MODE_WORDS = {"Flight": "flight", "Train": "train", "Bus": "bus", "Ferry": "ferry"}


def budget_pick(trip: Trip, itinerary, rows: list[dict]) -> dict | None:
    """Which way of travel suits the trip's budget, in plain words.

    What is left for travel is the budget minus the chosen hotel's stay (nights x its nightly
    price). Each way's cost is its known fare there and back (the optimizer's own outbound and
    return flight for the flight row), per traveller. Among the ways that fit, the best balance
    of fare and time is picked (as in `recommended`); when none fits, the cheapest is named with
    how far over it goes. Ways without a published fare are not compared."""
    budget = float(trip.budget)
    nights = (trip.end_date - trip.start_date).days
    stay = (itinerary.hotel or {}) if itinerary else {}
    hotel = float(stay["price_per_night"]) * nights if stay.get("price_per_night") is not None and nights > 0 else 0.0
    left = budget - hotel
    ways = 2 if trip.end_date > trip.start_date else 1
    priced = []
    for row in rows:
        if row["fare"] is None:
            continue
        cost = float(row["fare"]) * ways
        if row["mode"] == "Flight" and itinerary:
            back = (itinerary.return_flight or {}).get("price")
            cost = float(itinerary.flight.get("price") or row["fare"]) + (float(back) if back is not None and ways == 2 else 0.0)
        priced.append({**row, "cost": round(cost)})
    money = lambda n: f"₹{n:,.0f}"  # noqa: E731
    trip_words = "there and back" if ways == 2 else "one way"
    head = f"Your budget is {money(budget)}"
    head += f". The hotel takes {money(hotel)}, leaving {money(left)} for travel" if hotel else ""
    if not priced:
        return {"mode": None, "fits": False, "budget": round(budget), "hotel": round(hotel), "left_for_travel": round(left),
                "cost": None, "options": [],
                "message": f"{head}. None of these routes publishes a fare yet, so none can be checked against it."}
    fits = [p for p in priced if p["cost"] <= left]
    if fits:
        best = recommended(fits)  # None when no fitting row has a travel time: then the cheapest
        pick = next(p for p in fits if p["mode"] == best["mode"]) if best else min(fits, key=lambda p: p["cost"])
        over = [p for p in priced if p["cost"] > left]
        tail = "".join(f"; the {MODE_WORDS[p['mode']]} at {money(p['cost'])} would go over" for p in over)
        message = (f"{head}. The {MODE_WORDS[pick['mode']]} costs {money(pick['cost'])} {trip_words} per traveller "
                   f"and fits your budget{tail}.")
    else:
        pick = min(priced, key=lambda p: p["cost"])
        message = (f"{head}. No way of travel fits: the cheapest is the {MODE_WORDS[pick['mode']]} at "
                   f"{money(pick['cost'])} {trip_words} per traveller, {money(pick['cost'] - left)} over.")
    return {
        "mode": pick["mode"],
        "fits": bool(fits),
        "budget": round(budget),
        "hotel": round(hotel),
        "left_for_travel": round(left),
        "cost": pick["cost"],
        "message": message,
        "options": [{"mode": p["mode"], "cost": p["cost"], "fits": p["cost"] <= left} for p in priced],
    }


def last_leg(destination: str, day) -> dict | None:
    """For a town without an airport of its own: the real buses and trains from its nearest airport's
    city to the town on the trip's first day (Google Maps transit), so the flight route is door to door."""
    end = PLACES.get(destination)
    if not end or end["kind"] != "place" or end["airport_km"] <= LAST_LEG_KM:
        return None
    airport = end["airport_code"]
    out = {"from": airport, "from_name": CITIES.get(airport, (airport, ""))[0], "to": destination,
           "to_name": end["city"], "km": end["airport_km"], "options": [], "notice": None}
    try:
        found = search_ground(airport, destination, day)
    except TravelDataError as e:
        return {**out, "notice": str(e)}
    timed = sorted((o for o in found if o["kind"] in ("bus", "train") and o["duration_minutes"] is not None),
                   key=lambda o: o["duration_minutes"])
    out["options"] = timed[:3]
    if not timed:
        out["notice"] = f"Google Maps lists no bus or train from {out['from_name']} to {end['city']} that day: a cab covers the {end['airport_km']} km"
    return out
