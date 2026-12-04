"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ClipboardList, GitCompareArrows, Luggage, Loader2, Route, Search, Settings2, Sparkles, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/fields";
import { EmptyState, PageHeader } from "@/components/app/common";
import { PackageCard, categoryLabel, travelTypeLabel } from "@/components/packages/package-card";
import * as api from "@/lib/api";
import type { PackageCategory, PackageQuery, RecommendedPackages, TravelPackage, TravelType } from "@/lib/api";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const MAX_COMPARE = 3;
const BUDGETS = [
  { value: "", label: "Any budget" },
  { value: "5000", label: "Under ₹5,000" },
  { value: "10000", label: "Under ₹10,000" },
  { value: "15000", label: "Under ₹15,000" },
  { value: "20000", label: "Under ₹20,000" },
  { value: "30000", label: "Under ₹30,000" },
];
const DURATIONS = [
  { value: "", label: "Any length" },
  { value: "1-3", label: "Weekend (1-3 days)" },
  { value: "4-6", label: "4-6 days" },
  { value: "7-60", label: "A week or more" },
];

/**
 * Tour and trek packages (GET /packages): search by place, filter by budget, length, kind of trip
 * and who's travelling, pick up to three to compare, and see the ones that fit saved preferences.
 */
export default function PackagesPage() {
  const s = useStore();
  const router = useRouter();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const isAdmin = s.session?.role === "admin";
  const params = useSearchParams();
  const [text, setText] = useState(() => params.get("q") ?? "");
  const [places, setPlaces] = useState<string[]>([]);
  // ?category=weekend from the weekend planner's "Weekend packages" link.
  const [query, setQuery] = useState<PackageQuery>(() => ({ sort: "price_asc", q: params.get("q") ?? "", category: (params.get("category") ?? "") as PackageCategory | "" }));
  const [budget, setBudget] = useState("");
  const [days, setDays] = useState("");
  const [result, setResult] = useState<{ key: string; items?: TravelPackage[]; error?: string }>();
  const [picked, setPicked] = useState<RecommendedPackages | null>(null);
  const [compare, setCompare] = useState<string[]>([]);

  const [minDays, maxDays] = days ? days.split("-").map(Number) : [null, null];
  const full: PackageQuery = { ...query, maxPrice: budget ? Number(budget) : null, minDays, maxDays };
  const key = JSON.stringify(full);

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.listPackages(token, JSON.parse(key) as PackageQuery).then(
      (items) => live && setResult({ key, items }),
      (e) => live && setResult({ key, error: (e as Error).message })
    );
    return () => {
      live = false;
    };
  }, [token, key]);

  // Every place that has a package, for the search box's suggestions.
  useEffect(() => {
    if (!token) return;
    let live = true;
    api.listPackages(token).then(
      (all) => live && setPlaces([...new Set(all.flatMap((p) => [...p.destination.split(","), p.region].map((x) => x.trim())))].sort()),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.recommendedPackages(token, 3).then((r) => live && setPicked(r), () => live && setPicked(null));
    return () => {
      live = false;
    };
  }, [token]);

  if (!token) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader title="Travel packages" />
        <EmptyState icon={Luggage} title="Sign in to the server to see packages" description="Packages are listed by the API. In workspace mode there is nothing to load." />
      </div>
    );
  }

  const loading = result?.key !== key;
  const items = result?.key === key ? result.items : undefined;
  const filtered = !!(query.q || query.category || query.travelType || query.fromCity || query.groupDeals || budget || days);
  const toggleCompare = (id: string) =>
    setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= MAX_COMPARE ? c : [...c, id]));

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-24">
      <PageHeader
        eyebrow="Explore"
        title="Travel packages"
        description="Pilgrimages, beach holidays, hill stations and weekend treks in one place. Compare up to three side by side, save the ones you like, and send an enquiry."
        actions={
          <>
            <Link href="/packages/bookings" className={buttonVariants({ variant: "outline", size: "lg" })}>
              <ClipboardList />
              My bookings
            </Link>
            <Link href="/weekend" className={buttonVariants({ size: "lg" })}>
              <Route />
              Weekend planner
            </Link>
            {isAdmin && (
              <Link href="/packages/manage" className={buttonVariants({ variant: "outline", size: "lg" })}>
                <Settings2 />
                Manage packages
              </Link>
            )}
          </>
        }
      />

      {picked && picked.items.length > 0 && !filtered && (
        <section aria-label="Picked for you" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="size-4 text-primary" />
                {picked.personalised ? "Picked for you" : "Good places to start"}
              </p>
              <p className="text-xs text-muted-foreground">
                {picked.personalised ? "Ranked by your saved interests, budget and trip length." : "Save your interests and budget to get packages picked for you."}
              </p>
            </div>
            <Link href="/settings#preferences" className="text-xs font-medium text-primary hover:underline">
              {picked.personalised ? "Edit preferences" : "Set preferences"}
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {picked.items.map(({ package: p, reasons }) => (
              <PackageCard key={p.id} p={p} reasons={reasons} comparing={compare.includes(p.id)} onCompare={() => toggleCompare(p.id)} />
            ))}
          </div>
        </section>
      )}

      <section aria-label="Find a package" className="space-y-4 rounded-2xl border bg-card p-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery((q) => ({ ...q, q: text }));
          }}
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search a place: Goa, Kedarnath, Kerala, Coorg…" className="h-9 pl-9" aria-label="Search packages by destination" list="package-places" />
            <datalist id="package-places">
              {places.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
          <Button type="submit" size="lg">
            Search
          </Button>
        </form>
        <div className="flex flex-wrap items-end gap-3">
          <Filter label="I'm starting from" id="f-from">
            <Input id="f-from" className="h-8 w-48" placeholder="e.g. Bengaluru" value={query.fromCity ?? ""} onChange={(e) => setQuery((q) => ({ ...q, fromCity: e.target.value }))} />
          </Filter>
          <label className="flex h-8 items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--primary)]" checked={!!query.groupDeals} onChange={(e) => setQuery((q) => ({ ...q, groupDeals: e.target.checked }))} />
            Group deals only (friends get a discount)
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Filter label="Kind of trip" id="f-cat">
            <NativeSelect id="f-cat" value={query.category ?? ""} onChange={(e) => setQuery((q) => ({ ...q, category: e.target.value as PackageCategory | "" }))}>
              <option value="">All kinds</option>
              {(Object.keys(categoryLabel) as PackageCategory[]).map((c) => (
                <option key={c} value={c}>
                  {categoryLabel[c]}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter label="Budget per person" id="f-budget">
            <NativeSelect id="f-budget" value={budget} onChange={(e) => setBudget(e.target.value)}>
              {BUDGETS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter label="Length" id="f-days">
            <NativeSelect id="f-days" value={days} onChange={(e) => setDays(e.target.value)}>
              {DURATIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter label="Travelling as" id="f-type">
            <NativeSelect id="f-type" value={query.travelType ?? ""} onChange={(e) => setQuery((q) => ({ ...q, travelType: e.target.value as TravelType | "" }))}>
              <option value="">Anyone</option>
              {(Object.keys(travelTypeLabel) as TravelType[]).map((t) => (
                <option key={t} value={t}>
                  {travelTypeLabel[t]}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter label="Sort by" id="f-sort">
            <NativeSelect id="f-sort" value={query.sort} onChange={(e) => setQuery((q) => ({ ...q, sort: e.target.value as PackageQuery["sort"] }))}>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
              <option value="duration">Shortest first</option>
              <option value="newest">Newest</option>
            </NativeSelect>
          </Filter>
        </div>
        {filtered && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            onClick={() => {
              setText("");
              setBudget("");
              setDays("");
              setQuery({ sort: query.sort });
            }}
          >
            <X className="size-3.5" />
            Clear filters
          </button>
        )}
      </section>

      <div aria-live="polite" aria-busy={loading}>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading packages…
          </div>
        ) : result?.error ? (
          <EmptyState icon={Luggage} title="Couldn't load packages" description={result.error} />
        ) : !items?.length ? (
          <EmptyState icon={Luggage} title="No packages match" description="Try another place, a higher budget or a different length." />
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">
              {items.length} package{items.length === 1 ? "" : "s"}
              {items.some((p) => p.is_sample) && " · listings marked “typical” show a usual market price, not a live offer"}
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((p) => (
                <PackageCard key={p.id} p={p} comparing={compare.includes(p.id)} onCompare={() => toggleCompare(p.id)} />
              ))}
            </div>
          </>
        )}
      </div>

      {compare.length > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <div role="region" aria-label="Compare tray" className="flex w-full max-w-xl items-center gap-3 rounded-2xl border bg-popover p-3 shadow-xl">
            <GitCompareArrows className="size-5 shrink-0 text-primary" />
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{compare.length} of {MAX_COMPARE}</span> picked to compare
              {compare.length < 2 && <span className="text-muted-foreground"> · pick one more</span>}
            </p>
            <Button variant="ghost" size="sm" onClick={() => setCompare([])}>
              Clear
            </Button>
            <Button size="sm" disabled={compare.length < 2} onClick={() => router.push(`/packages/compare?ids=${compare.join(",")}`)}>
              Compare
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Filter({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-1.5")}>
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
