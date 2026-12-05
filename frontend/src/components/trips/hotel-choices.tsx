"use client";

import { useState } from "react";
import { Check, Loader2, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Hotel, Itinerary } from "@/lib/types";
import { formatInr } from "@/lib/format";
import { cn } from "@/lib/utils";

const FIRST = 6;

/**
 * Every hotel the run found, as cards to choose from: the ones that meet the trip's preferences
 * first (cheapest first), then the rest with the reason they were left out. Choosing one swaps it
 * into the itinerary (the same edit as the Trade-off Ledger).
 */
export function HotelChoices({ it, editable, onChoose }: { it: Itinerary; editable: boolean; onChoose: (optionId: string, name: string) => Promise<void> }) {
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const options = it.hotelOptions ?? [];
  if (options.length < 2) return null;
  const ledger = new Map(it.ledger.filter((e) => e.kind === "stay").map((e) => [e.optionId, e]));
  const fits = (h: Hotel) => ledger.get(h.id)?.feasible !== false;
  const sorted = [...options].sort((a, b) => Number(fits(b)) - Number(fits(a)) || a.pricePerNight - b.pricePerNight);
  const shown = all ? sorted : sorted.slice(0, FIRST);
  const matching = options.filter(fits).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Choose your hotel</CardTitle>
        <CardDescription>
          {options.length} hotels found, {matching} meet your preferences. Pick the one you like; totals update straight away.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((h) => {
            const current = it.stay?.id === h.id;
            const entry = ledger.get(h.id);
            const photo = h.images?.find((img) => img.thumbnail || img.original);
            return (
              <div key={h.id} className={cn("overflow-hidden rounded-xl border", current && "border-primary ring-2 ring-primary/25")}>
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- Google's photo hosts vary
                  <img src={photo.thumbnail ?? photo.original} alt={h.name} loading="lazy" className="aspect-[16/9] w-full object-cover" />
                ) : (
                  <div className="aspect-[16/9] w-full bg-muted" />
                )}
                <div className="space-y-1.5 p-3">
                  <p className="leading-snug font-medium">{h.name}</p>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {!!h.stars && (
                      <span className="flex items-center gap-0.5 text-amber-500">
                        {h.stars}
                        <Star className="size-3 fill-current" />
                      </span>
                    )}
                    {h.rating !== undefined && <span className="rounded bg-success/15 px-1 font-semibold text-emerald-700 dark:text-success">{h.rating} / 5</span>}
                    {fits(h) ? (
                      <Badge variant="outline" className="font-normal text-emerald-700 dark:text-success">Meets your preferences</Badge>
                    ) : (
                      <Badge variant="outline" className="font-normal text-muted-foreground" title={entry?.detail}>
                        {entry?.detail ? entry.detail.slice(0, 40) : "Outside your preferences"}
                      </Badge>
                    )}
                  </div>
                  {h.amenities.length > 0 && <p className="line-clamp-1 text-xs text-muted-foreground">{h.amenities.slice(0, 4).join(" · ")}</p>}
                  <div className="flex items-end justify-between gap-2 pt-1">
                    <p>
                      <span className="font-semibold tabular-nums">{formatInr(h.pricePerNight)}</span>
                      <span className="text-xs text-muted-foreground"> / night · {formatInr(h.pricePerNight * it.nights)} total</span>
                    </p>
                    {current ? (
                      <span className="flex items-center gap-1 text-xs font-medium text-primary">
                        <Check className="size-3.5" />
                        Your hotel
                      </span>
                    ) : (
                      editable && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={async () => {
                            setBusy(h.id);
                            try {
                              await onChoose(h.id, h.name);
                            } finally {
                              setBusy(null);
                            }
                          }}
                        >
                          {busy === h.id && <Loader2 className="animate-spin" />}
                          Choose
                        </Button>
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {sorted.length > FIRST && (
          <Button variant="ghost" size="sm" onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `Show all ${sorted.length} hotels`}
          </Button>
        )}
        {!editable && <p className="text-xs text-muted-foreground">This trip can&apos;t be changed in its current state.</p>}
      </CardContent>
    </Card>
  );
}
