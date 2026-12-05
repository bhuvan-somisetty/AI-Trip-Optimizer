"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Check,
  Plane,
  Hotel,
  Wallet,
  Users,
  ClipboardCheck,
  MapPin,
  Search,
  UserPlus,
  Sparkles,
  Save,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  CalendarHeart,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChipToggle, NativeSelect, Range, Segmented, Switch, Textarea } from "@/components/ui/fields";
import { PageHeader } from "@/components/app/common";
import { TravelerDialog } from "@/components/travelers/traveler-form";
import { actions, cityName, cityOf, defaultFilters, placeTag, useStore } from "@/lib/store";
import { AirportPicker } from "@/components/trips/airport-picker";
import { ModePicker, choiceOf, isTravelChoice, modesOf, type TravelChoice } from "@/components/trips/mode-picker";
import { airlines, amenityLabel, amenityOptions, cabinLabel, cities } from "@/lib/catalog";
import { OptimizationError, nightsBetween, optimize, optionsFor, priorityLabel, windowLabel } from "@/lib/optimizer";
import { addDays, formatDateRange, formatInr, initials, toIsoDate } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { CabinClass, Priority, TimeWindow, TransportMode, Trip, TripFilters } from "@/lib/types";
import { metresBetween } from "@/lib/geo";
import { ReachPlan } from "@/components/trips/reach-plan";
import { BudgetAdvice } from "@/components/trips/budget-advice";
import { festivalDuring } from "@/lib/festivals";
import { FareCalendar } from "@/components/trips/fare-calendar";
import { EMPTY_PREFS } from "@/components/settings/trip-prefs-fields";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import * as api from "@/lib/api";
import { cn } from "@/lib/utils";

const steps = [
  { id: "travelers", label: "Travelers", icon: Users },
  { id: "trip", label: "Trip details", icon: MapPin },
  { id: "flights", label: "Transport", icon: Plane },
  { id: "stay", label: "Stay filters", icon: Hotel },
  { id: "budget", label: "Budget & priority", icon: Wallet },
  { id: "review", label: "Review", icon: ClipboardCheck },
] as const;

const FOOD: Record<string, string> = { veg: "Vegetarian food", non_veg: "Non-vegetarian food", vegan: "Vegan food", jain: "Jain food" };
const WITH: Record<string, string> = { solo: "Travelling solo", couple: "Travelling as a couple", family: "Travelling with family", friends: "Travelling with friends", group: "Travelling in a group" };

/** One line for the trip notes from the saved preferences the optimizer has no filter for. */
function preferenceNotes(p: api.TripPreferences) {
  const parts = [p.food && FOOD[p.food], p.travel_with && WITH[p.travel_with], p.interests.length ? `Likes ${p.interests.join(", ")}` : null].filter(Boolean);
  return parts.length ? `Preferences: ${parts.join("; ")}.` : "";
}

/** The form field each problem is about, so Continue can take the traveller straight to it. */
const PROBLEM_FIELD: Record<string, string> = {
  "Select at least one traveler.": "plan-travelers",
  "Select one traveler: trips saved to the server have a single traveler.": "plan-travelers",
  "Give the trip a title.": "title",
  "Choose a departure date.": "depart",
  "Pick your return date.": "return",
  "Return date must be after departure.": "return",
  "Hotel check-out must be after you arrive.": "return",
  "Set a budget of at least ₹1,000.": "budget",
};

/** Says what stops the form, so Continue never looks dead: a toast, and the page scrolled to the field to fix. */
function showProblem(e: string[]) {
  toast("Fix this to continue", { description: e.join(" "), variant: "error" });
  // Twice: the step with the problem renders first, then its field exists.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const field = document.getElementById(PROBLEM_FIELD[e[0]] ?? "") ?? document.getElementById("plan-errors");
      field?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      if (field instanceof HTMLInputElement && !field.disabled) field.focus({ preventScroll: true });
      field?.classList.add("ring-2", "ring-destructive");
      setTimeout(() => field?.classList.remove("ring-2", "ring-destructive"), 2500);
    })
  );
}

const purposes = ["Holiday", "Weekend getaway", "Family visit", "Pilgrimage", "Adventure", "Client meeting", "Conference", "Internal", "Recruitment", "Vendor review", "Audit", "Training", "Marketing event", "Leadership offsite", "Investor relations", "Partnership"];

type Draft = Omit<Trip, "id" | "code" | "status" | "createdAt" | "createdBy">;

// What the optimizer books for each choice (backend/app/pipeline/graph.py: ground_check for trains and buses).
const TRAVEL_NOTE: Record<TravelChoice, (api: boolean) => string> = {
  flight: () => "The optimizer books the flights and hotel that fit every rule and the budget.",
  train: (api) =>
    api
      ? "No flight is booked: the optimizer picks the hotel and the train each way (the cheapest published fare, else the fastest of the day). Most train fares aren't published, so the trip shows their typical range as an estimate."
      : "Demo data has flights only: sign in to book trains with real schedules.",
  bus: (api) =>
    api
      ? "No flight is booked: the optimizer picks the hotel and the bus each way (the cheapest published fare, else the fastest of the day). Bus fares are often unpublished, so the trip shows their typical range as an estimate."
      : "Demo data has flights only: sign in to book buses with real schedules.",
  all: () => "The optimizer books the flights and hotel; trains and buses are compared on the trip's Transport tab, with cheaper routes through other cities.",
};

export default function PlanningPage() {
  const s = useStore();
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get("edit");
  const editing = s.trips.find((t) => t.id === editId && (t.status === "DRAFT" || t.status === "OPTIMIZATION_FAILED" || t.status === "OPTIMIZED"));

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [travelerOpen, setTravelerOpen] = useState(false);
  const [tSearch, setTSearch] = useState("");
  const [roundTripChoice, setRoundTrip] = useState(editing ? editing.returnDate !== null && !editing.filters.oneWay : true);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // The API takes one traveler and a [start, end] date pair per trip.
  const apiMode = s.session?.mode === "api";
  const roundTrip = roundTripChoice;
  const cityOptions = cities;
  const [d, setD] = useState<Draft>(() => {
    if (editing) {
      return {
        title: editing.title,
        travelerIds: editing.travelerIds,
        origin: editing.origin,
        destination: editing.destination,
        departDate: editing.departDate,
        returnDate: editing.returnDate ?? toIsoDate(addDays(new Date(`${editing.departDate}T00:00:00`), 2)),
        purpose: editing.purpose,
        budget: editing.budget,
        rooms: editing.rooms,
        filters: editing.filters,
        notes: editing.notes,
      };
    }
    // From the dashboard search or a destination page: ?from=BOM&to=GOI&date=2026-12-12&return=2026-12-15
    const asked = (key: string) => (params.get(key) ?? "").toUpperCase();
    const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= toIsoDate(new Date());
    const askedDate = params.get("date");
    const depart = isDate(askedDate) ? new Date(`${askedDate}T00:00:00`) : addDays(new Date(), 21);
    const askedReturn = params.get("return");
    const to = /^[A-Z]{3}$/.test(asked("to")) ? asked("to") : "DEL";
    const fromCode = /^[A-Z]{3}$/.test(asked("from")) && asked("from") !== to ? asked("from") : to === "BLR" ? "DEL" : "BLR";
    return {
      title: "",
      travelerIds: [],
      origin: fromCode,
      destination: to,
      departDate: toIsoDate(depart),
      returnDate: isDate(askedReturn) && askedReturn! > toIsoDate(depart) ? askedReturn! : toIsoDate(addDays(depart, 3)),
      purpose: "Holiday",
      budget: 0,
      rooms: 1,
      // ?mode=train from the dashboard's or a page's "Plan this trip".
      filters: { ...defaultFilters, ...(isTravelChoice(params.get("mode")) ? { modes: modesOf(params.get("mode") as TravelChoice) } : {}) },
      notes: "",
    };
  });

  // Picking a traveller fills the trip in from their saved preferences (saved on the Review step);
  // a traveller without any falls back to the account defaults in Settings > Trip preferences.
  const [prefsFrom, setPrefsFrom] = useState<string | null>(null);
  const [accountPrefs, setAccountPrefs] = useState<api.TripPreferences | null>(null);
  const token = apiMode ? s.session?.token : undefined;
  const editingId = editing?.id;
  useEffect(() => {
    if (!token || editingId) return;
    let live = true;
    api.getPreferences(token).then((r) => live && setAccountPrefs(r.trip), () => undefined);
    return () => {
      live = false;
    };
  }, [token, editingId]);

  function fillFrom(prefs: api.TripPreferences, who: string) {
    setPrefsFrom(who);
    setD((p) => {
      const days = prefs.trip_days ?? 0;
      const home = prefs.home_city && !params.get("from") && prefs.home_city !== p.destination ? prefs.home_city : p.origin;
      return {
        ...p,
        origin: home,
        returnDate: days > 1 && !params.get("return") ? toIsoDate(addDays(new Date(`${p.departDate}T00:00:00`), days - 1)) : p.returnDate,
        budget: prefs.budget_max ?? p.budget,
        filters: {
          ...p.filters,
          ...(prefs.modes.length && !params.get("mode") ? { modes: prefs.modes } : {}),
          ...(prefs.priority ? { priority: prefs.priority } : {}),
          ...(prefs.cabin ? { cabin: prefs.cabin } : {}),
          ...(prefs.min_hotel_rating
            ? { minHotelRating: prefs.min_hotel_rating }
            : prefs.hotel_style
              ? { minHotelRating: { budget: 3, standard: 3.5, premium: 4.2, luxury: 4.6 }[prefs.hotel_style] }
              : {}),
          ...(prefs.amenities.length ? { requiredAmenities: prefs.amenities } : {}),
        },
        // Food, company and interests have no filter of their own: they go to the trip's notes.
        notes: !preferenceNotes(prefs) || p.notes.includes(preferenceNotes(prefs)) ? p.notes : [p.notes.trim(), preferenceNotes(prefs)].filter(Boolean).join("\n"),
      };
    });
  }

  function travellerPicked(t: (typeof s.travelers)[number]) {
    if (!apiMode || editing) return;
    if (t.preferences.saved) fillFrom(t.preferences.saved, `${t.name}'s saved preferences`);
    else if (accountPrefs?.auto_apply && JSON.stringify(accountPrefs) !== JSON.stringify(EMPTY_PREFS)) fillFrom(accountPrefs, "your default preferences");
  }

  // The picked traveller's preferences as this trip has them now.
  function prefsFromDraft(base: api.TripPreferences): api.TripPreferences {
    return {
      ...base,
      home_city: d.origin,
      budget_max: d.budget >= 1000 ? d.budget : base.budget_max,
      budget_min: base.budget_min && d.budget >= 1000 && base.budget_min > d.budget ? null : base.budget_min,
      trip_days: d.returnDate ? Math.max(1, nightsBetween(d.departDate, d.returnDate) + 1) : base.trip_days,
      modes: d.filters.modes ?? [],
      priority: d.filters.priority,
      cabin: d.filters.cabin,
      min_hotel_rating: d.filters.minHotelRating,
      amenities: d.filters.requiredAmenities,
    };
  }

  /** True when this trip's choices differ from what the picked traveller has saved. */
  function changedFromSaved() {
    const t = s.travelers.find((x) => x.id === d.travelerIds[0]);
    if (!apiMode || editing || !t) return false;
    const base = t.preferences.saved ?? accountPrefs ?? EMPTY_PREFS;
    const key = (p: api.TripPreferences) => JSON.stringify([p.home_city, p.budget_max, p.trip_days, [...p.modes].sort(), p.priority, p.cabin, p.min_hotel_rating, [...p.amenities].sort()]);
    return key(prefsFromDraft(base)) !== key(base);
  }

  async function saveAsPreferences() {
    const t = s.travelers.find((x) => x.id === d.travelerIds[0]);
    if (!t) return;
    const base = t.preferences.saved ?? accountPrefs ?? EMPTY_PREFS;
    try {
      await actions.updateTraveler(t.id, { preferences: { ...t.preferences, saved: prefsFromDraft(base) } });
      toast(`Saved as ${t.name}'s preferences`, { description: `Pick ${t.name} next time and the trip fills in from these.` });
    } catch (e) {
      toast("Couldn't save preferences", { description: (e as Error).message, variant: "error" });
    }
  }

  const up = (patch: Partial<Draft>) => setD((p) => ({ ...p, ...patch }));
  const upF = (patch: Partial<TripFilters>) => setD((p) => ({ ...p, filters: { ...p.filters, ...patch } }));

  const selected = s.travelers.filter((t) => d.travelerIds.includes(t.id));
  const modes: TransportMode[] = d.filters.modes?.length ? d.filters.modes : ["flight", "train", "bus"];
  // A trip by train or bus books no flight (backend ground_check), so flight wording doesn't apply.
  const byGround = !modes.includes("flight");
  const groundLabel = modes.includes("train") && modes.includes("bus") ? "Trains or buses" : modes.includes("bus") ? "Buses" : "Trains";
  // Under 500 km a train or bus is often cheaper than flying: say so, without guessing a price.
  const shortTrip = (() => {
    const a = cityOf(d.origin);
    const b = cityOf(d.destination);
    if (!a || !b || d.origin === d.destination) return null;
    const metres = metresBetween({ latitude: a.lat, longitude: a.lon }, { latitude: b.lat, longitude: b.lon });
    return metres < 500_000 ? metres / 1000 : null;
  })();
  // One way with a hotel still needs a check-out date (the second date), just no way back.
  const checkout = !roundTrip && apiMode && !d.filters.noHotel;
  const effective: Draft = {
    ...d,
    returnDate: roundTrip || checkout ? d.returnDate : null,
    filters: { ...d.filters, oneWay: !roundTrip },
  };
  // Festival and holiday rush (Diwali, Christmas...): direct fares climb, so point at cheaper routes.
  const rush = d.departDate ? festivalDuring(d.departDate, effective.returnDate) : null;

  // A trip being edited can be to any airport: look up a city the built-in list doesn't have.
  useEffect(() => {
    void actions.loadCities([d.origin, d.destination]);
  }, [d.origin, d.destination]);

  // Demo-mode feasibility preview: runs the local demo optimizer with no budget ceiling. In API
  // mode there is no preview, because real fares are only searched when the trip is optimized.
  const effectiveKey = JSON.stringify(effective);
  const preview = useMemo(() => {
    const effective = JSON.parse(effectiveKey) as Draft;
    if (apiMode || !effective.travelerIds.length || effective.origin === effective.destination) return null;
    const probe = { ...effective, id: "preview", code: "", status: "DRAFT", createdAt: "", createdBy: "", budget: 1e12 } as Trip;
    const pools = optionsFor(probe, s.policy);
    const counts = {
      out: [pools.outbound.filter((x) => !x.reject).length, pools.outbound.length],
      ret: [pools.return.filter((x) => !x.reject).length, pools.return.length],
      stay: [pools.stay.filter((x) => !x.reject).length, pools.stay.length],
    };
    try {
      const it = optimize(probe, s.policy);
      return { ok: true as const, cost: it.totalCost, counts };
    } catch (e) {
      return { ok: false as const, reason: e instanceof OptimizationError ? e.message : "No feasible options.", counts };
    }
  }, [effectiveKey, s.policy, apiMode]);

  const suggestedBudget = preview?.ok ? Math.ceil((preview.cost * 1.12) / 1000) * 1000 : 0;

  function validate(i: number): string[] {
    const e: string[] = [];
    if (i === 0 && !d.travelerIds.length) e.push("Select at least one traveler.");
    if (i === 0 && apiMode && d.travelerIds.length > 1) e.push("Select one traveler: trips saved to the server have a single traveler.");
    if (i === 1) {
      if (!d.title.trim()) e.push("Give the trip a title.");
      if (d.origin === d.destination) e.push("Origin and destination must differ.");
      if (!d.departDate) e.push("Choose a departure date.");
      if (roundTrip && !d.returnDate) e.push("Pick your return date.");
      else if (roundTrip && d.returnDate! <= d.departDate) e.push("Return date must be after departure.");
      if (checkout && (!d.returnDate || d.returnDate <= d.departDate)) e.push("Hotel check-out must be after you arrive.");
      if (d.rooms < 1) e.push("At least one room is required.");
    }
    if (i === 4 && (!d.budget || d.budget < 1000)) e.push("Set a budget of at least ₹1,000.");
    return e;
  }

  function go(to: number) {
    if (to > step) {
      for (let i = step; i < to; i++) {
        const e = validate(i);
        if (e.length) {
          setErrors(e);
          setDir(1);
          setStep(i);
          showProblem(e);
          return;
        }
      }
    }
    setErrors([]);
    setDir(to > step ? 1 : -1);
    if (to === 4 && !d.budget && suggestedBudget) up({ budget: suggestedBudget });
    setStep(to);
    // Start the next step at its top, not wherever the last one was scrolled to.
    requestAnimationFrame(() => document.getElementById("plan-steps")?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  }

  // Changed a traveller's saved choices for this trip: ask whether to keep the change for next time.
  const [askSave, setAskSave] = useState<boolean | null>(null);

  async function submit(run: boolean, asked = false) {
    if (saving) return;
    for (let i = 0; i < 5; i++) {
      const e = validate(i);
      if (e.length) {
        setErrors(e);
        setStep(i);
        showProblem(e);
        return;
      }
    }
    if (!asked && changedFromSaved()) {
      setAskSave(run);
      return;
    }
    if (editing) {
      setSaving(true);
      try {
        await actions.updateTrip(editing.id, effective);
        toast(`${editing.code} updated`, { description: run ? "Re-running the optimizer…" : "Saved as draft." });
        router.push(`/trips/${editing.id}${run ? "?run=1" : ""}`);
      } catch (e) {
        toast("Couldn't save changes", { description: (e as Error).message, variant: "error" });
        setSaving(false);
      }
      return;
    }
    setSaving(true);
    try {
      const trip = await actions.createTrip(effective);
      toast(`${trip.code} created`, { description: run ? "Optimizer is composing your itinerary…" : "Saved as draft. Run the optimizer when ready." });
      router.push(`/trips/${trip.id}${run ? "?run=1" : ""}`);
    } catch (e) {
      toast("Couldn't create trip", { description: (e as Error).message, variant: "error" });
      setSaving(false);
    }
  }

  const filteredTravelers = s.travelers.filter((t) => `${t.name} ${t.department} ${t.email}`.toLowerCase().includes(tSearch.toLowerCase()));
  const nights = (roundTrip || checkout) && d.returnDate ? nightsBetween(d.departDate, d.returnDate) : 1;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        eyebrow={editing ? `Editing ${editing.code}` : "New trip request"}
        title={editing ? "Update trip request" : "Plan a trip"}
        description="Tell the optimizer who's travelling, where, and what matters. Pick a traveller and their saved preferences fill in the rest. Every filter below becomes a rule in the Trade-off Ledger."
      />

      {/* How the trip travels: decides what the optimizer books (see TRAVEL_NOTE). */}
      <section aria-label="How do you want to travel?" className="space-y-2">
        <p className="text-sm font-semibold">How do you want to travel?</p>
        <ModePicker value={choiceOf(d.filters.modes)} onChange={(c) => upF({ modes: modesOf(c) })} />
        <p className="text-xs text-muted-foreground">{TRAVEL_NOTE[choiceOf(d.filters.modes)](apiMode)}</p>
      </section>

      {prefsFrom && (
        <div role="note" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
          <Sparkles className="size-4 text-primary" />
          <span className="flex-1">Filled in from {prefsFrom}. Change anything for this trip.</span>
          <Link href="/settings#preferences" className="text-xs font-medium text-primary hover:underline">
            Edit preferences
          </Link>
        </div>
      )}

      {/* Stepper */}
      <nav id="plan-steps" aria-label="Progress" className="scrollbar-thin -mx-1 scroll-mt-24 overflow-x-auto px-1">
        <ol className="flex min-w-max items-center gap-2">
          {steps.map((st, i) => {
            const done = i < step;
            const current = i === step;
            const Icon = st.icon;
            return (
              <li key={st.id} className="flex items-center gap-2">
                <button
                  onClick={() => go(i)}
                  className={cn(
                    "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-all",
                    current && "border-primary bg-primary text-primary-foreground shadow-md shadow-primary/25",
                    done && "border-primary/30 bg-primary/10 text-primary",
                    !current && !done && "border-border bg-background text-muted-foreground hover:text-foreground"
                  )}
                  aria-current={current ? "step" : undefined}
                >
                  {done ? <Check className="size-4" /> : <Icon className="size-4" />}
                  {st.label}
                </button>
                {i < steps.length - 1 && <span className={cn("h-px w-6", i < step ? "bg-primary/40" : "bg-border")} />}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          {errors.length > 0 && (
            <div id="plan-errors" role="alert" className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <ul className="space-y-0.5">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          <AnimatePresence mode="wait" custom={dir}>
            <motion.div
              key={step}
              custom={dir}
              initial={{ opacity: 0, x: dir * 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -24 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
            >
              {step === 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Who is travelling?</CardTitle>
                    <CardDescription>
                      {apiMode ? "Select the traveler." : "Select one or more travelers."} Their airline preferences are applied automatically.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input value={tSearch} onChange={(e) => setTSearch(e.target.value)} placeholder="Search travelers…" className="h-9 pl-9" />
                      </div>
                      <Button variant="outline" size="lg" onClick={() => setTravelerOpen(true)}>
                        <UserPlus />
                        New traveler
                      </Button>
                    </div>
                    <div id="plan-travelers" className="grid gap-2 rounded-xl sm:grid-cols-2">
                      {filteredTravelers.map((t) => {
                        const on = d.travelerIds.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              const ids = on ? d.travelerIds.filter((x) => x !== t.id) : apiMode ? [t.id] : [...d.travelerIds, t.id];
                              const prefAir = [...new Set(s.travelers.filter((x) => ids.includes(x.id)).flatMap((x) => x.preferences.preferredAirlines))];
                              const first = s.travelers.find((x) => x.id === ids[0]);
                              setD((p) => ({
                                ...p,
                                travelerIds: ids,
                                rooms: Math.max(1, ids.length),
                                origin: !on && ids.length === 1 && first && cityOptions.some((c) => c.code === first.homeCity) && first.homeCity !== p.destination ? first.homeCity : p.origin,
                                filters: { ...p.filters, preferredAirlines: prefAir },
                              }));
                              if (!on) travellerPicked(t);
                            }}
                            className={cn(
                              "flex items-center gap-3 rounded-xl border p-3 text-left transition-all",
                              on ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "hover:border-foreground/20 hover:bg-muted/40"
                            )}
                          >
                            <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold", on ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>
                              {on ? <Check className="size-4" /> : initials(t.name)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{t.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {t.department} · Home {t.homeCity}
                                {t.preferences.seat && t.preferences.seat !== "No preference" ? ` · ${t.preferences.seat}` : ""}
                                {t.preferences.saved ? " · saved preferences" : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                      {!filteredTravelers.length && <p className="col-span-full py-6 text-center text-sm text-muted-foreground">No travelers match “{tSearch}”.</p>}
                    </div>
                  </CardContent>
                </Card>
              )}

              {step === 1 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Trip details</CardTitle>
                    <CardDescription>Route, dates and why the trip is happening. The trip starts in DRAFT status.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor="title">Trip title *</Label>
                        <Input id="title" value={d.title} onChange={(e) => up({ title: e.target.value })} placeholder="e.g. Q4 client review, Mumbai" />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="purpose">Purpose</Label>
                        <NativeSelect id="purpose" value={d.purpose} onChange={(e) => up({ purpose: e.target.value })}>
                          {purposes.map((p) => (
                            <option key={p}>{p}</option>
                          ))}
                        </NativeSelect>
                      </div>
                      {(

                        <div className="space-y-2">
                          <Label>Trip type</Label>
                          <Segmented
                            value={roundTrip ? "round" : "oneway"}
                            onChange={(v) => setRoundTrip(v === "round")}
                            options={[
                              { value: "round", label: "Round trip (going and coming back)" },
                              { value: "oneway", label: "One way" },
                            ]}
                          />
                        </div>
                      )}
                    </div>

                    <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
                      <div className="space-y-2">
                        <Label htmlFor="origin">From</Label>
                        {apiMode ? (
                          <AirportPicker id="origin" value={d.origin} exclude={d.destination} mode={choiceOf(d.filters.modes)} onChange={(code) => up({ origin: code })} />
                        ) : (
                          <NativeSelect id="origin" value={d.origin} onChange={(e) => up({ origin: e.target.value })}>
                            {cityOptions.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.name} ({c.code})
                              </option>
                            ))}
                          </NativeSelect>
                        )}
                      </div>
                      <Button variant="outline" size="icon-lg" type="button" aria-label="Swap origin and destination" onClick={() => up({ origin: d.destination, destination: d.origin })} className="mx-auto">
                        <ArrowLeftRight />
                      </Button>
                      <div className="space-y-2">
                        <Label htmlFor="destination">To</Label>
                        {apiMode ? (
                          <AirportPicker id="destination" value={d.destination} exclude={d.origin} mode={choiceOf(d.filters.modes)} onChange={(code) => up({ destination: code })} />
                        ) : (
                          <NativeSelect id="destination" value={d.destination} onChange={(e) => up({ destination: e.target.value })}>
                            {cityOptions.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.name} ({c.code}){c.international ? " · Intl" : ""}
                              </option>
                            ))}
                          </NativeSelect>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-2">
                        <Label htmlFor="depart">Departure</Label>
                        <Input
                          id="depart"
                          type="date"
                          min={toIsoDate(new Date())}
                          value={d.departDate}
                          onChange={(e) => {
                            const v = e.target.value;
                            up({ departDate: v, returnDate: d.returnDate && d.returnDate <= v ? toIsoDate(addDays(new Date(`${v}T00:00:00`), 2)) : d.returnDate });
                          }}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="return">{roundTrip ? "Return" : checkout ? "Hotel check-out" : "Return (one way: none)"}</Label>
                        <Input id="return" type="date" disabled={!roundTrip && !checkout} min={d.departDate} value={roundTrip || checkout ? d.returnDate ?? "" : ""} onChange={(e) => up({ returnDate: e.target.value })} />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="rooms">Hotel rooms</Label>
                        <Input id="rooms" type="number" min={1} max={10} disabled={!!d.filters.noHotel} value={d.rooms} onChange={(e) => up({ rooms: Math.max(1, Number(e.target.value) || 1) })} />
                      </div>
                    </div>

                    <HotelQuestion noHotel={!!d.filters.noHotel} onChange={(v) => upF({ noHotel: v })} />

                    {apiMode && token && modes.includes("flight") && d.origin !== d.destination && (
                      <FareCalendar
                        token={token}
                        origin={d.origin}
                        destination={d.destination}
                        value={d.departDate}
                        roundTrip={roundTrip}
                        returnValue={d.returnDate}
                        onPick={(day) => {
                          if (roundTrip) {
                            // The calendar asks for the return next; until then the Return box is empty, so it always matches.
                            up({ departDate: day, returnDate: null });
                            return;
                          }
                          // One way with a hotel: keep the stay's length when the start day moves.
                          const length = d.returnDate ? nightsBetween(d.departDate, d.returnDate) : 0;
                          up({ departDate: day, returnDate: d.returnDate ? toIsoDate(addDays(new Date(`${day}T00:00:00`), Math.max(1, length))) : d.returnDate });
                        }}
                        onPickReturn={(day) => up({ returnDate: day })}
                        onClear={() => up({ departDate: "", returnDate: null })}
                      />
                    )}

                    {cityOf(d.destination)?.international && (
                      <div className="flex gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm">
                        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                        <p>
                          International trip to {cityOf(d.destination)?.country}. Check visa requirements before booking.
                        </p>
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label htmlFor="notes">Notes for the reviewer</Label>
                      <Textarea id="notes" value={d.notes} onChange={(e) => up({ notes: e.target.value })} placeholder="Context the approver should know: meeting agenda, flexibility, etc." />
                    </div>
                  </CardContent>
                </Card>
              )}

              {step === 2 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Transport</CardTitle>
                    <CardDescription>
                      {byGround
                        ? "How the traveller is willing to go. No flight is booked: the optimizer picks the hotel and the train or bus each way from real schedules."
                        : "How the traveller is willing to go. The optimizer prices flights and hotels; trains and buses are compared on the results page and the trip's Transport tab, with real schedules."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <Field label="Travel by" hint="Pick one or more. Leave all on to compare everything.">
                      <ChipToggle
                        selected={modes}
                        onChange={(v) => upF({ modes: (v.length ? v : ["flight"]) as TransportMode[] })}
                        options={[
                          { value: "flight", label: "Flights" },
                          { value: "train", label: "Trains" },
                          { value: "bus", label: "Buses" },
                        ]}
                      />
                    </Field>
                    <Field label="Journeys">
                      <Segmented
                        value={d.filters.maxStops}
                        onChange={(v) => upF({ maxStops: v as 0 | 1 | 2 })}
                        options={[
                          { value: 0, label: "Direct only" },
                          { value: 1, label: "Up to 1 change" },
                          { value: 2, label: "Up to 2 changes" },
                        ]}
                      />
                    </Field>
                    <Field label="Longest journey" hint="Used to filter results; the optimizer also prefers shorter flights.">
                      <Segmented
                        size="sm"
                        value={d.filters.maxDurationHours ?? 0}
                        onChange={(v) => upF({ maxDurationHours: v ? Number(v) : null })}
                        options={[
                          { value: 0, label: "Any" },
                          { value: 4, label: "4 h" },
                          { value: 8, label: "8 h" },
                          { value: 12, label: "12 h" },
                          { value: 24, label: "24 h" },
                        ]}
                      />
                    </Field>
                    {apiMode && <ReachPlan origin={d.origin} destination={d.destination} mode={choiceOf(d.filters.modes)} />}
                    {shortTrip && (
                      <div className="flex gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
                        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                        <p>
                          {cityName(d.origin)} to {cityName(d.destination)} is about {Math.round(shortTrip)} km. A train or bus may be cheaper than flying for this
                          distance:{" "}
                          <Link
                            href={`/search?from=${d.origin}&to=${d.destination}&date=${d.departDate}&mode=all`}
                            className="font-medium text-primary underline"
                          >
                            compare on the results page
                          </Link>
                          .
                        </p>
                      </div>
                    )}
                    {rush && d.origin && d.destination && d.origin !== d.destination && (
                      <div role="note" className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
                        <CalendarHeart className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-warning" />
                        <p>
                          These dates fall in the {rush.name} rush, when direct flights cost much more. Flying through one or two other cities on separate tickets
                          is often cheaper:{" "}
                          <Link
                            href={`/search?from=${d.origin}&to=${d.destination}&date=${d.departDate}${effective.returnDate ? `&return=${effective.returnDate}` : ""}&mode=cheaper`}
                            className="font-medium text-primary underline"
                          >
                            find cheaper routes
                          </Link>
                          .
                        </p>
                      </div>
                    )}
                    {modes.includes("flight") && <p className="border-t pt-4 text-sm font-semibold">Flight preferences</p>}
                    {modes.includes("flight") && (
                    <>
                    <Field label="Cabin class">
                      <Segmented
                        value={d.filters.cabin}
                        onChange={(v) => upF({ cabin: v as CabinClass })}
                        options={(Object.keys(cabinLabel) as CabinClass[]).map((c) => ({ value: c, label: cabinLabel[c] }))}
                      />
                    </Field>
                    <Field label="Maximum stops">
                      <Segmented
                        value={d.filters.maxStops}
                        onChange={(v) => upF({ maxStops: v as 0 | 1 | 2 })}
                        options={[
                          { value: 0, label: "Non-stop only" },
                          { value: 1, label: "Up to 1 stop" },
                          { value: 2, label: "Up to 2 stops" },
                        ]}
                      />
                    </Field>
                    <Field label="Flexible dates" hint="Also searches nearby days for cheaper fares; uses more searches.">
                      <Segmented
                        value={d.filters.flexibleDays}
                        onChange={(v) => upF({ flexibleDays: v as 0 | 1 | 2 })}
                        options={[
                          { value: 0, label: "Off" },
                          { value: 1, label: "±1 day" },
                          { value: 2, label: "±2 days" },
                        ]}
                      />
                    </Field>
                    <Field label="Preferred departure time">
                      <Segmented
                        size="sm"
                        value={d.filters.departureWindow}
                        onChange={(v) => upF({ departureWindow: v as TimeWindow })}
                        options={(Object.keys(windowLabel) as TimeWindow[]).map((w) => ({ value: w, label: windowLabel[w] }))}
                      />
                    </Field>
                    <div className="flex items-center justify-between gap-4 rounded-xl border p-3">
                      <div>
                        <p className="text-sm font-medium">Avoid red-eye flights</p>
                        <p className="text-xs text-muted-foreground">Departures between 22:30 and 05:00 are excluded.</p>
                      </div>
                      <Switch checked={d.filters.avoidRedEye} onCheckedChange={(v) => upF({ avoidRedEye: v })} aria-label="Avoid red-eye flights" />
                    </div>
                    <Field label="Preferred airlines" hint="Scoring boost, not a hard rule.">
                      <ChipToggle
                        selected={d.filters.preferredAirlines}
                        onChange={(v) => upF({ preferredAirlines: v, excludedAirlines: d.filters.excludedAirlines.filter((x) => !v.includes(x)) })}
                        options={airlines.map((a) => ({ value: a, label: a }))}
                      />
                    </Field>
                    <Field label="Exclude airlines" hint="Hard rule: these carriers are never selected.">
                      <ChipToggle
                        selected={d.filters.excludedAirlines}
                        onChange={(v) => upF({ excludedAirlines: v, preferredAirlines: d.filters.preferredAirlines.filter((x) => !v.includes(x)) })}
                        options={airlines.map((a) => ({ value: a, label: a }))}
                      />
                    </Field>
                    </>
                    )}
                  </CardContent>
                </Card>
              )}

              {step === 3 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Stay filters</CardTitle>
                    <CardDescription>
                      {nights} night{nights > 1 ? "s" : ""} × {d.rooms} room{d.rooms > 1 ? "s" : ""} in {cityName(d.destination)}. Company cap:{" "}
                      {formatInr(cityOf(d.destination)?.international ? s.policy.maxNightlyRateIntl : s.policy.maxNightlyRate)}/night.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <HotelQuestion noHotel={!!d.filters.noHotel} onChange={(v) => upF({ noHotel: v })} />
                    {d.filters.noHotel ? null : (
                    <>
                    <Field label={`Minimum guest rating: ${d.filters.minHotelRating.toFixed(1)}+`}>
                      <Range min={3} max={4.8} step={0.1} value={d.filters.minHotelRating} onChange={(v) => upF({ minHotelRating: v })} aria-label="Minimum hotel rating" />
                    </Field>
                    <Field label="Nightly rate cap for this trip" hint="Leave empty to use the company policy cap.">
                      <div className="relative max-w-56">
                        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
                        <Input
                          inputMode="numeric"
                          className="pl-7"
                          placeholder="No extra cap"
                          value={d.filters.maxNightlyRate ?? ""}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "");
                            upF({ maxNightlyRate: v ? Number(v) : null });
                          }}
                        />
                      </div>
                    </Field>
                    <Field label="Required amenities" hint="Hotels missing any of these are rejected with a Preference reason.">
                      <ChipToggle selected={d.filters.requiredAmenities} onChange={(v) => upF({ requiredAmenities: v })} options={amenityOptions.map((a) => ({ value: a.id, label: a.label }))} />
                    </Field>
                    </>
                    )}
                  </CardContent>
                </Card>
              )}

              {step === 4 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Budget & optimization priority</CardTitle>
                    <CardDescription>The optimizer only picks combinations inside this budget, or flags the overrun if none fit.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <Field label="Approved budget (total, all travelers)">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="relative w-56">
                          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
                          <Input
                            id="budget"
                            inputMode="numeric"
                            className="h-10 pl-7 text-base font-semibold"
                            value={d.budget ? d.budget.toLocaleString("en-IN") : ""}
                            onChange={(e) => up({ budget: Number(e.target.value.replace(/\D/g, "")) || 0 })}
                            placeholder="0"
                          />
                        </div>
                        {suggestedBudget > 0 && d.budget !== suggestedBudget && (
                          <Button variant="outline" size="sm" onClick={() => up({ budget: suggestedBudget })}>
                            <Sparkles />
                            Use suggested {formatInr(suggestedBudget)}
                          </Button>
                        )}
                      </div>
                      {preview?.ok && d.budget > 0 && (
                        <p className={cn("mt-2 text-xs", d.budget < preview.cost ? "text-destructive" : "text-muted-foreground")}>
                          Best-scoring itinerary with these filters costs about {formatInr(preview.cost)}
                          {d.budget < preview.cost ? ". The optimizer will pick cheaper options or flag an overrun." : `. ${formatInr(d.budget - preview.cost)} headroom.`}
                        </p>
                      )}
                    </Field>
                    {apiMode && s.session?.token && d.budget >= 1000 && d.departDate && (
                      <BudgetAdvice
                        token={s.session.token}
                        origin={d.origin}
                        destination={d.destination}
                        date={d.departDate}
                        returnDate={effective.returnDate}
                        modes={d.filters.modes ?? ["flight", "train", "bus"]}
                        budget={d.budget}
                        travellers={Math.max(1, d.travelerIds.length)}
                        cabin={d.filters.cabin}
                      />
                    )}
                    <Field label="What should the optimizer prioritize?">
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(Object.keys(priorityLabel) as Priority[]).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => upF({ priority: p })}
                            className={cn(
                              "rounded-xl border p-3 text-left transition-all",
                              d.filters.priority === p ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "hover:border-foreground/20"
                            )}
                          >
                            <p className="text-sm font-medium">{priorityLabel[p]}</p>
                            <p className="text-xs text-muted-foreground">
                              {
                                {
                                  cheapest: "Cheapest valid options.",
                                  balanced: "Half price, half flight time (hotels: half price, half guest rating).",
                                  comfort: "Fewest stops, best-rated hotel.",
                                  fastest: "Shortest flight; hotels stay cheapest.",
                                }[p]
                              }
                            </p>
                          </button>
                        ))}
                      </div>
                    </Field>
                  </CardContent>
                </Card>
              )}

              {step === 5 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Review request</CardTitle>
                    <CardDescription>Check everything before the optimizer runs. You can still edit a draft later.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <ReviewRow label="Title" value={d.title} onEdit={() => go(1)} />
                    <ReviewRow label="Travelers" value={selected.map((t) => t.name).join(", ")} onEdit={() => go(0)} />
                    <ReviewRow label="Route" value={`${cityName(d.origin)} → ${cityName(d.destination)}`} onEdit={() => go(1)} />
                    <ReviewRow label="Dates" value={d.departDate ? formatDateRange(d.departDate, roundTrip ? d.returnDate : null) : "Not picked yet"} onEdit={() => go(1)} />
                    {byGround ? (
                      <ReviewRow label="Travel by" value={`${groundLabel} · no flight booked · fare estimated when not published`} onEdit={() => go(2)} />
                    ) : (
                    <ReviewRow
                      label="Flights"
                      value={`${cabinLabel[d.filters.cabin]} · ${d.filters.maxStops === 0 ? "non-stop" : `≤ ${d.filters.maxStops} stop`} · ${windowLabel[d.filters.departureWindow]}${d.filters.flexibleDays ? ` · ±${d.filters.flexibleDays} day${d.filters.flexibleDays > 1 ? "s" : ""}` : ""}${d.filters.avoidRedEye ? " · no red-eyes" : ""}${d.filters.excludedAirlines.length ? ` · excl. ${d.filters.excludedAirlines.join(", ")}` : ""}`}
                      onEdit={() => go(2)}
                    />
                    )}
                    <ReviewRow
                      label="Stay"
                      value={d.filters.noHotel ? "No hotel: staying with family or friends" : `${d.rooms} room${d.rooms > 1 ? "s" : ""} · ${d.filters.minHotelRating.toFixed(1)}+ rating${d.filters.requiredAmenities.length ? ` · ${d.filters.requiredAmenities.map((a) => amenityLabel[a]).join(", ")}` : ""}${d.filters.maxNightlyRate ? ` · cap ${formatInr(d.filters.maxNightlyRate)}/night` : ""}`}
                      onEdit={() => go(3)}
                    />
                    <ReviewRow label="Budget" value={`${formatInr(d.budget)} · ${priorityLabel[d.filters.priority]}`} onEdit={() => go(4)} />
                    {d.notes && <ReviewRow label="Notes" value={d.notes} onEdit={() => go(1)} />}
                    {token && selected[0] && (
                      <Button variant="outline" size="sm" onClick={() => void saveAsPreferences()}>
                        <Save />
                        Save these as {selected[0].name}&apos;s preferences
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )}
            </motion.div>
          </AnimatePresence>

          {errors.length > 0 && (
            // The same message as the alert at the top, repeated by the buttons for sighted users only.
            <p aria-hidden="true" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {errors.join(" ")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" size="lg" onClick={() => (step === 0 ? router.back() : go(step - 1))}>
              <ArrowLeft />
              {step === 0 ? "Cancel" : "Back"}
            </Button>
            <div className="flex gap-2">
              {step === steps.length - 1 ? (
                <>
                  <Button variant="outline" size="lg" onClick={() => submit(false)} disabled={saving}>
                    {saving ? <Loader2 className="animate-spin" /> : <Save />}
                    Save draft
                  </Button>
                  <Button size="lg" onClick={() => submit(true)} disabled={saving} className="shadow-md shadow-primary/25">
                    {saving ? <Loader2 className="animate-spin" /> : <Sparkles />}
                    {editing ? "Save & re-optimize" : "Create & optimize"}
                  </Button>
                </>
              ) : (
                <Button size="lg" onClick={() => go(step + 1)}>
                  Continue
                  <ArrowRight />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Live summary */}
        <aside className="space-y-4 lg:sticky lg:top-0 lg:self-start">
          <Card className="overflow-hidden py-0">
            <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-sky-900 p-5 text-white">
              <p className="text-xs tracking-wide text-white/60 uppercase">Trip summary</p>
              <div className="mt-3 flex items-center justify-between">
                <div>
                  <p className="max-w-[9rem] truncate text-2xl font-bold">{placeTag(d.origin)}</p>
                  <p className="text-xs text-white/60">{cityName(d.origin)}</p>
                </div>
                <Plane className="size-5 rotate-45 text-sky-300" />
                <div className="text-right">
                  <p className="ml-auto max-w-[9rem] truncate text-2xl font-bold">{placeTag(d.destination)}</p>
                  <p className="text-xs text-white/60">{cityName(d.destination)}</p>
                </div>
              </div>
              <p className="mt-3 text-sm text-white/80">{d.departDate ? formatDateRange(d.departDate, roundTrip ? d.returnDate : null) : "Pick your dates"}</p>
            </div>
            <CardContent className="space-y-3 p-5 text-sm">
              <SummaryLine label="Travelers" value={selected.length ? `${selected.length} · ${selected.map((t) => t.name.split(" ")[0]).join(", ")}` : "None selected"} />
              <SummaryLine label="Nights × rooms" value={d.filters.noHotel ? "No hotel" : `${nights} × ${d.rooms}`} />
              {byGround ? <SummaryLine label="Travel by" value={groundLabel} /> : <SummaryLine label="Cabin" value={cabinLabel[d.filters.cabin]} />}
              <SummaryLine label="Priority" value={priorityLabel[d.filters.priority]} />
              <SummaryLine label="Budget" value={d.budget ? formatInr(d.budget) : "Not set"} />
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardContent className="space-y-3 px-5">
              <p className="text-sm font-semibold">{apiMode ? "Real fares" : "Feasibility check (demo data)"}</p>
              {apiMode ? (
                <p className="text-sm text-muted-foreground">Real flight fares and hotel rates are searched when you run the optimizer on this trip.</p>
              ) : !preview ? (
                <p className="text-sm text-muted-foreground">Select travelers and a route to preview matching options.</p>
              ) : (
                <>
                  <FeasRow label="Outbound flights" n={preview.counts.out} />
                  {roundTrip && <FeasRow label="Return flights" n={preview.counts.ret} />}
                  <FeasRow label="Hotels" n={preview.counts.stay} />
                  {preview.ok ? (
                    <div className="flex gap-2 rounded-lg bg-success/10 p-2.5 text-xs text-emerald-700 dark:text-success">
                      <CheckCircle2 className="size-4 shrink-0" />
                      <span>
                        Feasible. Estimated optimized cost <b>{formatInr(preview.cost)}</b>.
                      </span>
                    </div>
                  ) : (
                    <div className="flex gap-2 rounded-lg bg-destructive/10 p-2.5 text-xs text-destructive">
                      <AlertTriangle className="size-4 shrink-0" />
                      <span>{preview.reason}</span>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      <Dialog open={askSave !== null} onOpenChange={(open) => !open && setAskSave(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Keep these changes for next time?</DialogTitle>
            <DialogDescription>
              You changed {selected[0]?.name ?? "this traveller"}&apos;s usual choices (budget, dates, transport or hotel) for this trip.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                const run = !!askSave;
                setAskSave(null);
                void submit(run, true);
              }}
            >
              Only for this trip
            </Button>
            <Button
              size="lg"
              onClick={async () => {
                const run = !!askSave;
                setAskSave(null);
                await saveAsPreferences();
                void submit(run, true);
              }}
            >
              Also update {selected[0]?.name ?? "their"}&apos;s preferences
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TravelerDialog
        open={travelerOpen}
        onOpenChange={setTravelerOpen}
        onCreated={(t) =>
          setD((p) => (apiMode ? { ...p, travelerIds: [t.id], rooms: Math.max(p.rooms, 1) } : { ...p, travelerIds: [...p.travelerIds, t.id], rooms: Math.max(p.rooms, p.travelerIds.length + 1) }))
        }
      />
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div>
        <Label>{label}</Label>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function ReviewRow({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b pb-3 last:border-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm font-medium break-words">{value || "-"}</p>
      </div>
      <button onClick={onEdit} className="shrink-0 text-xs font-medium text-primary hover:underline">
        Edit
      </button>
    </div>
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate text-right font-medium">{value}</span>
    </div>
  );
}

function FeasRow({ label, n }: { label: string; n: number[] }) {
  const [ok, total] = n;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn("font-medium tabular-nums", ok === 0 && "text-destructive")}>
          {ok} of {total} match
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-all", ok === 0 ? "bg-destructive" : "bg-primary")} style={{ width: `${total ? (ok / total) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

function HotelQuestion({ noHotel, onChange }: { noHotel: boolean; onChange: (noHotel: boolean) => void }) {
  return (
    <div className="space-y-2">
      <Label>Do you need a hotel?</Label>
      <Segmented
        value={noHotel ? "no" : "yes"}
        onChange={(v) => onChange(v === "no")}
        options={[
          { value: "yes", label: "Yes, find me hotels" },
          { value: "no", label: "No, staying with family or friends" },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        {noHotel ? "No hotel is searched or booked; the budget goes to travel only." : "You'll see every hotel found and can pick your own on the trip page."}
      </p>
    </div>
  );
}
