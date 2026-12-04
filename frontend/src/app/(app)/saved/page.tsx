"use client";

import { useState } from "react";
import Link from "next/link";
import { Bookmark, Building2, Hotel, Landmark, Loader2, Luggage, MapPinned, Route, Settings2, Trash2, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/app/common";
import type { SavedItem, SavedKind } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { unsave, useSaved } from "@/lib/saved";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const KINDS: { kind: SavedKind | "all"; label: string; icon: LucideIcon }[] = [
  { kind: "all", label: "All", icon: Bookmark },
  { kind: "destination", label: "Destinations", icon: MapPinned },
  { kind: "package", label: "Packages", icon: Luggage },
  { kind: "itinerary", label: "Itineraries", icon: Route },
  { kind: "hotel", label: "Hotels", icon: Hotel },
  { kind: "restaurant", label: "Restaurants", icon: UtensilsCrossed },
  { kind: "place", label: "Places to see", icon: Landmark },
];
const ICON = Object.fromEntries(KINDS.map((k) => [k.kind, k.icon])) as Record<SavedKind, LucideIcon>;

/** Everything the user bookmarked (GET /saved), by kind, with a way to open or remove each one. */
export default function SavedPage() {
  const s = useStore();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const { items, loaded, error } = useSaved(token);
  const [tab, setTab] = useState<SavedKind | "all">("all");
  const [removing, setRemoving] = useState<string | null>(null);

  if (!token) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title="My saved" />
        <EmptyState icon={Bookmark} title="Sign in to the server to save recommendations" />
      </div>
    );
  }

  const shown = tab === "all" ? items : items.filter((i) => i.kind === tab);
  const count = (k: SavedKind | "all") => (k === "all" ? items.length : items.filter((i) => i.kind === k).length);

  async function remove(item: SavedItem) {
    if (!token) return;
    setRemoving(item.id);
    try {
      await unsave(token, item.id);
      toast("Removed from saved");
    } catch (e) {
      toast("Couldn't remove it", { description: (e as Error).message, variant: "error" });
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <PageHeader
        eyebrow="Yours"
        title="My saved"
        description="Destinations, packages, itineraries, hotels and restaurants you bookmarked. Your trip preferences are kept in Settings and fill in every new trip."
        actions={
          <Link href="/settings#preferences" className={buttonVariants({ variant: "outline", size: "lg" })}>
            <Settings2 />
            My preferences
          </Link>
        }
      />

      <div role="group" aria-label="Show saved" className="scrollbar-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {KINDS.map(({ kind, label, icon: Icon }) => (
          <button
            key={kind}
            aria-pressed={tab === kind}
            onClick={() => setTab(kind)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
              tab === kind ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="size-4" />
            {label}
            <span className="tabular-nums opacity-70">{count(kind)}</span>
          </button>
        ))}
      </div>

      <div aria-live="polite">
        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading…
          </div>
        ) : error ? (
          <EmptyState icon={Bookmark} title="Couldn't load your saved items" description={error} />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={Bookmark}
            title={tab === "all" ? "Nothing saved yet" : `No saved ${KINDS.find((k) => k.kind === tab)?.label.toLowerCase()}`}
            description="Use the Save button on a package, a destination page, a restaurant or a trip's itinerary to keep it here."
            action={
              <Link href="/packages" className={buttonVariants()}>
                Browse packages
              </Link>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((item) => {
              const Icon = ICON[item.kind] ?? Building2;
              const image = typeof item.data.image === "string" ? item.data.image : null;
              const body = (
                <>
                  {image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- photo hosts vary
                    <img src={image} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
                  ) : (
                    <div className="flex aspect-[16/9] w-full items-center justify-center bg-gradient-to-br from-primary/20 to-muted">
                      <Icon className="size-8 text-primary/50" />
                    </div>
                  )}
                  <div className="space-y-1 p-4 pr-12">
                    <p className="flex items-center gap-1 text-[11px] font-medium tracking-wide text-primary uppercase">
                      <Icon className="size-3.5" />
                      {KINDS.find((k) => k.kind === item.kind)?.label.replace(/s$/, "") ?? item.kind}
                    </p>
                    <p className="leading-snug font-medium">{item.title}</p>
                    {item.subtitle && <p className="line-clamp-2 text-sm text-muted-foreground">{item.subtitle}</p>}
                    <p className="text-xs text-muted-foreground">Saved {timeAgo(item.created_at)}</p>
                  </div>
                </>
              );
              return (
                <Card key={item.id} className="relative gap-0 overflow-hidden py-0">
                  {item.link ? (
                    <Link href={item.link} className="block transition-colors hover:bg-foreground/[0.02]">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="absolute right-2 bottom-3"
                    aria-label={`Remove ${item.title}`}
                    disabled={removing === item.id}
                    onClick={() => remove(item)}
                  >
                    {removing === item.id ? <Loader2 className="animate-spin" /> : <Trash2 className="text-destructive" />}
                  </Button>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
