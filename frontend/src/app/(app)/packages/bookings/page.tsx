"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ClipboardList, Loader2, Minus, Plus, XCircle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/app/common";
import * as api from "@/lib/api";
import type { Enquiry } from "@/lib/api";
import { formatDate, formatInr, timeAgo } from "@/lib/format";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const STEPS = [
  { key: "SENT", label: "Requested" },
  { key: "NEW", label: "In review" },
  { key: "CONTACTED", label: "Operator contacted you" },
  { key: "CONFIRMED", label: "Confirmed" },
] as const;
const REACHED: Record<Enquiry["status"], number> = { NEW: 1, CONTACTED: 2, CONFIRMED: 3, CANCELLED: -1, CLOSED: -1 };

/** The signed-in user's package booking requests (GET /package-enquiries) and how far each has got. */
export default function MyBookingsPage() {
  const s = useStore();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const [items, setItems] = useState<Enquiry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.listEnquiries(token, true).then(
      (all) => live && setItems(all),
      (e) => live && setError((e as Error).message)
    );
    return () => {
      live = false;
    };
  }, [token]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      <Link href="/packages" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        All packages
      </Link>
      <PageHeader eyebrow="Packages" title="My bookings" description="Every package you asked to book, and where it stands. The operator calls you to confirm dates and take payment." />

      <div aria-live="polite">
        {!token ? (
          <EmptyState icon={ClipboardList} title="Sign in to the server to see your bookings" />
        ) : error ? (
          <EmptyState icon={ClipboardList} title="Couldn't load your bookings" description={error} />
        ) : !items ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading…
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No booking requests yet"
            description="Open a package, choose where you start and what to keep, then press Request booking."
            action={<Link href="/packages" className={buttonVariants()}>Browse packages</Link>}
          />
        ) : (
          <div className="space-y-4">
            {items.map((e) => {
              const reached = REACHED[e.status] ?? 1;
              const ended = reached < 0;
              return (
                <Card key={e.id}>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link href={`/packages/${e.package_id}`} className="font-medium hover:underline">
                          {e.package_title ?? "A removed package"}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          Requested {timeAgo(e.created_at)} · {e.travellers} traveller{e.travellers > 1 ? "s" : ""}
                          {e.travel_date && ` · from ${formatDate(e.travel_date)}`}
                        </p>
                      </div>
                      {e.estimated_total !== null && (
                        <p className="text-right">
                          <span className="block text-lg font-semibold tabular-nums">{formatInr(e.estimated_total)}</span>
                          <span className="text-[11px] text-muted-foreground">quoted for everyone</span>
                        </p>
                      )}
                    </div>

                    {ended ? (
                      <p className="flex items-center gap-2 rounded-lg bg-muted p-2.5 text-sm">
                        <XCircle className="size-4 text-muted-foreground" />
                        {e.status === "CANCELLED" ? "Cancelled" : "Closed"}
                      </p>
                    ) : (
                      <ol className="grid grid-cols-4 gap-2" aria-label="Progress">
                        {STEPS.map((step, i) => {
                          const done = i < reached || (i === reached && step.key === "CONFIRMED");
                          const current = i === reached && step.key !== "CONFIRMED";
                          return (
                            <li key={step.key} className="space-y-1.5" aria-current={current ? "step" : undefined}>
                              <div className={cn("h-1.5 rounded-full", done ? "bg-primary" : current ? "bg-primary/40" : "bg-muted")} />
                              <p className={cn("flex items-center gap-1 text-xs", done || current ? "font-medium" : "text-muted-foreground")}>
                                {done && <Check className="size-3 text-primary" />}
                                {step.label}
                              </p>
                            </li>
                          );
                        })}
                      </ol>
                    )}

                    {(e.starting_point || e.removed.length > 0 || e.added.length > 0) && (
                      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {e.starting_point && <li>{e.starting_point}</li>}
                        {e.removed.map((r) => (
                          <li key={r} className="flex items-center gap-1">
                            <Minus className="size-3" />
                            {r}
                          </li>
                        ))}
                        {e.added.map((a) => (
                          <li key={a} className="flex items-center gap-1">
                            <Plus className="size-3" />
                            {a}
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
