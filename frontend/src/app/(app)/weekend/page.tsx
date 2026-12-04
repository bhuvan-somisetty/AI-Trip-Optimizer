"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Car, CalendarDays, Coffee, ExternalLink, Flag, Home, Loader2, LocateFixed, MapPinned, Moon, Route, Sun, Sunrise, Sunset, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented, Switch } from "@/components/ui/fields";
import { EmptyState, PageHeader } from "@/components/app/common";
import { AirportPicker } from "@/components/trips/airport-picker";
import type { MapMarker } from "@/components/destination/map-legend";
import * as api from "@/lib/api";
import type { WeekendPlan, WeekendRow } from "@/lib/api";
import { formatDate, toIsoDate } from "@/lib/format";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const PlacesMap = dynamic(() => import("@/components/destination/places-map"), {
  ssr: false,
  loading: () => <div className="h-[420px] animate-pulse rounded-xl border bg-muted" />,
});

const ROW_ICON: Record<WeekendRow["kind"], typeof Car> = { start: Flag, drive: Car, visit: MapPinned, meal: Coffee, note: Sunset, stay: Moon, end: Home };

function comingSaturday() {
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7));
  return toIsoDate(d);
}

type From = { kind: "place"; code: string } | { kind: "here"; lat: number; lon: number };

/**
 * Weekend planner (GET /weekend): from a city or the browser's location, what to cover in one or two
 * days, hour by hour, with km and drive time per leg, meals, sunrise and sunset, a map and a Google
 * Maps route. Any stop can be left out, and the plan is made again without it.
 */
export default function WeekendPage() {
  const s = useStore();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const [code, setCode] = useState("BLR");
  const [from, setFrom] = useState<From>({ kind: "place", code: "BLR" });
  const [days, setDays] = useState<1 | 2>(1);
  const [day, setDay] = useState(comingSaturday);
  const [sunrise, setSunrise] = useState(true);
  const [skip, setSkip] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const [plan, setPlan] = useState<WeekendPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  async function build(next: { from?: From; skip?: string[] } = {}) {
    if (!token) return;
    const f = next.from ?? from;
    const sk = next.skip ?? skip;
    setLoading(true);
    setError(null);
    try {
      setPlan(
        await api.getWeekendPlan(token, {
          ...(f.kind === "here" ? { lat: f.lat, lon: f.lon } : { place: f.code }),
          days,
          day,
          sunrise,
          skip: sk,
          to: to || undefined,
        })
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError("This browser can't share its location.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const f: From = { kind: "here", lat: pos.coords.latitude, lon: pos.coords.longitude };
        setFrom(f);
        setSkip([]);
        void build({ from: f, skip: [] });
      },
      (err) => {
        setLocating(false);
        setError(err.code === err.PERMISSION_DENIED ? "Location permission was denied. Pick your city instead." : "Couldn't get your location. Pick your city instead.");
      },
      { enableHighAccuracy: false, timeout: 15000 }
    );
  }

  function remove(id: string) {
    const sk = [...skip, id];
    setSkip(sk);
    void build({ skip: sk });
  }

  if (!token) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title="Weekend planner" />
        <EmptyState icon={Route} title="Sign in to the server to plan a weekend" />
      </div>
    );
  }

  const markers: MapMarker[] = plan
    ? [
        { id: "start", name: `Start: ${plan.start.name}`, latitude: plan.start.latitude, longitude: plan.start.longitude, kind: "me" },
        ...plan.days.flatMap((d) => d.stops.map((p) => ({ id: p.id, name: `Day ${d.day}: ${p.name}`, latitude: p.latitude, longitude: p.longitude, kind: "explore" as const }))),
      ]
    : [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <PageHeader
        eyebrow="Weekend trips"
        title="Weekend planner"
        description="Tell us where you are. We plan what to cover on a Saturday, or Saturday and Sunday: famous places, hills, forts, temples and waterfalls, hour by hour, with kilometres, drive time and meal stops."
        actions={
          <Link href="/packages?category=weekend" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Weekend packages
          </Link>
        }
      />

      <Card>
        <CardContent className="grid gap-4 md:grid-cols-[1.4fr_auto_auto_auto] md:items-end">
          <div className="space-y-2">
            <Label htmlFor="wk-from">Starting from</Label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <AirportPicker
                  id="wk-from"
                  value={from.kind === "place" ? code : ""}
                  onChange={(c) => {
                    setCode(c);
                    setFrom({ kind: "place", code: c });
                    setSkip([]);
                  }}
                />
              </div>
              <Button variant={from.kind === "here" ? "secondary" : "outline"} size="lg" onClick={useMyLocation} disabled={locating}>
                {locating ? <Loader2 className="animate-spin" /> : <LocateFixed />}
                {from.kind === "here" ? "Using my location" : "Use my location"}
              </Button>
            </div>
          </div>
          <div className="space-y-2 md:col-span-4">
            <Label htmlFor="wk-to">Where to? (optional: leave empty and we pick the best places around you)</Label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <AirportPicker
                  id="wk-to"
                  value={to}
                  onChange={(c) => {
                    setTo(c);
                    setSkip([]);
                  }}
                />
              </div>
              {to && (
                <Button variant="ghost" size="lg" onClick={() => setTo("")}>
                  Clear
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Days</Label>
            <Segmented value={days} onChange={(v) => setDays(v as 1 | 2)} options={[{ value: 1, label: "1 day" }, { value: 2, label: "Sat + Sun" }]} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="wk-day">Date</Label>
            <Input id="wk-day" type="date" min={toIsoDate(new Date())} value={day} onChange={(e) => setDay(e.target.value)} className="w-40" />
          </div>
          <div className="flex items-center gap-2 pb-1.5">
            <Switch checked={sunrise} onCheckedChange={setSunrise} aria-label="Start at sunrise" />
            <span className="text-sm">Sunrise start</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 md:col-span-4">
            <Button size="lg" onClick={() => void build()} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : <Route />}
              Plan my {days === 1 ? "day" : "weekend"}
            </Button>
            {skip.length > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-primary hover:underline"
                onClick={() => {
                  setSkip([]);
                  void build({ skip: [] });
                }}
              >
                Bring back {skip.length} removed stop{skip.length > 1 ? "s" : ""}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive md:col-span-4">
              {error}
            </p>
          )}
        </CardContent>
      </Card>

      <div aria-live="polite" aria-busy={loading}>
        {loading && !plan && (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Finding famous places around you…
          </div>
        )}
        {plan && !plan.days.length && <EmptyState icon={Route} title="No plan for this start" description={plan.notice ?? "Try a bigger city nearby."} />}
        {plan && plan.days.length > 0 && (
          <div className={cn("space-y-6", loading && "opacity-60")}>
            {plan.days.map((d) => (
              <Card key={d.day}>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <CalendarDays className="size-4 text-primary" />
                      {plan.days.length > 1 ? `Day ${d.day}: ` : ""}
                      {formatDate(d.date, { weekday: "long", day: "numeric", month: "short" })}
                    </CardTitle>
                    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1"><Sunrise className="size-3.5" />Sunrise {d.sunrise}</span>
                      <span className="flex items-center gap-1"><Sun className="size-3.5" />Sunset {d.sunset}</span>
                      <span className="flex items-center gap-1"><Car className="size-3.5" />About {d.total_km} km driving</span>
                      <span>{d.stops.length} stops</span>
                    </p>
                  </div>
                  <a href={d.maps_url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Route in Google Maps
                    <ExternalLink />
                  </a>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th scope="col" className="w-36 py-2 font-medium">Time</th>
                        <th scope="col" className="py-2 font-medium">Plan</th>
                        <th scope="col" className="py-2 font-medium">Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.rows.map((r, i) => {
                        const Icon = ROW_ICON[r.kind] ?? MapPinned;
                        return (
                          <tr key={`${r.kind}-${i}`} className={cn("border-b align-top last:border-0", r.kind === "visit" && "bg-primary/[0.03]")}>
                            <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums">
                              {r.time}
                              {r.end && r.end !== r.time && <span className="text-muted-foreground">–{r.end}</span>}
                            </td>
                            <td className="py-2.5 pr-3">
                              <span className="flex items-center gap-2">
                                <Icon className={cn("size-4 shrink-0", r.kind === "visit" ? "text-primary" : "text-muted-foreground")} />
                                {r.place?.wikipedia ? (
                                  <a href={r.place.wikipedia} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                                    {r.title}
                                  </a>
                                ) : (
                                  <span className={cn(r.kind === "visit" && "font-medium")}>{r.title}</span>
                                )}
                                {r.category && <span className="rounded bg-muted px-1.5 text-[11px] text-muted-foreground">{r.category}</span>}
                              </span>
                            </td>
                            <td className="py-2.5 text-muted-foreground">
                              <span className="flex items-start justify-between gap-2">
                                <span>{r.notes}</span>
                                {r.kind === "visit" && r.place && (
                                  <button
                                    type="button"
                                    onClick={() => remove(r.place!.id)}
                                    className="flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-xs text-destructive hover:bg-destructive/10"
                                    aria-label={`Remove ${r.title} and plan again`}
                                  >
                                    <X className="size-3.5" />
                                    Remove
                                  </button>
                                )}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            ))}

            <Card>
              <CardContent className="space-y-3">
                <PlacesMap markers={markers} centre={{ latitude: plan.start.latitude, longitude: plan.start.longitude }} />
                <p className="text-xs text-muted-foreground">
                  {plan.estimate_note} {plan.source}. Check opening times and weather before you leave.
                </p>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
