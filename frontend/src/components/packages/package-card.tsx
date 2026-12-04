"use client";

import Link from "next/link";
import { Clock, MapPin, Mountain, Plus, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SaveButton } from "@/components/app/save-button";
import type { PackageCategory, TravelPackage, TravelType } from "@/lib/api";
import { formatInr } from "@/lib/format";
import { cn } from "@/lib/utils";

export const categoryLabel: Record<PackageCategory, string> = {
  pilgrimage: "Pilgrimage",
  beach: "Beach",
  hills: "Hill station",
  trek: "Trek",
  adventure: "Adventure",
  backwaters: "Backwaters",
  heritage: "Heritage",
  wildlife: "Wildlife",
  weekend: "Weekend trip",
};

export const travelTypeLabel: Record<TravelType, string> = { solo: "Solo", couple: "Couples", family: "Family", friends: "Friends", group: "Groups" };

export const durationLabel = (p: Pick<TravelPackage, "duration_days" | "nights">) =>
  `${p.duration_days} day${p.duration_days > 1 ? "s" : ""}${p.nights ? ` · ${p.nights} night${p.nights > 1 ? "s" : ""}` : ""}`;

/** The best group discount for this many people, as a percent (0 when none applies). */
export function groupDiscount(p: Pick<TravelPackage, "group_discounts">, people: number) {
  return p.group_discounts.filter((g) => people >= g.min_people).reduce((best, g) => Math.max(best, g.percent), 0);
}

/** What a saved package keeps, so My Saved can show it without fetching it again. */
export function savedPackage(p: TravelPackage) {
  return {
    kind: "package" as const,
    ref: p.id,
    title: p.title,
    subtitle: `${durationLabel(p)} · from ${formatInr(p.price)} per person`,
    link: `/packages/${p.id}`,
    data: { image: p.image_url, category: p.category, price: p.price, region: p.region },
  };
}

export function PackagePhoto({ p, className }: { p: Pick<TravelPackage, "image_url" | "title">; className?: string }) {
  return p.image_url ? (
    // eslint-disable-next-line @next/next/no-img-element -- Wikimedia and agency hosts vary
    <img src={p.image_url} alt={p.title} loading="lazy" className={cn("w-full object-cover", className)} />
  ) : (
    <div className={cn("flex w-full items-center justify-center bg-gradient-to-br from-primary/25 to-muted", className)}>
      <Mountain className="size-10 text-primary/50" />
    </div>
  );
}

export function PackageCard({
  p,
  reasons,
  comparing,
  onCompare,
}: {
  p: TravelPackage;
  /** why it was recommended, from GET /packages/recommended */
  reasons?: string[];
  comparing?: boolean;
  onCompare?: () => void;
}) {
  return (
    <Card className="group relative gap-0 overflow-hidden py-0 transition-shadow hover:shadow-md">
      <Link href={`/packages/${p.id}`} className="block">
        <div className="relative">
          <PackagePhoto p={p} className="aspect-[16/10] transition-transform duration-500 group-hover:scale-[1.02]" />
          <Badge className="absolute top-2 left-2 bg-black/60 text-white">{categoryLabel[p.category]}</Badge>
          {p.image_url?.includes("wikimedia.org") && <span className="absolute right-2 bottom-2 rounded bg-black/55 px-1.5 py-0.5 text-[9px] text-white">Photo: Wikipedia</span>}
        </div>
        <div className="space-y-2 p-4">
          <div>
            <h3 className="leading-snug font-medium">{p.title}</h3>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="size-3.5 shrink-0" />
              <span className="truncate">{p.destination}</span>
            </p>
          </div>
          <p className="line-clamp-2 text-sm text-muted-foreground">{p.summary}</p>
          <div className="flex flex-wrap gap-1">
            {p.group_discounts.length > 0 && (
              <span className="rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-success">
                Groups save up to {Math.max(...p.group_discounts.map((g) => g.percent))}%
              </span>
            )}
            {[...new Set(p.starting_points.map((s) => s.from_city))].slice(0, 3).map((c) => (
              <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                From {c}
              </span>
            ))}
          </div>
          {reasons && reasons.length > 0 && (
            <ul className="flex flex-wrap gap-1">
              {reasons.map((r) => (
                <li key={r} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                  {r}
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-end justify-between gap-2 pt-1">
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Clock className="size-3.5" />
              {durationLabel(p)}
            </p>
            <p className="text-right">
              <span className="block text-lg leading-none font-semibold tabular-nums">{formatInr(p.price)}</span>
              <span className="text-[11px] text-muted-foreground">from, per person{p.is_sample ? " · typical" : ""}</span>
            </p>
          </div>
        </div>
      </Link>
      <div className="absolute top-2 right-2 flex gap-1.5">
        {onCompare && (
          <button
            type="button"
            onClick={onCompare}
            aria-pressed={comparing}
            className={cn(
              "flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium backdrop-blur",
              comparing ? "bg-primary text-primary-foreground" : "bg-background/85 text-foreground hover:bg-background"
            )}
          >
            {comparing ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
            Compare
          </button>
        )}
        <SaveButton item={savedPackage(p)} compact className="bg-background/85 backdrop-blur" />
      </div>
    </Card>
  );
}
