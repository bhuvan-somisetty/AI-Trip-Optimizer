import { describe, expect, it } from "vitest";
import type { FlightResponse, TripResultResponse } from "./api";
import { fromTraveler, fromTrip, toCity, toItinerary, toTraveler, toTrip, tripCode, type TripInput } from "./mappers";
import { defaultFilters } from "./store";
import type { Trip } from "./types";

const flight = (id: string, origin: string, destination: string, price: number, day: string): FlightResponse => ({
  id,
  origin,
  destination,
  departure_time: `${day}T06:00:00+05:30`,
  arrival_time: `${day}T08:40:00+05:30`,
  airline: "IndiGo",
  flight_number: id.replace("FL-", ""),
  price,
  cabin_class: "economy",
  stops: 0,
});

const trip = { id: "t1", departDate: "2026-12-22", returnDate: "2026-12-25", budget: 30000 } as Trip;

function result(overrides: Partial<NonNullable<TripResultResponse["itinerary"]>> = {}): TripResultResponse {
  return {
    status: "OPTIMIZED",
    itinerary: {
      flight: flight("FL-6E101", "DEL", "BOM", 4500, "2026-12-22"),
      return_flight: flight("FL-6E202", "BOM", "DEL", 5200, "2026-12-25"),
      hotel: { id: "HT-abc", city: "BOM", name: "Sea View", price_per_night: 3000, rating: 4.1 },
      total_cost: 18700,
      savings: 6300,
      within_budget: true,
      flags: [],
      rationale: "Chose flight ...",
      picked: [],
      editable: true,
      ...overrides,
    },
    tradeoff_ledger: [
      { kind: "flight", alternative: "FL-6E101 IndiGo economy, 0 stop(s)", price: 4500, won: true, reason: "Cheapest option that meets every trip preference" },
      { kind: "return", alternative: "FL-6E202 IndiGo economy, 0 stop(s)", price: 5200, won: true, reason: "Cheapest option that meets every trip preference" },
      { kind: "return", alternative: "FL-6E303 IndiGo economy, 0 stop(s)", price: 4000, won: false, reason: "Different day: FL-6E303 departs 2026-12-26, 1 day(s) after the trip ends" },
      { kind: "return", alternative: "FL-AI404 Air India economy, 0 stop(s)", price: 6000, won: false, reason: "Timing: FL-AI404 leaves before FL-6E101 lands" },
      { kind: "stay", alternative: "HT-abc Sea View, rated 4.1", price: 9000, won: true, reason: "Cheapest option that meets every trip preference" },
    ],
    reason: null,
  };
}

describe("toItinerary", () => {
  it("maps the return flight and counts it in the flight cost", () => {
    const it = toItinerary(result(), trip)!;
    expect(it.outbound.flightNo).toBe("6E101");
    expect(it.return?.flightNo).toBe("6E202");
    expect(it.return?.origin).toBe("BOM");
    expect(it.flightCost).toBe(4500 + 5200);
    expect(it.stayCost).toBe(3000 * 3);
    expect(it.totalCost).toBe(18700);
  });

  it("reports savings against typical valid options", () => {
    const it = toItinerary(result(), trip)!;
    expect(it.savings).toBe(6300);
    expect(it.baselineCost).toBe(18700 + 6300);
    expect(it.savingsBasis).toBe("valid-options");
  });

  it("shows no savings figure for itineraries saved before savings existed", () => {
    const it = toItinerary(result({ savings: null, return_flight: undefined }), trip)!;
    expect(it.savings).toBe(0);
    expect(it.baselineCost).toBe(0);
    expect(it.return).toBeNull();
    expect(it.flightCost).toBe(4500);
  });

  it("sorts ledger rows into outbound, return and stay, and marks screened ones", () => {
    const rows = toItinerary(result(), trip)!.ledger;
    expect(rows.map((r) => r.kind)).toEqual(["outbound", "return", "return", "return", "stay"]);
    const late = rows.find((r) => r.optionId === "FL-6E303")!;
    const early = rows.find((r) => r.optionId === "FL-AI404")!;
    expect(late.feasible).toBe(false);
    expect(early.feasible).toBe(false);
    expect(early.reasonCode).toBe("CONSTRAINT");
    // Stays come back priced for the whole stay; the UI shows them per night.
    expect(rows.find((r) => r.kind === "stay")!.price).toBe(3000);
  });

  it("turns flags into issues with the right severity", () => {
    const it = toItinerary(
      result({
        flags: [
          "No return fare found from BOM to DEL on 2026-12-25, so the total has no return flight in it",
          "Total 40,000 is 10,000 over the 30,000 budget (flight FL-6E101 4,500)",
          "Live hotel prices are unavailable (no SERPAPI_API_KEY is set), so this total covers the flights only",
        ],
      }),
      trip
    )!;
    expect(it.issues.map((i) => [i.rule, i.severity])).toEqual([
      ["Return flight", "warning"],
      ["Budget", "error"],
      ["Hotel prices", "info"],
    ]);
  });

  it("keeps layovers, Google's fare level and the hotel's photos and location", () => {
    const it = toItinerary(
      result({
        flight: {
          ...flight("FL-AI501", "BOM", "GOI", 4200, "2026-12-22"),
          stops: 1,
          layovers: [{ airport: "MAA", airport_name: "Chennai International Airport", minutes: 60, overnight: false }],
          price_level: "high",
          typical_price_range: [3000, 4000],
        },
        hotel: {
          id: "HT-abc",
          city: "GOI",
          name: "Sea View",
          price_per_night: 3000,
          latitude: 15.5,
          longitude: 73.8,
          images: [{ thumbnail: "https://example.org/t.jpg", original: null }],
        },
      }),
      trip
    )!;
    expect(it.outbound.layovers).toEqual([{ airport: "MAA", airportName: "Chennai International Airport", minutes: 60, overnight: false }]);
    expect(it.outbound.priceLevel).toBe("high");
    expect(it.outbound.typicalPriceRange).toEqual([3000, 4000]);
    expect(it.return?.priceLevel).toBeUndefined();
    expect(it.stay).toMatchObject({ latitude: 15.5, longitude: 73.8, images: [{ thumbnail: "https://example.org/t.jpg", original: undefined }] });
  });

  it("shows the fare hints as warnings on the right flight", () => {
    const it = toItinerary(
      result({
        flags: [
          "Flight: FL-6E5 on 2026-12-21 costs 4,500, 1,500 less than FL-6E101 on the trip's date",
          "Return flight: Google Flights rates fares on this date as high for the route (typical 3,000 to 4,000)",
        ],
      }),
      trip
    )!;
    expect(it.issues.map((i) => [i.rule, i.lineItem, i.severity])).toEqual([
      ["Cheaper nearby date", "Outbound flight", "warning"],
      ["Fare level", "Return flight", "warning"],
    ]);
  });

  it("maps a train with no published fare on a trip by train", () => {
    const train: FlightResponse = {
      ...flight("TRAIN-2", "DEL", "BOM", 0, "2026-12-22"),
      mode: "train",
      airline: "Indian Railways",
      operator: "Indian Railways",
      service: "12951 Rajdhani Express",
      from_station: "New Delhi",
      to_station: "Mumbai Central",
      cabin_class: null,
      price: null,
      link_label: "Book on IRCTC",
    };
    const r = result({ flight: train, return_flight: null, total_cost: 9000 });
    r.tradeoff_ledger = [{ kind: "flight", alternative: "TRAIN-2 train 12951 Rajdhani Express", price: null, won: true, reason: "Fastest of the day" }];
    const it = toItinerary(r, trip)!;
    expect(it.outbound).toMatchObject({ mode: "train", flightNo: "12951 Rajdhani Express", price: 0, priceKnown: false, fromStation: "New Delhi" });
    expect(it.flightCost).toBe(0);
    expect(it.ledger[0]).toMatchObject({ priceKnown: false, price: 0, detail: "Fare not published" });
  });

  it("returns undefined when optimization failed", () => {
    expect(toItinerary({ status: "OPTIMIZATION_FAILED", itinerary: null, tradeoff_ledger: [], reason: "No flights" }, trip)).toBeUndefined();
  });
});

describe("trip form mapping", () => {
  const input: TripInput = {
    title: "Investor day",
    travelerIds: ["trv_1"],
    origin: "DEL",
    destination: "BOM",
    departDate: "2026-12-22",
    returnDate: "2026-12-25",
    purpose: "Investor relations",
    budget: 30000,
    rooms: 1,
    filters: { ...defaultFilters, cabin: "economy", maxStops: 0, minHotelRating: 4 },
    notes: "",
  };

  it("sends the optimizer's own preference keys", () => {
    const body = fromTrip(input, "2026-11-12T10:00:00Z");
    expect(body).toMatchObject({ traveler_id: "trv_1", origin: "DEL", destination: "BOM", dates: ["2026-12-22", "2026-12-25"], budget: 30000 });
    expect(body.preferences).toMatchObject({ cabin_class: "economy", max_stops: 0, min_hotel_rating: 4, title: "Investor day" });
  });

  it("sends flexible dates inside the filters, where the optimizer reads them", () => {
    const body = fromTrip({ ...input, filters: { ...input.filters, flexibleDays: 2 } }, "");
    expect((body.preferences.filters as { flexibleDays: number }).flexibleDays).toBe(2);
  });

  it("sends Compare all as all three modes when none was picked, so the optimizer compares them", () => {
    const body = fromTrip(input, "");
    expect((body.preferences.filters as { modes: string[] }).modes).toEqual(["flight", "train", "bus"]);
    const byTrain = fromTrip({ ...input, filters: { ...input.filters, modes: ["train"] } }, "");
    expect((byTrain.preferences.filters as { modes: string[] }).modes).toEqual(["train"]);
  });

  it("refuses a trip with no traveler or no return date", () => {
    expect(() => fromTrip({ ...input, travelerIds: [] }, "")).toThrow("Select a traveler");
    expect(() => fromTrip({ ...input, returnDate: null }, "")).toThrow("A return date is required");
  });

  it("reads a saved trip back, preferring the optimizer's keys", () => {
    const body = fromTrip(input, "2026-11-12T10:00:00Z");
    const saved = toTrip(
      { ...body, id: "0b1c2d3e-0000-4000-8000-000000000000", status: "DRAFT", failure_reason: null, created_by: "u1", preferences: { ...body.preferences, max_stops: 1 } },
      { defaultFilters, createdBy: "Bhuvan" }
    );
    expect(saved.code).toBe(tripCode("0b1c2d3e-0000-4000-8000-000000000000"));
    expect(saved.filters.maxStops).toBe(1);
    expect(saved.title).toBe("Investor day");
  });
});

describe("toCity", () => {
  const airport = { code: "LHR", city: "London", country: "GB", country_name: "United Kingdom", airport: "London Heathrow Airport",
    latitude: 51.4707, longitude: -0.4599, size: 3, timezone: "Europe/London" };

  it("reads an airport from GET /airports as a city, international outside India", () => {
    expect(toCity(airport)).toEqual({ code: "LHR", name: "London", country: "United Kingdom", lat: 51.4707, lon: -0.4599, international: true, hotelIndex: 1 });
    expect(toCity({ ...airport, code: "VNS", country: "IN", country_name: "India" }).international).toBe(false);
  });
});

describe("traveler mapping", () => {
  it("keeps a traveller's saved trip preferences both ways", () => {
    const saved = { budget_max: 15000, trip_days: 4, modes: ["train"], home_city: "BLR", food: "veg" };
    const t = toTraveler({ id: "t1", name: "Asha", created_by: "u1", preferences: { seat: "Aisle", saved } });
    expect(t.preferences.saved).toMatchObject(saved);
    expect(fromTraveler(t, t.createdAt).preferences.saved).toMatchObject(saved);
    expect(toTraveler({ id: "t2", name: "Ravi", created_by: "u1", preferences: {} }).preferences.saved).toBeUndefined();
  });
});
