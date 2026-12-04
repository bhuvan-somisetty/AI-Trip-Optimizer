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
 * cheap day instead of an expensive one. The three cheapest days are marked; clicking a day sets it.
 */
export function FareCalendar({ token, origin, destination, value, onPick }: { token: string; origin: string; destination: string; value: string; onPick: (day: string) => void }) {
  const [month, setMonth] = useState(value.slice(0, 7));
  const key = `${origin}|${destination}|${month}`;
  const [result, setResult] = useState<{ key: string; data?: FareCalendarData; error?: string }>();
  const today = toIsoDate(new Date());
  const thisMonth = today.slice(0, 7);

  useEffect(() => {
    let live = true;
    api.getFareCalendar(token, origin, destination, month).then(
      (data) => live && setResult({ key, data }),
      (e) => live && setResult({ key, error: (e as Error).message })
    );
    return () => {
      live = false;
    };
  }, [token, origin, destination, month, key]);

  const data = result?.key === key ? result.data : undefined;
  const byDay = new Map((data?.days ?? []).map((d) => [d.date, d]));
  const prices = (data?.days ?? []).map((d) => d.price);
  const low = prices.length ? Math.min(...prices) : 0;
  const high = prices.length ? Math.max(...prices) : 0;
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first

  return (
    <section aria-label="Cheapest days to fly" className="space-y-2 rounded-xl border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <TrendingDown className="size-4 text-primary" />
          Cheapest days to fly
        </p>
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
              const past = day < today;
              const top = data.cheapest.includes(day);
              const level = fare && high > low ? (fare.price - low) / (high - low) : 0;
              return (
                <button
                  key={day}
                  type="button"
                  disabled={past || !fare}
                  onClick={() => onPick(day)}
                  aria-pressed={value === day}
                  aria-label={fare ? `${day}: ${Math.round(fare.price)} rupees${top ? ", one of the cheapest" : ""}` : `${day}: no fare`}
                  className={cn(
                    "flex flex-col items-center rounded-lg border px-0.5 py-1 text-xs transition-colors disabled:opacity-40",
                    value === day ? "border-primary bg-primary/10 ring-2 ring-primary/30" : "hover:border-foreground/30",
                    top && value !== day && "border-emerald-500/60 bg-success/10"
                  )}
                >
                  <span className="font-medium">{i + 1}</span>
                  <span className={cn("tabular-nums", top ? "font-semibold text-emerald-700 dark:text-success" : level > 0.66 ? "text-destructive" : "text-muted-foreground")}>
                    {fare ? shortInr(fare.price) : "–"}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Green: the 3 cheapest days. Lowest one-way fare per person, {data.origin} → {data.destination}. {data.note}
          </p>
        </>
      )}
    </section>
  );
}
