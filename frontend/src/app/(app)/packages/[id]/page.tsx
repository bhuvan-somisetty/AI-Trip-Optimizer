"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BedDouble, Bus, CalendarDays, Check, Info, Loader2, MapPin, MapPinned, Navigation, Sparkles, Ticket, Utensils, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/fields";
import { EmptyState } from "@/components/app/common";
import { SaveButton } from "@/components/app/save-button";
import { PackagePhoto, categoryLabel, travelTypeLabel } from "@/components/packages/package-card";
import { BookingPanel } from "@/components/packages/booking-panel";
import * as api from "@/lib/api";
import type { TravelPackage } from "@/lib/api";
import { formatInr, toIsoDate } from "@/lib/format";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** One package (GET /packages/{id}): photo, price, day-by-day plan, what's included, and an enquiry form. */
export default function PackagePage() {
  const { id } = useParams<{ id: string }>();
  const s = useStore();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const [result, setResult] = useState<{ id: string; p?: TravelPackage; error?: string }>();

  useEffect(() => {
    if (!token || !id) return;
    let live = true;
    api.getPackage(token, id).then(
      (p) => live && setResult({ id, p }),
      (e) => live && setResult({ id, error: (e as Error).message })
    );
    return () => {
      live = false;
    };
  }, [token, id]);

  const back = (
    <Link href="/packages" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" />
      All packages
    </Link>
  );
  if (!token) return <EmptyState icon={MapPinned} title="Sign in to the server to see packages" />;
  if (result?.id !== id) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground" aria-live="polite">
        <Loader2 className="size-4 animate-spin" />
        Loading package…
      </div>
    );
  }
  if (!result.p) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        {back}
        <EmptyState icon={MapPinned} title="Package not found" description={result.error} />
      </div>
    );
  }
  const p = result.p;
  const included: { label: string; icon: typeof BedDouble; items: string[] }[] = [
    { label: "Activities you can change", icon: Ticket, items: p.features.filter((f) => f.included).map((f) => f.name) },
    { label: "Stay", icon: BedDouble, items: p.inclusions.stay },
    { label: "Transport", icon: Bus, items: p.inclusions.transport },
    { label: "Meals", icon: Utensils, items: p.inclusions.meals },
    { label: "Activities", icon: Ticket, items: p.inclusions.activities },
  ].filter((g) => g.items.length);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      {back}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <div className="relative overflow-hidden rounded-2xl border">
            <PackagePhoto p={p} className="aspect-[16/8]" />
            {p.image_url?.includes("wikimedia.org") && <span className="absolute right-2 bottom-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">Photo: Wikipedia</span>}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">{categoryLabel[p.category]}</Badge>
              {p.travel_types.map((t) => (
                <Badge key={t} variant="outline" className="font-normal">
                  {travelTypeLabel[t]}
                </Badge>
              ))}
              {p.status !== "APPROVED" && <Badge variant="outline" className="border-warning/50 text-amber-700 dark:text-warning">{p.status}</Badge>}
            </div>
            <h1 className="text-3xl font-normal tracking-tight sm:text-4xl">{p.title}</h1>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="size-4 shrink-0" />
              {p.destination} · {p.region}
            </p>
            <p className="max-w-3xl text-sm">{p.summary}</p>
          </div>

          {p.starting_points.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Navigation className="size-4 text-primary" />
                  Where you join and leave
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {p.start_city && <p className="text-sm text-muted-foreground">The tour itself starts in {p.start_city}{p.best_season ? `. Best time: ${p.best_season}` : ""}.</p>}
                <div className="grid gap-3 md:grid-cols-2">
                  {p.starting_points.map((sp) => (
                    <div key={sp.label} className="space-y-1.5 rounded-xl border p-3 text-sm">
                      <p className="flex justify-between gap-2 font-medium">
                        {sp.label}
                        <span className="tabular-nums">{formatInr(sp.price)}</span>
                      </p>
                      {sp.includes && <p className="text-xs text-muted-foreground">{sp.includes}</p>}
                      <p className="flex gap-1.5 text-xs">
                        <span className="w-12 shrink-0 font-semibold text-emerald-700 dark:text-success">Pickup</span>
                        {sp.pickup}
                      </p>
                      <p className="flex gap-1.5 text-xs">
                        <span className="w-12 shrink-0 font-semibold text-primary">Drop</span>
                        {sp.drop}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {p.highlights.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="size-4 text-primary" />
                  Highlights
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {p.highlights.map((h) => (
                    <li key={h} className="flex gap-2 text-sm">
                      <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                      {h}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {p.itinerary.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarDays className="size-4 text-primary" />
                  Day by day
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="relative space-y-4 border-l border-border pl-5">
                  {p.itinerary.map((d) => (
                    <li key={d.day} className="relative">
                      <span className="absolute top-0.5 -left-[27px] flex size-3.5 items-center justify-center rounded-full border-2 border-primary bg-background" />
                      <p className="text-xs font-semibold tracking-wide text-primary uppercase">Day {d.day}</p>
                      <p className="font-medium">{d.title}</p>
                      {d.detail && <p className="text-sm text-muted-foreground">{d.detail}</p>}
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}

          {p.itinerary.length === 0 && p.source_url && (
            <p className="rounded-xl border p-3 text-sm">
              The day-by-day plan, dates and room-sharing prices are on the operator&apos;s page:{" "}
              <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">
                open the listing
              </a>
              .
            </p>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">What&apos;s included</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {included.length === 0 && <p className="text-sm text-muted-foreground">Not listed. Ask the agency in your enquiry.</p>}
                {included.map((g) => (
                  <div key={g.label}>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <g.icon className="size-3.5" />
                      {g.label}
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {g.items.map((i) => (
                        <li key={i} className="flex gap-1.5 text-sm">
                          <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-success" />
                          {i}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Not included</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-0.5">
                  {p.exclusions.map((x) => (
                    <li key={x} className="flex gap-1.5 text-sm">
                      <X className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                      {x}
                    </li>
                  ))}
                  {!p.exclusions.length && <li className="text-sm text-muted-foreground">Not listed.</li>}
                </ul>
                {p.extra_costs && (
                  <p className="flex gap-1.5 rounded-lg bg-warning/10 p-2.5 text-xs">
                    <Info className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-warning" />
                    {p.extra_costs}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <BookingPanel p={p} token={token} name={s.session?.name ?? ""} email={s.session?.email ?? ""} />
          {p.place_code && (
            <Link href={`/destinations/${p.place_code}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}>
              <MapPinned />
              More about {p.destination.split(",")[0]}
            </Link>
          )}
        </aside>
      </div>

    </div>
  );
}
