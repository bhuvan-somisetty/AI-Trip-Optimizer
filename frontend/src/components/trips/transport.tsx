"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bus, ExternalLink, Loader2, Plane, RefreshCw, Ship, Sparkles, TrainFront, Wallet } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/app/common";
import * as api from "@/lib/api";
import type { GroundOptionResponse, TransportAccess, TransportResponse } from "@/lib/api";
import { formatDate, formatDuration, formatInr } from "@/lib/format";
import { cityName, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ClassFares } from "@/components/journeys/class-fares";
import { ReachRoutes } from "@/components/trips/reach-plan";

type TripRoute = { from: string; to: string; date: string; back?: string | null };

function searchHref(r: TripRoute, mode: "all" | "cheaper") {
  const params = new URLSearchParams({ from: r.from, to: r.to, date: r.date, mode });
  if (r.back) params.set("return", r.back);
  return `/search?${params}`;
}

/**
 * Flight, trains, buses and ferries for the trip's outbound day, side by side (GET /trips/{id}/transport),
 * with links to the full search: every option by budget, and cheaper flights through other cities.
 * A fare is shown only when the API has one; otherwise its label ("Not available"). Nothing here
 * changes the trip's prices, budget check or Trade-off Ledger.
 */
export function TransportTab({ tripId, search }: { tripId: string; search?: TripRoute }) {
  const token = useStore().session?.token;
  const [attempt, setAttempt] = useState(0);
  // Going (the first day) or coming back (the last day); the way back is only searched when opened.
  const [direction, setDirection] = useState<"out" | "back">("out");
  const roundTrip = !!search?.back;
  const key = `${tripId}:${direction}:${attempt}`;
  const [result, setResult] = useState<{ key: string; data?: TransportResponse; error?: string }>();

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.getTransport(token, tripId, direction).then(
      (data) => live && setResult({ key, data }),
      (e) => live && setResult({ key, error: (e as Error).message })
    );
    return () => {
      live = false;
    };
  }, [token, tripId, key, direction]);

  const switcher = roundTrip && (
    <div role="group" aria-label="Which way" className="flex gap-2">
      {([["out", "Going"], ["back", "Coming back"]] as const).map(([value, label]) => (
        <Button key={value} size="lg" variant={direction === value ? "default" : "outline"} aria-pressed={direction === value} onClick={() => setDirection(value)}>
          {label}
        </Button>
      ))}
    </div>
  );

  if (!token) {
    return (
      <Card>
        <EmptyState icon={TrainFront} title="Transport needs the server" description="Train, bus and ferry schedules come from the API. Sign in with your account to see them." />
      </Card>
    );
  }
  if (result?.key !== key) {
    return (
      <div className="space-y-4">
      {switcher}
      <Card>
        <EmptyState icon={Loader2} className="[&_svg]:animate-spin" title="Looking up flights, trains, buses and ferries…" description={`Searching schedules for the trip's ${direction === "back" ? "last" : "first"} day, morning to night.`} />
      </Card>
      </div>
    );
  }
  if (result.error || !result.data) {
    return (
      <Card>
        <EmptyState
          icon={TrainFront}
          title="Couldn't load transport"
          description={result.error}
          action={
            <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw />
              Try again
            </Button>
          }
        />
      </Card>
    );
  }

  const x = result.data;
  const ferries = x.ferries ?? [];
  return (
    <div className="space-y-6">
      {switcher}
      <Card>
        <CardHeader>
          <CardTitle>
            {cityName(x.origin)} to {cityName(x.destination)} on {formatDate(x.date, { weekday: "short", day: "numeric", month: "short" })}
          </CardTitle>
          <CardDescription>
            The cheapest of each way to travel (the fastest when no fare is published), the same as Compare every way, and the one to take.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {x.budget_pick && <BudgetPick pick={x.budget_pick} />}
          {x.recommended && !x.budget_pick?.mode && (
            <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/[0.07] p-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <Sparkles className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">Recommended: {x.recommended.mode.toLowerCase()}</p>
                <p className="text-xs text-muted-foreground">{x.recommended.reason}.</p>
              </div>
            </div>
          )}
          {x.comparison.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mode</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead>Departs</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead className="text-right">Fare</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {x.comparison.map((row) => (
                  <TableRow key={row.mode} className={cn((x.budget_pick?.mode ?? x.recommended?.mode) === row.mode && "bg-primary/[0.05]")}>
                    <TableCell>
                      <span className="flex items-center gap-2 font-medium">
                        <ModeIcon mode={row.mode} />
                        {row.mode === "Flight" ? "Flight" : `Fastest ${row.mode.toLowerCase()}`}
                        {(x.budget_pick?.mode ?? x.recommended?.mode) === row.mode && (
                          <Badge className="ml-1">{x.budget_pick?.mode ? "Best for your budget" : "Recommended"}</Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell>{row.service ?? "-"}</TableCell>
                    <TableCell className="tabular-nums">{row.departs ?? "-"}</TableCell>
                    <TableCell className="tabular-nums">{row.duration_minutes !== null ? formatDuration(row.duration_minutes) : "-"}</TableCell>
                    <TableCell className="text-right">
                      <Fare fare={row.fare} currency={row.currency} label={row.fare_label} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to compare for this trip yet.</p>
          )}
          {x.flight && <p className="text-xs text-muted-foreground">Flight: {x.flight.data_label === "Live" ? "live fare" : "cached fare"}{x.flight.source ? ` from ${x.flight.source}` : ""}.</p>}
          {x.notice && <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">{x.notice}</p>}
          {x.access && (x.access.origin?.station !== undefined || x.access.destination?.station !== undefined) && (
            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              {[x.access.origin, x.access.destination].map((a, i) => a && <Reach key={i} end={i ? "Arrive at" : "Leave from"} access={a} />)}
            </div>
          )}
          {!!x.routes?.length && (
            <ReachRoutes
              routes={x.routes}
              to={cityName(x.destination)}
              best={x.budget_pick?.mode ? (x.budget_pick.mode.toLowerCase() as "flight" | "train" | "bus") : undefined}
            />
          )}
          {x.last_leg && <LastLeg leg={x.last_leg} />}
          {search && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Link href={searchHref(search, "all")} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Compare all by budget
              </Link>
              <Link href={searchHref(search, "cheaper")} className={cn(buttonVariants({ size: "sm" }))}>
                <Sparkles />
                Cheaper flights through other cities
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      <FlightList flights={x.flights ?? []} />
      <OptionList icon={TrainFront} title="Trains" options={x.trains} />
      <OptionList icon={Bus} title="Buses" options={x.buses} />
      <OptionList icon={Ship} title="Ferries" options={ferries} />
    </div>
  );
}

function OptionList({ icon: Icon, title, options }: { icon: typeof Bus; title: string; options: GroundOptionResponse[] }) {
  if (!options.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-primary" />
          {title}
          <span className="text-sm font-normal text-muted-foreground">({options.length})</span>
        </CardTitle>
        <CardDescription>
          Schedules from Google Maps. <Badge variant="outline" className="ml-1 font-normal">{options[0].data_label}</Badge>
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <ul className="divide-y">
          {options.map((o) => (
            <li key={o.id} className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <p className="font-medium">{o.service ?? "Unnamed service"}</p>
                <p className="text-xs text-muted-foreground">
                  {[o.operator, o.distance_km !== null ? `${o.distance_km} km` : null, o.changes > 0 ? `${o.changes} change${o.changes > 1 ? "s" : ""}` : "Direct"]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-sm tabular-nums">
                  {stopLabel(o.from, o.departs)} → {stopLabel(o.to, o.arrives)}
                  {o.duration_minutes !== null && <span className="text-muted-foreground">, {formatDuration(o.duration_minutes)}</span>}
                </p>
                {o.changes > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {o.legs.map((l) => `${l.service ?? "Leg"} ${l.from.name ?? ""} to ${l.to.name ?? ""}`.trim()).join("; ")}
                  </p>
                )}
                {o.kind === "train" && <ClassFares fares={o.class_fares} label={o.class_fares_label} note={o.class_fares_note} />}
              </div>
              <div className="shrink-0 space-y-1 sm:text-right">
                <Fare fare={o.fare} currency={o.currency} label={o.fare_label} />
                {o.link && (
                  <a href={o.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                    {o.link_label ?? "Provider site"} <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const km = (n: number) => (n < 1 ? "under 1 km" : `${n} km`);

/** How one end of the trip is reached: its airport (or the nearest one), railway station and bus station. */
function Reach({ end, access }: { end: string; access: TransportAccess }) {
  const own = (m: "flight" | "train" | "bus") => access.serves.includes(m);
  const rows = [
    { m: "flight" as const, icon: Plane, text: `${own("flight") ? "" : "Nearest airport: "}${access.airport.code}${access.airport.name ? ` (${access.airport.name})` : ""}, ${km(access.airport.km)}` },
    access.station && { m: "train" as const, icon: TrainFront, text: `${access.station.name}${access.station.code ? ` (${access.station.code})` : ""}, ${km(access.station.km)}` },
    access.bus_station && { m: "bus" as const, icon: Bus, text: `${access.bus_station.name}, ${km(access.bus_station.km)}` },
  ].filter(Boolean) as { m: "flight" | "train" | "bus"; icon: typeof Plane; text: string }[];
  return (
    <div className="rounded-xl border p-3">
      <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{end}</p>
      <p className="mt-0.5 font-medium">{access.name}{access.state ? `, ${access.state}` : ""}</p>
      <ul className="mt-2 space-y-1">
        {rows.map(({ m, icon: Icon, text }) => (
          <li key={m} className={cn("flex items-start gap-2 text-xs", own(m) ? "text-foreground/85" : "text-muted-foreground")}>
            <Icon className={cn("mt-0.5 size-3.5 shrink-0", own(m) && "text-primary")} />
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The way of travel that suits the budget, highlighted: what is left after the hotel and what fits. */
function BudgetPick({ pick }: { pick: NonNullable<TransportResponse["budget_pick"]> }) {
  if (!pick.mode || pick.cost === null) {
    return (
      <div role="note" aria-label="Your budget" className="flex items-start gap-3 rounded-2xl border border-dashed p-4">
        <Wallet className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{pick.message}</p>
      </div>
    );
  }
  return (
    <div
      role="note"
      aria-label="Best for your budget"
      className={cn(
        "relative overflow-hidden rounded-2xl border-2 p-4",
        pick.fits ? "border-primary/60 bg-gradient-to-br from-primary/[0.14] to-primary/[0.03]" : "border-warning/50 bg-warning/10"
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", pick.fits ? "bg-primary text-primary-foreground" : "bg-warning/25 text-amber-700 dark:text-warning")}>
          <Wallet className="size-5" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">{pick.fits ? "Best for your budget" : "Over budget"}</p>
          <p className="text-base font-semibold">
            {pick.fits ? `Take the ${pick.mode.toLowerCase()}` : `Cheapest: the ${pick.mode.toLowerCase()}`} · {formatInr(pick.cost)}
          </p>
          <p className="text-sm text-muted-foreground">{pick.message}</p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {pick.options.map((o) => (
              <span
                key={o.mode}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs",
                  o.fits ? "bg-success/12 text-success" : "bg-destructive/10 text-destructive"
                )}
              >
                {o.mode} {formatInr(o.cost)} · {o.fits ? "fits" : "over"}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The last stretch for a town without an airport: real buses and trains from the airport's city. */
function LastLeg({ leg }: { leg: NonNullable<TransportResponse["last_leg"]> }) {
  return (
    <div className="rounded-xl border p-3">
      <p className="text-sm font-semibold">
        Last stretch: {leg.from_name} to {leg.to_name} ({leg.km} km)
      </p>
      <p className="text-xs text-muted-foreground">After the flight lands at {leg.from}, on the trip&apos;s first day (Google Maps).</p>
      {leg.options.length ? (
        <ul className="mt-2 space-y-1.5">
          {leg.options.map((o) => (
            <li key={o.id} className="flex items-center gap-2 text-xs">
              {o.kind === "train" ? <TrainFront className="size-3.5 text-primary" /> : <Bus className="size-3.5 text-primary" />}
              <span className="font-medium">{o.service ?? (o.kind === "train" ? "Train" : "Bus")}</span>
              <span className="text-muted-foreground">
                {o.departs ?? "-"} to {o.arrives ?? "-"}
                {o.duration_minutes !== null && `, ${formatDuration(o.duration_minutes)}`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">{leg.notice}</p>
      )}
    </div>
  );
}

function ModeIcon({ mode }: { mode: string }) {
  const Icon = mode === "Flight" ? Plane : mode === "Train" ? TrainFront : mode === "Ferry" ? Ship : Bus;
  return <Icon className="size-4 text-muted-foreground" />;
}

/** The fare and where it came from, or only the label ("Not available") when there is no fare. */
function Fare({ fare, currency, label }: { fare: number | null; currency: string | null; label: string }) {
  if (fare === null) return <span className="text-sm text-muted-foreground">{label}</span>;
  return (
    <span className="inline-flex flex-col items-end">
      <span className="font-semibold tabular-nums">{!currency || currency === "INR" ? formatInr(fare) : `${currency} ${fare.toLocaleString("en-IN")}`}</span>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </span>
  );
}

/** "NDLS 6:40 AM", from the station code (or name) and the time Google gave. */
function stopLabel(stop: api.TransportStop, fallbackTime: string | null) {
  return [stop.code || stop.name, stop.time ?? fallbackTime].filter(Boolean).join(" ") || "-";
}

function FlightList({ flights }: { flights: api.TransportFlight[] }) {
  if (!flights.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plane className="size-4 text-primary" />
          Flights
          <span className="text-sm font-normal text-muted-foreground">({flights.length})</span>
        </CardTitle>
        <CardDescription>Every flight found that day, cheapest first. Fares per person.</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <ul className="divide-y">
          {flights.map((f, i) => (
            <li key={f.id ?? i} className="flex items-center justify-between gap-3 px-6 py-3">
              <div className="min-w-0">
                <p className="font-medium">{f.service ?? "Flight"}</p>
                <p className="text-xs text-muted-foreground">
                  {[f.departs, f.arrives].filter(Boolean).join(" → ")}
                  {f.duration_minutes !== null && ` · ${Math.floor(f.duration_minutes / 60)} h ${f.duration_minutes % 60} min`}
                  {f.stops !== null && ` · ${f.stops ? `${f.stops} stop${f.stops > 1 ? "s" : ""}` : "non-stop"}`}
                  {f.cabin_class && ` · ${f.cabin_class.replace("_", " ")}`}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums">{f.fare !== null ? formatInr(f.fare) : "Not available"}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
