"use client";

import { useEffect, useState } from "react";
import { BellRing, Loader2, Save, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChipToggle, NativeSelect, Switch } from "@/components/ui/fields";
import { TripPrefsFields } from "@/components/settings/trip-prefs-fields";
import * as api from "@/lib/api";
import type { NotifyPreferences, PreferencesResponse, TripPreferences } from "@/lib/api";
import { loadAlerts } from "@/lib/alerts";
import { toast } from "@/lib/toast";

/**
 * Settings > Trip preferences and Travel alerts (GET/PUT /preferences). Trip preferences fill in
 * every new trip in the planner and pick packages; alert settings decide what the bell and the
 * daily email bring.
 */
export function PreferencesCards({ token }: { token: string }) {
  const [saved, setSaved] = useState<PreferencesResponse | null>(null);
  const [trip, setTrip] = useState<TripPreferences | null>(null);
  const [notify, setNotify] = useState<NotifyPreferences | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"trip" | "notify" | null>(null);

  useEffect(() => {
    let live = true;
    api.getPreferences(token).then(
      (p) => {
        if (!live) return;
        setSaved(p);
        setTrip(p.trip);
        setNotify(p.notify);
      },
      (e) => live && setError((e as Error).message)
    );
    return () => {
      live = false;
    };
  }, [token]);

  // Links like /settings#preferences scroll here once the cards have rendered.
  useEffect(() => {
    if (!saved) return;
    const target = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null;
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [saved]);

  if (error) {
    return (
      <Card>
        <CardContent className="text-sm text-destructive">Couldn&apos;t load your preferences: {error}</CardContent>
      </Card>
    );
  }
  if (!saved || !trip || !notify) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading your preferences…
        </CardContent>
      </Card>
    );
  }

  const upT = (patch: Partial<TripPreferences>) => setTrip((t) => (t ? { ...t, ...patch } : t));
  const upN = (patch: Partial<NotifyPreferences>) => setNotify((n) => (n ? { ...n, ...patch } : n));
  const tripDirty = JSON.stringify(trip) !== JSON.stringify(saved.trip);
  const notifyDirty = JSON.stringify(notify) !== JSON.stringify(saved.notify);

  async function save(part: "trip" | "notify") {
    if (!trip || !notify || !saved) return;
    setSaving(part);
    try {
      // Each card saves only its own part; the other keeps what the server has.
      const next = await api.putPreferences(token, part === "trip" ? { trip, notify: saved.notify } : { trip: saved.trip, notify });
      setSaved(next);
      if (part === "trip") setTrip(next.trip);
      else {
        setNotify(next.notify);
        void loadAlerts(token);
      }
      toast(part === "trip" ? "Trip preferences saved" : "Alert settings saved", {
        description: part === "trip" ? "New trips start from them." : undefined,
      });
    } catch (e) {
      toast("Couldn't save", { description: (e as Error).message, variant: "error" });
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      <Card id="preferences" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SlidersHorizontal className="size-4" />
            Default trip preferences
          </CardTitle>
          <CardDescription>Each traveller can have their own preferences (Travelers &gt; Edit). A traveller without their own starts from these defaults, and packages are picked to match them. Leave a field empty to choose each time.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <TripPrefsFields value={trip} onChange={upT} />

          <div className="flex items-center justify-between gap-4 rounded-xl border p-3">
            <div>
              <p className="text-sm font-medium">Fill in new trips from these</p>
              <p className="text-xs text-muted-foreground">The planner starts with your budget, transport, hotel and trip length. You can still change anything per trip.</p>
            </div>
            <Switch checked={trip.auto_apply} onCheckedChange={(v) => upT({ auto_apply: v })} aria-label="Fill in new trips from my preferences" />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {saved.updated_at && <p className="mr-auto text-xs text-muted-foreground">Last saved {new Date(saved.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>}
            <Button disabled={!tripDirty || saving !== null} onClick={() => void save("trip")}>
              {saving === "trip" ? <Loader2 className="animate-spin" /> : <Save />}
              Save preferences
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card id="notifications" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BellRing className="size-4" />
            Travel alerts
          </CardTitle>
          <CardDescription>We watch the festival and holiday calendar for you, so you book before fares climb. Alerts are made every morning, even when the app is closed.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Toggle label="In the app" hint="The bell at the top and the Travel alerts page" checked={notify.in_app} onChange={(v) => upN({ in_app: v })} />
          <Toggle label="By email" hint="One email a day at most, only when there is something new" checked={notify.email} onChange={(v) => upN({ email: v })} />
          <div className="border-t pt-4" />
          <Toggle label="Festival and holiday rushes" hint="Sankranti, Diwali, Christmas, summer holidays and more: book before prices rise" checked={notify.festivals} onChange={(v) => upN({ festivals: v })} />
          <Toggle label="Trips not booked yet" hint="When a trip you planned starts soon and isn't decided" checked={notify.trip_reminders} onChange={(v) => upN({ trip_reminders: v })} />
          <Toggle label="New packages for me" hint="New packages that match your favourite kinds of places" checked={notify.packages} onChange={(v) => upN({ packages: v })} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="pref-lead">Start festival alerts</Label>
            <NativeSelect id="pref-lead" className="w-48" value={String(notify.lead_days)} onChange={(e) => upN({ lead_days: Number(e.target.value) })}>
              {[14, 21, 30, 45, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d} days before
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex justify-end">
            <Button disabled={!notifyDirty || saving !== null} onClick={() => void save("notify")}>
              {saving === "notify" ? <Loader2 className="animate-spin" /> : <Save />}
              Save alert settings
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}
