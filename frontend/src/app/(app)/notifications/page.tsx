"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, CalendarHeart, CheckCheck, Loader2, Settings2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/app/common";
import * as api from "@/lib/api";
import type { FestivalRush } from "@/lib/api";
import { ALERT_ICON, readAlert, readAllAlerts, useAlerts } from "@/lib/alerts";
import { formatDate, timeAgo } from "@/lib/format";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** All travel alerts, plus the festival and holiday rush calendar they come from. */
export default function NotificationsPage() {
  const s = useStore();
  const router = useRouter();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const { items, unread, loaded, error } = useAlerts(token);
  const [rushes, setRushes] = useState<FestivalRush[] | null>(null);

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.upcomingFestivals(token, 400).then((r) => live && setRushes(r), () => live && setRushes([]));
    return () => {
      live = false;
    };
  }, [token]);

  if (!token) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <PageHeader title="Travel alerts" />
        <EmptyState icon={BellRing} title="Sign in to the server to get travel alerts" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <PageHeader
        eyebrow="Alerts"
        title="Travel alerts"
        description="Festival and holiday rushes coming up, trips you haven't booked yet, and new packages that match your interests. Fares climb when demand peaks, so book early."
        actions={
          <>
            {unread > 0 && (
              <Button variant="outline" size="lg" onClick={() => readAllAlerts(token)}>
                <CheckCheck />
                Mark all read
              </Button>
            )}
            <Link href="/settings#notifications" className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Settings2 />
              Alert settings
            </Link>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div aria-live="polite" className="min-w-0">
          {!loaded ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading…
            </div>
          ) : error ? (
            <EmptyState icon={BellRing} title="Couldn't load alerts" description={error} />
          ) : items.length === 0 ? (
            <EmptyState icon={BellRing} title="No alerts right now" description="You'll get one about a month before each festival rush, and when a trip you planned is close and still not booked." />
          ) : (
            <Card className="gap-0 py-0">
              <ul className="divide-y">
                {items.map((a) => {
                  const Icon = ALERT_ICON[a.kind] ?? BellRing;
                  return (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => {
                          void readAlert(token, a.id);
                          if (a.link) router.push(a.link);
                        }}
                        className={cn("flex w-full gap-3 px-4 py-4 text-left transition-colors hover:bg-foreground/[0.03]", !a.read && "bg-primary/[0.04]")}
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <Icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className={cn("text-sm", !a.read && "font-semibold")}>{a.title}</span>
                            {!a.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                          </span>
                          <span className="mt-0.5 block text-sm text-muted-foreground">{a.body}</span>
                          <span className="mt-1 block text-xs text-muted-foreground">{timeAgo(a.created_at)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <Card className="lg:self-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarHeart className="size-4 text-primary" />
              Rush calendar
            </CardTitle>
            <CardDescription>When flights, trains and buses fill up across India.</CardDescription>
          </CardHeader>
          <CardContent>
            {!rushes ? (
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            ) : rushes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing in the calendar yet.</p>
            ) : (
              <ol className="space-y-3">
                {rushes.map((r) => (
                  <li key={`${r.name}-${r.start}`} className="flex gap-3">
                    <span className="w-14 shrink-0 text-right text-xs font-medium tabular-nums text-primary">
                      {r.days_left <= 0 ? "On now" : r.days_left === 1 ? "Tomorrow" : `${r.days_left} days`}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{r.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(r.start, { day: "numeric", month: "short" })} to {formatDate(r.end)}
                        {r.region && ` · ${r.region}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
