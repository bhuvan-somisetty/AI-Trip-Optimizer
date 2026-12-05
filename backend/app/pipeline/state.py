"""The shared state that flows through the LangGraph optimization pipeline.

Described in docs/08_GenAI_Architecture.md: search_node -> check_node -> compose_node.
Each node reads what earlier nodes wrote and adds its own part, so the state starts
with only `request` filled in and gains a key at every step.
"""
from datetime import date
from typing import TypedDict


class TripRequest(TypedDict):
    origin: str  # IATA airport code, e.g. "BLR"
    destination: str  # airport/city code, e.g. "DEL"
    start_date: date
    end_date: date
    budget: float
    preferences: dict


class Rejection(TypedDict):
    kind: str  # the line item: "flight", "return" or "stay"
    option_id: str  # e.g. "FL-1003" or "HT-2003"
    rule: str  # the preference it broke, e.g. "max_stops"
    detail: str  # human-readable, names the offending value


class CheckResult(TypedDict):
    flight: dict | None  # cheapest flight that passes every rule, None if none does
    return_flight: dict | None  # same for the flight back on the end date
    hotel: dict | None  # cheapest hotel that passes every rule, None if none does
    nights: int
    total_cost: float  # computed in code, never by the LLM
    within_budget: bool
    flags: list[str]  # human-readable constraint problems, empty if none
    rejected: list[Rejection]  # every option a rule ruled out, for the Trade-off Ledger
    typical: dict  # per line item, the median price of the options that passed every rule
    savings: float  # typical minus what was chosen, summed (PRD US-010)


class LedgerEntry(TypedDict):
    kind: str  # "flight", "return" or "stay"
    alternative: str
    price: float | None  # None for a train or bus whose fare isn't published
    won: bool
    reason: str


class Itinerary(TypedDict):
    flight: dict
    return_flight: dict | None  # None when no return fare was found on the end date
    hotel: dict | None  # None for a same-day trip, or when live hotel prices are unavailable
    total_cost: float
    savings: float
    rationale: str
    tradeoff_ledger: list[LedgerEntry]


class PipelineState(TypedDict, total=False):
    request: TripRequest  # set by the caller before the graph runs
    flight_options: list[dict]  # written by search_node
    return_options: list[dict]  # written by search_node: flights back on the end date
    return_unavailable: str  # written by search_node when the return search couldn't run
    hotel_options: list[dict]  # written by search_node
    search_error: str  # written by search_node when a live search couldn't run
    hotels_unavailable: str  # written by search_node when no live hotel provider is configured
    one_way: bool  # a one-way trip: no way back searched or booked
    no_hotel: bool  # the traveller needs no hotel (staying with family or friends): none searched or booked
    # A trip by train or bus (the trip form's Trains or Buses), written by search_node:
    ground_mode: list[str]  # "train" and/or "bus"
    ground_options: list[dict]  # trains or buses on the start date (app/ground.py search_ground)
    ground_return_options: list[dict]  # and back on the end date
    # Compare all (flights, trains and buses): the train and bus search, written by search_node and
    # weighed against the flights in check_node, which books whichever suits the budget and priority.
    alt_ground: dict
    check: CheckResult  # written by check_node
    itinerary: Itinerary  # written by compose_node
    failure_reason: str  # written by compose_node instead of `itinerary` when none can be built
    picked: list[str]  # "flight"/"return"/"stay" line items a reviewer chose by hand (edit_itinerary only)
