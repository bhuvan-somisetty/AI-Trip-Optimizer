"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChipToggle, NativeSelect } from "@/components/ui/fields";
import { AirportPicker } from "@/components/trips/airport-picker";
import type { Interest, TripPreferences } from "@/lib/api";
import { amenityOptions } from "@/lib/catalog";

export const interestLabel: Record<Interest, string> = {
  heritage: "Historical places",
  nature: "Nature",
  hills: "Mountains and hill stations",
  beach: "Beaches",
  pilgrimage: "Pilgrimage",
  trek: "Trekking",
  sunrise: "Sunrise and sunset views",
  waterfalls: "Waterfalls",
  adventure: "Adventure",
  backwaters: "Backwaters",
  wildlife: "Wildlife",
  culture: "Culture",
  food: "Food",
  nightlife: "Nightlife",
};

export const foodLabel = { any: "No preference", veg: "Vegetarian", non_veg: "Non-vegetarian", vegan: "Vegan", jain: "Jain" } as const;

export const hotelStyleLabel = { budget: "Budget-friendly", standard: "Standard, comfortable", premium: "Premium (4-star)", luxury: "Luxury (5-star)" } as const;

/** Nothing saved yet: every field "ask each time". */
export const EMPTY_PREFS: TripPreferences = {
  home_city: null, budget_min: null, budget_max: null, trip_days: null, modes: [], priority: null, cabin: null, hotel_style: null,
  min_hotel_rating: null, amenities: [], travel_with: null, interests: [], food: null, auto_apply: true,
};

/** One line describing saved preferences, e.g. "Up to ₹15,000 · 4 days · Trains · Loves trekking, sunrise and sunset views". */
export function prefsSummary(p: TripPreferences | undefined): string | null {
  if (!p) return null;
  const parts = [
    p.budget_max ? `Up to ₹${p.budget_max.toLocaleString("en-IN")}` : null,
    p.trip_days ? `${p.trip_days} days` : null,
    p.modes.length ? p.modes.map((m) => ({ flight: "Flights", train: "Trains", bus: "Buses" })[m]).join(", ") : null,
    p.hotel_style ? hotelStyleLabel[p.hotel_style] : null,
    p.food && p.food !== "any" ? foodLabel[p.food] : null,
    p.interests.length ? `Loves ${p.interests.map((i) => interestLabel[i].toLowerCase()).join(", ")}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const numberOrNull = (v: string) => {
  const n = Number(v.replace(/\D/g, ""));
  return n > 0 ? n : null;
};

/**
 * The trip preference fields, used for the account defaults (Settings) and for each traveller
 * (Travelers > Edit). Every field can be left as "ask each time".
 */
export function TripPrefsFields({ value: trip, onChange: upT, idPrefix = "pref", showHome = true }: {
  value: TripPreferences;
  onChange: (patch: Partial<TripPreferences>) => void;
  idPrefix?: string;
  showHome?: boolean;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {showHome && (
          <div className="space-y-2">
            <Label htmlFor={id("home")}>Home city</Label>
            <AirportPicker id={id("home")} value={trip.home_city ?? ""} onChange={(code) => upT({ home_city: code || null })} />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor={id("days")}>Usual trip length (days)</Label>
          <Input
            id={id("days")}
            inputMode="numeric"
            placeholder="e.g. 4"
            value={trip.trip_days ?? ""}
            onChange={(e) => {
              const n = numberOrNull(e.target.value);
              upT({ trip_days: n === null ? null : Math.min(60, n) });
            }}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("bmin")}>Budget from (₹, whole trip)</Label>
          <Input id={id("bmin")} inputMode="numeric" placeholder="10,000" value={trip.budget_min?.toLocaleString("en-IN") ?? ""} onChange={(e) => upT({ budget_min: numberOrNull(e.target.value) })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("bmax")}>Budget up to (₹, whole trip)</Label>
          <Input id={id("bmax")} inputMode="numeric" placeholder="15,000" value={trip.budget_max?.toLocaleString("en-IN") ?? ""} onChange={(e) => upT({ budget_max: numberOrNull(e.target.value) })} />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Travel by</Label>
        <ChipToggle
          selected={trip.modes}
          onChange={(v) => upT({ modes: v as TripPreferences["modes"] })}
          options={[
            { value: "flight", label: "Flights" },
            { value: "train", label: "Trains" },
            { value: "bus", label: "Buses" },
          ]}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Select id={id("priority")} label="What matters most" value={trip.priority} onChange={(v) => upT({ priority: v as TripPreferences["priority"] })} options={{ cheapest: "Lowest cost", balanced: "Balanced", comfort: "Comfort", fastest: "Fastest" }} />
        <Select id={id("hotel")} label="Hotel comfort" value={trip.hotel_style} onChange={(v) => upT({ hotel_style: v as TripPreferences["hotel_style"] })} options={hotelStyleLabel} />
        <Select id={id("rating")} label="Lowest hotel rating" value={trip.min_hotel_rating === null ? null : String(trip.min_hotel_rating)} onChange={(v) => upT({ min_hotel_rating: v ? Number(v) : null })} options={{ "3": "3.0+", "3.5": "3.5+", "4": "4.0+", "4.5": "4.5+" }} />
        <Select id={id("with")} label="Usually travelling" value={trip.travel_with} onChange={(v) => upT({ travel_with: v as TripPreferences["travel_with"] })} options={{ solo: "Solo", couple: "As a couple", family: "With family", friends: "With friends", group: "In a group" }} />
        <Select id={id("food")} label="Food" value={trip.food} onChange={(v) => upT({ food: v as TripPreferences["food"] })} options={foodLabel} />
        <Select id={id("cabin")} label="Flight cabin" value={trip.cabin} onChange={(v) => upT({ cabin: v as TripPreferences["cabin"] })} options={{ economy: "Economy", premium_economy: "Premium Economy", business: "Business" }} />
      </div>

      <div className="space-y-2">
        <Label>Loves (favourite things to do and see)</Label>
        <ChipToggle selected={trip.interests} onChange={(v) => upT({ interests: v as Interest[] })} options={(Object.keys(interestLabel) as Interest[]).map((i) => ({ value: i, label: interestLabel[i] }))} />
      </div>
      <div className="space-y-2">
        <Label>Hotel must have</Label>
        <ChipToggle selected={trip.amenities} onChange={(v) => upT({ amenities: v })} options={amenityOptions.map((a) => ({ value: a.id, label: a.label }))} />
      </div>
    </div>
  );
}

function Select({ id, label, value, onChange, options }: { id: string; label: string; value: string | null; onChange: (v: string | null) => void; options: Record<string, string> }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Ask each time</option>
        {Object.entries(options).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
