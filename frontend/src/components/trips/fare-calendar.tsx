"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import * as api from "@/lib/api";
import type { FareCalendar as FareCalendarData } from "@/lib/api";
import { toIsoDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const shortInr = (n: number) => `₹${n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : Math.round(n)}`;

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * The cheapest flight fare on each day of a month (GET /fare-calendar), so the traveller can pick a
 * cheap day instead of an expensive one. The three cheapest days are marked.
 *
 * One way: one tap sets the departure. Round trip: the first tap sets the departure (white), then
 * the calendar shows the way back's fares and the second tap sets the return (lime); the days in
 * between are shaded.
 */
export function FareCalendar({
  token,
  origin,
  destination,
  value,
  onPick,
  roundTrip = false,
  returnValue = null,
  onPickReturn,
}: {
  token: string;
  origin: string;
  destination: string;
  value: string;
  onPick: (day: string) => void;
  roundTrip?: boolean;
  returnValue?: string | null;
  onPickReturn?: (day: string) => void;
}) {
  const [picking, setPicking] = useState<"depart" | "return">("depart");
  const back = roundTrip && picking === "return";
  // The way back's fares come from the reverse route.
  const [from, to] = back ? [destination, origin] : [origin, destination];
  const [month, setMonth] = useState(value.slice(0, 7));
  const key = `${from}|${to}|${month}`;
  const [result, setResult] = useState<{ key: string; data?: FareCalendarData; error?: string }>();
  const today = toIsoDate(new Date());
  const thisMonth = today.slice(0, 7);

  useEffect(() => {
    let live = true;
    api.getFareCalendar(token, from, to, month).then(
      (data) => live && setResult({ key, data }),
      (e) => live && setResult({ key, error: (e as Error).message })
    );
    return () => {
      live = false;
    };
  }, [token, from, to, month, key]);

  function pick(day: string) {
    if (!back) {
      onPick(day);
      if (roundTrip) setPicking("return"); // then ask for the way back
      return;
    }
    onPickReturn?.(day);
    setPicking("depart");
  }

  const data = result?.key === key ? result.data : undefined;
  const byDay = new Map((data?.days ?? []).map((d) => [d.date, d]));
  const prices = (data?.days ?? []).map((d) => d.price);
  const low = prices.length ? Math.min(...prices) : 0;
  const high = prices.length ? Math.max(...prices) : 0;
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const earliest = back ? value : today; // a return can't be before the departure

  return (
    <section aria-label="Cheapest days to fly" className="space-y-2 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <TrendingDown className="size-4 text-primary" />
            {back ? "Now pick your return date" : roundTrip ? "Pick your departure date" : "Cheapest days to fly"}
          </p>
          {roundTrip && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {back ? `Way back: ${to} prices.` : `Going: ${from} → ${to} prices.`} Step {back ? 2 : 1} of 2.
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Previous month" disabled={month <= thisMonth} onClick={() => setMonth((x) => shiftMonth(x, -1))}>
            <ChevronLeft />
          </Button>
          <span className="w-24 text-center text-sm tabular-nums">
            {first.toLocaleString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" })}
          </span>
          <Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => setMonth((x) => shiftMonth(x, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </div>
      {!result || result.key !== key ? (
        <p className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading fares…
        </p>
      ) : result.error || data?.notice || !data?.days.length ? (
        <p className="py-3 text-xs text-muted-foreground">{result.error ?? data?.notice ?? "No fares found for this month yet. Try the next month."}</p>
      ) : (
        <>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: lead }).map((_, i) => (
              <span key={`pad-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = `${month}-${String(i + 1).padStart(2, "0")}`;
              const fare = byDay.get(day);
              const tooEarly = back ? day <= earliest : day < earliest;
              const top = data.cheapest.includes(day);
              const level = fare && high > low ? (fare.price - low) / (high - low) : 0;
              const isDepart = day === value;
              const isReturn = roundTrip && day === returnValue;
              const between = roundTrip && !!returnValue && day > value && day < returnValue;
              return (
                <button
                  key={day}
                  type="button"
                  disabled={(tooEarly || !fare) && !isDepart && !isReturn}
                  onClick={() => pick(day)}
                  aria-pressed={isDepart || isReturn}
                  aria-label={`${day}${isDepart ? ", departure" : ""}${isReturn ? ", return" : ""}: ${fare ? `${Math.round(fare.price)} rupees${top ? ", one of the cheapest" : ""}` : "no fare"}`}
                  className={cn(
                    "flex flex-col items-center rounded-lg border px-0.5 py-1 text-xs transition-colors disabled:opacity-40",
                    isDepart
                      ? "border-white bg-white font-semibold text-black"
                      : isReturn
                        ? "border-lime-300 bg-lime-300 font-semibold text-black"
                        : between
                          ? "border-lime-300/30 bg-lime-300/10"
                          : top
                            ? "border-emerald-500/60 bg-success/10"
                            : "hover:border-foreground/30"
                  )}
                >
                  <span className="font-medium">{i + 1}</span>
                  <span
                    className={cn(
                      "tabular-nums",
                      isDepart || isReturn ? "text-black" : top ? "font-semibold text-emerald-700 dark:text-success" : level > 0.66 ? "text-destructive" : "text-muted-foreground"
                    )}
                  >
                    {fare ? shortInr(fare.price) : "–"}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            {roundTrip && (
              <>
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-white" />Departure</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-lime-300" />Return</span>
              </>
            )}
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm border border-emerald-500/60 bg-success/10" />3 cheapest days</span>
            {back && (
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => setPicking("depart")}>
                Change departure
              </button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Lowest one-way fare per person, {data.origin} → {data.destination}. {data.note}
          </p>
        </>
      )}
    </section>
  );
}
