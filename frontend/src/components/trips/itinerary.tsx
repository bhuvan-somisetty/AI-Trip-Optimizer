"use client";

import { useState } from "react";
import { AlertOctagon, AlertTriangle, Bus, Info, Plane, TrainFront, Hotel as HotelIcon, Star, MapPin, Luggage, RotateCcw, Sparkles, Pencil, BadgeCheck, ExternalLink } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardAction } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { amenityLabel, cabinLabel } from "@/lib/catalog";
import { cityName } from "@/lib/store";
import { formatDate, formatDuration, formatInr, formatTime } from "@/lib/format";
import type { Flight, Hotel, Itinerary, Layover, Trip } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CLASS_NAMES, ClassFares } from "@/components/journeys/class-fares";

export function CostSummary({ trip, it }: { trip: Trip; it: Itinerary }) {
  const pct = Math.round((it.totalCost / trip.budget) * 100);
  const over = it.totalCost > trip.budget;
  // A trip by train or bus: its fares are often unpublished, so they may not be in the total.
  const mode = it.outbound?.mode;
  const travel = mode === "train" ? "Trains" : mode === "bus" ? "Buses" : "Flights";
  const unpublished = [it.outbound, it.return].some((f) => f && f.priceKnown === false);
  const allUnpublished = [it.outbound, it.return].every((f) => !f || f.priceKnown === false);
  const noHotel = !it.stay && !!trip.filters?.noHotel;
  // Nothing priced at all: say so instead of a total of 0.
  const unknownTotal = unpublished && it.totalCost === 0;
  return (
    <Card className="overflow-hidden py-0">
      <div className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <Metric
          label="Total cost"
          value={unknownTotal ? "Not known yet" : formatInr(it.totalCost)}
          sub={`${unknownTotal ? `${travel.toLowerCase()} fares aren't published · ` : unpublished ? `plus ${travel.toLowerCase()} fares not published · ` : ""}${it.travelers} traveler${it.travelers > 1 ? "s" : ""} · ${it.nights} night${it.nights > 1 ? "s" : ""}${noHotel ? " · no hotel" : ""}`}
          strong
        />
        <Metric label="Budget" value={formatInr(trip.budget)} sub={unknownTotal ? "Check the fares with the operator" : over ? `${formatInr(it.totalCost - trip.budget)} over` : `${formatInr(trip.budget - it.totalCost)} headroom`} tone={unknownTotal ? undefined : over ? "bad" : "good"} />
        {/* Server itineraries saved before savings were worked out report baselineCost 0. */}
        {it.baselineCost > 0 && it.savingsBasis === "valid-options" ? (
          <Metric label="Savings" value={formatInr(it.savings)} sub={`vs ${formatInr(it.baselineCost)} for typical options that met every rule`} tone={it.savings > 0 ? "good" : undefined} />
        ) : it.baselineCost > 0 ? (
          <Metric label="Savings vs typical" value={formatInr(it.savings)} sub={`Typical market cost ${formatInr(it.baselineCost)}`} tone={it.savings > 0 ? "good" : undefined} />
        ) : (
          <Metric label="Savings" value="Not worked out" sub="Optimize the trip again to see its savings" />
        )}
        <Metric label="Options evaluated" value={String(it.ledger.length)} sub={it.runMs > 0 ? `Pipeline ran in ${it.runMs} ms` : "Listed in the Trade-off Ledger"} />
      </div>
      <div className="border-t px-5 py-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            {travel} {allUnpublished ? "fare not published" : `${formatInr(it.flightCost)}${unpublished ? " (one fare not published, not in the total)" : ""}`} ·{" "}
            {noHotel ? "No hotel (staying with family or friends)" : `Stay ${formatInr(it.stayCost)}`}
          </span>
          {!unknownTotal && <span className={cn("font-medium", over ? "text-destructive" : pct > 90 ? "text-amber-600" : "text-muted-foreground")}>{pct}% of budget</span>}
        </div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary" style={{ width: `${Math.min(100, (it.flightCost / Math.max(trip.budget, it.totalCost)) * 100)}%` }} title={travel} />
          <div className="h-full bg-cyan-500" style={{ width: `${Math.min(100, (it.stayCost / Math.max(trip.budget, it.totalCost)) * 100)}%` }} title="Stay" />
          {over && <div className="h-full flex-1 bg-destructive/30" />}
        </div>
        <div className="mt-2 flex gap-4 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" />{travel}</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-cyan-500" />Stay</span>
        </div>
      </div>
    </Card>
  );
}

function Metric({ label, value, sub, strong, tone }: { label: string; value: string; sub: string; strong?: boolean; tone?: "good" | "bad" }) {
  return (
    <div className="space-y-1 p-5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold tracking-tight tabular-nums", strong && "text-primary")}>{value}</p>
      <p className={cn("text-xs", tone === "good" ? "text-emerald-600 dark:text-success" : tone === "bad" ? "text-destructive" : "text-muted-foreground")}>{sub}</p>
    </div>
  );
}

export function FlightCard({ flight, label, pax, onChange, editable }: { flight: Flight; label: string; pax: number; onChange?: () => void; editable?: boolean }) {
  // A trip by train or bus books one of them here; its fare may be unpublished.
  const ModeIcon = flight.mode === "train" ? TrainFront : flight.mode === "bus" ? Bus : Plane;
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5">
          <ModeIcon className="size-3.5" />
          {label}
          {flight.mode && ` ${flight.mode}`} · {formatDate(flight.departure.slice(0, 10), { weekday: "short", day: "numeric", month: "short" })}
        </CardDescription>
        <CardTitle>
          {flight.airline} <span className="font-normal text-muted-foreground">{flight.flightNo}</span>
        </CardTitle>
        {editable && onChange && (
          <CardAction>
            <Button variant="outline" size="sm" onClick={onChange}>
              <Pencil />
              Change
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          <div>
            <p className="text-2xl font-semibold tabular-nums">{formatTime(flight.departure)}</p>
            <p className="text-sm text-muted-foreground">{(flight.stops === 0 && flight.fromStation) || `${flight.origin} · ${cityName(flight.origin)}`}</p>
          </div>
          <div className="flex flex-1 flex-col items-center gap-1">
            <span className="text-xs text-muted-foreground">{flight.durationMin ? formatDuration(flight.durationMin) : "Duration not given"}</span>
            <div className="relative h-px w-full bg-border">
              {flight.stops > 0 && <span className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-warning" />}
            </div>
            <span className={cn("text-xs font-medium", flight.stops === 0 ? "text-emerald-600 dark:text-success" : "text-amber-600")}>
              {flight.stops === 0 ? (flight.mode ? "Direct" : "Non-stop") : `${flight.stops} ${flight.mode ? "change" : "stop"}${flight.stops > 1 ? "s" : ""}${flight.via ? ` · ${flight.via}` : ""}`}
            </span>
          </div>
          <div className="text-right">
            <p className="text-2xl font-semibold tabular-nums">{flight.arrival ? formatTime(flight.arrival) : "-"}</p>
            <p className="text-sm text-muted-foreground">{(flight.stops === 0 && flight.toStation) || `${flight.destination} · ${cityName(flight.destination)}`}</p>
          </div>
        </div>
        {!!flight.layovers?.length && <p className="text-xs text-muted-foreground">{layoverText(flight.layovers)}</p>}
        {flight.mode === "train" && <ClassFares fares={flight.classFares} label={flight.classFaresLabel} note={flight.classFaresNote} />}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
          {!flight.mode && <Badge variant="outline">{cabinLabel[flight.cabin]}</Badge>}
          {flight.baggageKg !== undefined && <Badge variant="outline" className="gap-1"><Luggage className="size-3" />{flight.baggageKg} kg</Badge>}
          {flight.refundable !== undefined && (
            <Badge variant="outline" className={cn("gap-1", flight.refundable ? "text-emerald-700 dark:text-success" : "text-muted-foreground")}>
              <RotateCcw className="size-3" />
              {flight.refundable ? "Refundable" : "Non-refundable"}
            </Badge>
          )}
          {flight.priceStatus === "live" && (
            <Badge variant="outline" title={flight.source ? `Quoted now by ${flight.source}` : "Quoted now"}>
              Live fare
            </Badge>
          )}
          {flight.priceLevel === "high" && (
            <Badge variant="outline" className="text-amber-700 dark:text-warning" title="Google Flights' own rating of fares on this date for the route">
              Fares: high for this date
              {flight.typicalPriceRange && ` (typical ${formatInr(flight.typicalPriceRange[0])} to ${formatInr(flight.typicalPriceRange[1])})`}
            </Badge>
          )}
          {flight.priceStatus === "cached" && (
            <Badge variant="outline" className="text-amber-700 dark:text-warning" title="A real fare found on Aviasales in the last 48 hours. It may have changed; check the live price before booking.">
              Fare seen in last 48 h
            </Badge>
          )}
          {flight.bookingLink && (
            <a href={flight.bookingLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
              {flight.bookingLabel ?? "Check live price"} <ExternalLink className="size-3" />
            </a>
          )}
          {flight.priceKnown === false ? (
            <span className="ml-auto max-w-[16rem] text-right">
              <span className="block font-medium">Fare not published</span>
              <span className="text-muted-foreground">Not in the total: check it with the operator before booking</span>
            </span>
          ) : (
            <span className="ml-auto text-right">
              <span className="text-base font-semibold tabular-nums">{formatInr(flight.price)}</span>
              <span className="text-muted-foreground">
                {flight.fareClass ? ` ${CLASS_NAMES[flight.fareClass] ?? flight.fareClass}` : ""} /traveler{pax > 1 ? ` · ${formatInr(flight.price * pax)} total` : ""}
              </span>
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** "1 stop via MAA (Chennai International Airport), 1h 00m", one part per connection, as Google Flights lists them. */
export function layoverText(layovers: Layover[]) {
  const parts = layovers.map((l) => {
    const place = [l.airport, l.airportName && (l.airport ? `(${l.airportName})` : l.airportName)].filter(Boolean).join(" ");
    return [place || "an unnamed airport", l.minutes !== undefined ? formatDuration(l.minutes) : null, l.overnight ? "overnight" : null].filter(Boolean).join(", ");
  });
  return `${layovers.length} stop${layovers.length > 1 ? "s" : ""} via ${parts.join("; ")}`;
}

export function StayCard({ hotel, nights, rooms, onChange, editable, options }: { hotel: Hotel; nights: number; rooms: number; onChange?: () => void; editable?: boolean; options?: number }) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5">
          <HotelIcon className="size-3.5" />
          Stay · {nights} night{nights > 1 ? "s" : ""} · {rooms} room{rooms > 1 ? "s" : ""}
        </CardDescription>
        <CardTitle>{hotel.name}</CardTitle>
        {editable && onChange && (
          <CardAction>
            <Button variant="outline" size="sm" onClick={onChange}>
              <Pencil />
              Change
            </Button>
          </CardAction>
        )}
        {!!options && options > 1 && onChange && (
          <button type="button" onClick={onChange} className="w-fit text-left text-xs font-medium text-primary hover:underline">
            The optimizer&apos;s pick. See all {options} hotels found{editable ? " and choose your own" : ""} →
          </button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <HotelPhoto hotel={hotel} />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {!!hotel.stars && (
            <span className="flex items-center gap-1 font-medium">
              {Array.from({ length: hotel.stars }).map((_, i) => (
                <Star key={i} className="size-3.5 fill-amber-400 text-amber-400" />
              ))}
            </span>
          )}
          {hotel.rating !== undefined && <span className="rounded-md bg-success/15 px-1.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-success">{hotel.rating} / 5</span>}
          {(hotel.area || hotel.distanceKm !== undefined) && (
            <span className="flex items-center gap-1 text-muted-foreground">
              <MapPin className="size-3.5" />
              {[hotel.area, hotel.distanceKm !== undefined ? `${hotel.distanceKm} km` : null].filter(Boolean).join(" · ")}
            </span>
          )}
          {hotel.priceStatus === "live" && <Badge variant="outline">Live rate</Badge>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {hotel.amenities.map((a) => (
            <Badge key={a} variant="secondary" className="font-normal">{amenityLabel[a] ?? a}</Badge>
          ))}
          {hotel.freeCancellation !== undefined && (
            <Badge variant="outline" className={hotel.freeCancellation ? "text-emerald-700 dark:text-success" : "text-muted-foreground"}>
              {hotel.freeCancellation ? "Free cancellation" : "Non-cancellable"}
            </Badge>
          )}
        </div>
        <div className="flex items-end justify-between border-t pt-3">
          <span className="text-xs text-muted-foreground">{formatInr(hotel.pricePerNight)} × {nights} × {rooms}</span>
          <span className="text-base font-semibold tabular-nums">{formatInr(hotel.pricePerNight * nights * rooms)}</span>
        </div>
      </CardContent>
    </Card>
  );
}

/** The first of Google Hotels' photos; a click opens the full-size one. Nothing is shown when Google sent none. */
function HotelPhoto({ hotel }: { hotel: Hotel }) {
  const [open, setOpen] = useState(false);
  const photo = hotel.images?.find((img) => img.thumbnail || img.original);
  if (!photo) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="group relative block w-full overflow-hidden rounded-xl border sm:w-56" aria-label={`Enlarge photo of ${hotel.name}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Google's photo hosts vary, so next/image can't list them */}
        <img src={photo.thumbnail ?? photo.original} alt={hotel.name} loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform group-hover:scale-[1.03]" />
        <span className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">Photo: Google</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{hotel.name}</DialogTitle>
            <DialogDescription>Photo: Google</DialogDescription>
          </DialogHeader>
          {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
          <img src={photo.original ?? photo.thumbnail} alt={hotel.name} className="max-h-[70dvh] w-full rounded-xl object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}

const sevMeta = {
  error: { icon: AlertOctagon, className: "border-destructive/30 bg-destructive/5", iconClass: "text-destructive", label: "Blocking" },
  warning: { icon: AlertTriangle, className: "border-warning/40 bg-warning/5", iconClass: "text-amber-600 dark:text-warning", label: "Warning" },
  info: { icon: Info, className: "border-primary/20 bg-primary/5", iconClass: "text-primary", label: "Note" },
};

export function ConstraintFlags({ it }: { it: Itinerary }) {
  const order = { error: 0, warning: 1, info: 2 };
  const issues = [...it.issues].sort((a, b) => order[a.severity] - order[b.severity]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Budget & constraint check</CardTitle>
        <CardDescription>Each flag names the rule and the exact line item it applies to.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {issues.length === 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/5 p-3 text-sm">
            <BadgeCheck className="size-4 text-success" />
            All budget and policy rules pass.
          </div>
        )}
        {issues.map((i) => {
          const m = sevMeta[i.severity];
          const Icon = m.icon;
          return (
            <div key={i.id} className={cn("flex gap-3 rounded-xl border p-3", m.className)}>
              <Icon className={cn("mt-0.5 size-4 shrink-0", m.iconClass)} />
              <div className="min-w-0 space-y-0.5 text-sm">
                <p className="font-medium">
                  <span className={cn("mr-1.5 text-[11px] font-semibold tracking-wide uppercase", m.iconClass)}>{m.label}</span>
                  {i.rule}
                </p>
                <p className="text-xs text-muted-foreground">
                  Line item: <span className="font-medium text-foreground">{i.lineItem}</span>
                </p>
                <p className="text-xs text-muted-foreground">{i.message}</p>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export function Rationale({ it }: { it: Itinerary }) {
  return (
    <Card className="border-primary/20 bg-gradient-to-br from-primary/[0.04] to-transparent">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          Rationale
        </CardTitle>
        <CardDescription>
          Generated from the data above. It never states a figure that isn&apos;t shown on this page.
          {it.edited && " Reflects reviewer edits."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm leading-relaxed">{it.rationale}</p>
      </CardContent>
    </Card>
  );
}
