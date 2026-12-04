"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Check, GitCompareArrows, Loader2, Minus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/app/common";
import { PackagePhoto, categoryLabel, durationLabel, travelTypeLabel } from "@/components/packages/package-card";
import * as api from "@/lib/api";
import type { TravelPackage } from "@/lib/api";
import { formatInr } from "@/lib/format";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

type RowDef = { label: string; value: (p: TravelPackage) => React.ReactNode; best?: (ps: TravelPackage[]) => string | null };

const list = (items: string[]) =>
  items.length ? (
    <ul className="space-y-0.5">
      {items.map((i) => (
        <li key={i} className="flex gap-1.5">
          <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-success" />
          {i}
        </li>
      ))}
    </ul>
  ) : (
    <Minus className="size-4 text-muted-foreground" aria-label="Not included" />
  );

const lowest = (pick: (p: TravelPackage) => number) => (ps: TravelPackage[]) => {
  const min = Math.min(...ps.map(pick));
  const winners = ps.filter((p) => pick(p) === min);
  return winners.length === 1 ? winners[0].id : null;
};

const ROWS: RowDef[] = [
  { label: "Price per person", value: (p) => <span className="text-lg font-semibold tabular-nums">{formatInr(p.price)}</span>, best: lowest((p) => p.price) },
  { label: "Price per day", value: (p) => <span className="tabular-nums">{formatInr(Math.round(p.price / p.duration_days))}</span>, best: lowest((p) => p.price / p.duration_days) },
  { label: "Length", value: durationLabel },
  { label: "Kind of trip", value: (p) => categoryLabel[p.category] },
  { label: "Destination", value: (p) => `${p.destination} · ${p.region}` },
  { label: "Starts from", value: (p) => p.start_city ?? "-" },
  { label: "Best time", value: (p) => p.best_season ?? "-" },
  { label: "Good for", value: (p) => p.travel_types.map((t) => travelTypeLabel[t]).join(", ") || "-" },
  { label: "Ways to start", value: (p) => (p.starting_points.length ? list(p.starting_points.map((s) => `${s.label}: ${formatInr(s.price)}`)) : "-") },
  { label: "Group discount", value: (p) => (p.group_discounts.length ? p.group_discounts.map((g) => `${g.percent}% for ${g.min_people}+`).join(", ") : "-") },
  { label: "Can be removed", value: (p) => list(p.features.filter((f) => f.included && f.removable && f.price > 0).map((f) => f.name)) },
  { label: "Extras", value: (p) => list(p.features.filter((f) => !f.included).map((f) => `${f.name} (+${formatInr(f.price)})`)) },
  { label: "Stay", value: (p) => list(p.inclusions.stay) },
  { label: "Transport", value: (p) => list(p.inclusions.transport) },
  { label: "Meals", value: (p) => list(p.inclusions.meals) },
  { label: "Activities", value: (p) => list(p.inclusions.activities) },
  { label: "Not included", value: (p) => (p.exclusions.length ? p.exclusions.join("; ") : "-") },
  { label: "Offered by", value: (p) => (p.agency_phone ? `${p.agency_name} · ${p.agency_phone}` : p.agency_name) },
];

/** Two or three packages side by side (GET /packages?ids=...). The cheaper value in a row is marked. */
export default function ComparePackagesPage() {
  const params = useSearchParams();
  const ids = (params.get("ids") ?? "").split(",").filter(Boolean).slice(0, 3);
  const key = ids.join(",");
  const s = useStore();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const [result, setResult] = useState<{ key: string; items?: TravelPackage[]; error?: string }>();

  useEffect(() => {
    if (!token || !key) return;
    let live = true;
    api.listPackages(token, { ids: key.split(",") }).then(
      (items) => live && setResult({ key, items: key.split(",").map((i) => items.find((p) => p.id === i)).filter((p): p is TravelPackage => !!p) }),
      (e) => live && setResult({ key, error: (e as Error).message })
    );
    return () => {
      live = false;
    };
  }, [token, key]);

  const back = (
    <Link href="/packages" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" />
      All packages
    </Link>
  );
  if (!token) return <EmptyState icon={GitCompareArrows} title="Sign in to the server to compare packages" />;
  if (ids.length < 2) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        {back}
        <EmptyState icon={GitCompareArrows} title="Pick two or three packages to compare" action={<Link href="/packages" className={buttonVariants()}>Browse packages</Link>} />
      </div>
    );
  }
  const items = result?.key === key ? result.items : undefined;

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      {back}
      <PageHeader title="Compare packages" description="The cheaper price in each row is highlighted. Prices are per person." />
      {result?.key !== key ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="size-4 animate-spin" />
          Loading…
        </div>
      ) : !items?.length ? (
        <EmptyState icon={GitCompareArrows} title="Couldn't load these packages" description={result.error} />
      ) : (
        <Card className="overflow-x-auto py-0">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-40 p-3 text-left align-bottom text-xs font-medium text-muted-foreground">
                  <span className="sr-only">Detail</span>
                </th>
                {items.map((p) => (
                  <th key={p.id} scope="col" className="p-3 text-left align-top font-normal">
                    <Link href={`/packages/${p.id}`} className="group block space-y-2">
                      <PackagePhoto p={p} className="aspect-[16/10] rounded-xl" />
                      <span className="block font-medium group-hover:underline">{p.title}</span>
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => {
                const best = row.best?.(items) ?? null;
                return (
                  <tr key={row.label} className="border-t">
                    <th scope="row" className="p-3 text-left align-top text-xs font-medium text-muted-foreground">
                      {row.label}
                    </th>
                    {items.map((p) => (
                      <td key={p.id} className={cn("p-3 align-top", best === p.id && "bg-success/10")}>
                        {row.value(p)}
                        {best === p.id && <span className="mt-1 block text-[11px] font-medium text-emerald-700 dark:text-success">Lowest</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
