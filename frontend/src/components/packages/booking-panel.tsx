"use client";

import { useState } from "react";
import { Bookmark, BookmarkCheck, Check, Loader2, Mail, MessageCircle, Minus, Phone, Plus, Send, Users } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/fields";
import { findSaved, save, unsave, useSaved } from "@/lib/saved";
import { durationLabel, groupDiscount, savedPackage } from "@/components/packages/package-card";
import * as api from "@/lib/api";
import type { TravelPackage } from "@/lib/api";
import { formatInr, toIsoDate } from "@/lib/format";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** Same sum as the server's quote (backend/app/routers/packages.py), shown live as the traveller chooses. */
export function priceFor(p: TravelPackage, start: string | null, removed: string[], added: string[], people: number) {
  const base = p.starting_points.find((s) => s.label === start)?.price ?? p.price;
  const off = p.features.filter((f) => removed.includes(f.name)).reduce((a, f) => a + f.price, 0);
  const extra = p.features.filter((f) => added.includes(f.name)).reduce((a, f) => a + f.price, 0);
  const perPerson = Math.max(0, base - off + extra);
  const percent = groupDiscount(p, people);
  return { perPerson, percent, total: Math.round((perPerson * people * (100 - percent)) / 100) };
}

const digits = (phone: string) => phone.replace(/[^\d+]/g, "");

/**
 * Pick where to start, keep or drop the included features, add extras, set how many are going, and
 * see the price change; then call or WhatsApp the operator, or send a booking request.
 */
export type PackageChoice = { start: string | null; removed: string[]; added: string[]; people: number };

/** Waits for the saved list, so a package saved with choices opens with them. */
export function BookingPanel(props: { p: TravelPackage; token: string; name: string; email: string }) {
  const { items, loaded } = useSaved(props.token);
  if (!loaded) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading…
        </CardContent>
      </Card>
    );
  }
  const saved = findSaved(items, "package", props.p.id);
  const choice = saved?.data.choice as PackageChoice | undefined;
  return <Panel key={saved?.id ?? "new"} {...props} savedId={saved?.id} initial={choice} />;
}

function Panel({ p, token, name, email, savedId, initial }: { p: TravelPackage; token: string; name: string; email: string; savedId?: string; initial?: PackageChoice }) {
  const valid = (list: string[] | undefined, ok: (n: string) => boolean) => (list ?? []).filter(ok);
  const [start, setStart] = useState<string | null>(
    initial?.start && p.starting_points.some((s) => s.label === initial.start) ? initial.start : (p.starting_points[0]?.label ?? null)
  );
  const [removed, setRemoved] = useState<string[]>(valid(initial?.removed, (n) => p.features.some((f) => f.name === n && f.included)));
  const [added, setAdded] = useState<string[]>(valid(initial?.added, (n) => p.features.some((f) => f.name === n && !f.included)));
  const [people, setPeople] = useState(initial?.people && initial.people > 0 ? initial.people : 1);
  const [saving, setSaving] = useState(false);
  const choiceNow: PackageChoice = { start, removed, added, people };
  const changedSinceSave = !!savedId && JSON.stringify(choiceNow) !== JSON.stringify({ start: initial?.start ?? start, removed: initial?.removed ?? [], added: initial?.added ?? [], people: initial?.people ?? 1 });
  const [booking, setBooking] = useState(false);
  const price = priceFor(p, start, removed, added, people);
  const nextDeal = p.group_discounts.find((g) => g.min_people > people);
  const toggle = (list: string[], set: (v: string[]) => void, name: string) => set(list.includes(name) ? list.filter((x) => x !== name) : [...list, name]);
  const included = p.features.filter((f) => f.included);
  const extras = p.features.filter((f) => !f.included);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-5">
          {p.starting_points.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">Where do you start?</legend>
              {p.starting_points.map((s) => (
                <label
                  key={s.label}
                  className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 text-sm transition-colors", start === s.label ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "hover:border-foreground/20")}
                >
                  <input type="radio" name="start" className="mt-1 accent-[var(--primary)]" checked={start === s.label} onChange={() => setStart(s.label)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex justify-between gap-2">
                      <span className="font-medium">{s.label}</span>
                      <span className="font-semibold tabular-nums">{formatInr(s.price)}</span>
                    </span>
                    {s.includes && <span className="block text-xs text-muted-foreground">{s.includes}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          {included.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm font-semibold">Included: untick what you don&apos;t want</legend>
              {included.map((f) => {
                const kept = !removed.includes(f.name);
                const canDrop = f.removable && f.price > 0;
                return (
                  <label key={f.name} className={cn("flex gap-2.5 rounded-lg px-2 py-1.5 text-sm", canDrop ? "cursor-pointer hover:bg-muted/60" : "opacity-90")}>
                    <input type="checkbox" className="mt-0.5 accent-[var(--primary)]" checked={kept} disabled={!canDrop} onChange={() => toggle(removed, setRemoved, f.name)} />
                    <span className="min-w-0 flex-1">
                      <span className={cn(!kept && "text-muted-foreground line-through")}>{f.name}</span>
                      {f.detail && <span className="block text-xs text-muted-foreground">{f.detail}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{canDrop ? `−${formatInr(f.price)} if removed` : "always"}</span>
                  </label>
                );
              })}
            </fieldset>
          )}

          {extras.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm font-semibold">Add extras</legend>
              {extras.map((f) => (
                <label key={f.name} className="flex cursor-pointer gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-muted/60">
                  <input type="checkbox" className="mt-0.5 accent-[var(--primary)]" checked={added.includes(f.name)} onChange={() => toggle(added, setAdded, f.name)} />
                  <span className="min-w-0 flex-1">
                    {f.name}
                    {f.detail && <span className="block text-xs text-muted-foreground">{f.detail}</span>}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums">{f.price ? `+${formatInr(f.price)}` : "free"}</span>
                </label>
              ))}
            </fieldset>
          )}

          <div className="flex items-center justify-between gap-3">
            <Label className="flex items-center gap-1.5 text-sm font-semibold">
              <Users className="size-4" />
              Travellers
            </Label>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon-sm" aria-label="One fewer" disabled={people <= 1} onClick={() => setPeople((n) => n - 1)}>
                <Minus />
              </Button>
              <span className="w-8 text-center font-semibold tabular-nums" aria-live="polite">{people}</span>
              <Button variant="outline" size="icon-sm" aria-label="One more" disabled={people >= 50} onClick={() => setPeople((n) => n + 1)}>
                <Plus />
              </Button>
            </div>
          </div>
          {p.group_discounts.length > 0 && (
            <p className="rounded-lg bg-success/10 p-2.5 text-xs text-emerald-800 dark:text-success">
              Group deal: {p.group_discounts.map((g) => `${g.percent}% off for ${g.min_people}+`).join(" · ")}
              {nextDeal && `. Add ${nextDeal.min_people - people} more to save ${nextDeal.percent}%.`}
            </p>
          )}

          <div className="space-y-1 border-t pt-4" aria-live="polite">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Per person</span>
              <span className="tabular-nums">{formatInr(price.perPerson)}</span>
            </div>
            {price.percent > 0 && (
              <div className="flex justify-between text-sm text-emerald-700 dark:text-success">
                <span>Group discount</span>
                <span className="tabular-nums">−{price.percent}%</span>
              </div>
            )}
            <div className="flex items-end justify-between">
              <span className="text-sm font-medium">Total for {people}</span>
              <span className="text-2xl font-semibold tabular-nums">{formatInr(price.total)}</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {durationLabel(p)}
              {p.is_sample ? " · typical market prices" : p.source_checked ? ` · operator's price, checked ${p.source_checked}` : ""}
            </p>
          </div>

          <div className="flex gap-2">
            <Button className="flex-1" size="lg" onClick={() => setBooking(true)} disabled={p.status !== "APPROVED"}>
              <Send />
              Request booking
            </Button>
            <Button
              type="button"
              variant={savedId && !changedSinceSave ? "secondary" : "outline"}
              size="lg"
              disabled={saving}
              aria-pressed={!!savedId && !changedSinceSave}
              onClick={async () => {
                setSaving(true);
                try {
                  if (savedId && !changedSinceSave) {
                    await unsave(token, savedId);
                    toast("Removed from saved");
                  } else {
                    const base = savedPackage(p);
                    const plan = [start, ...removed.map((r) => `without ${r}`), ...added.map((a) => `+ ${a}`)].filter(Boolean).join(" · ");
                    await save(token, {
                      ...base,
                      subtitle: `Your plan: ${plan ? `${plan} · ` : ""}${people} traveller${people > 1 ? "s" : ""} · ${formatInr(price.total)}`,
                      data: { ...base.data, choice: choiceNow, total: price.total },
                    });
                    toast(savedId ? "Saved plan updated" : "Saved with your choices", { description: "Open it from My Saved and your choices come back." });
                  }
                } catch (err) {
                  toast("Couldn't save", { description: (err as Error).message, variant: "error" });
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? <Loader2 className="animate-spin" /> : savedId && !changedSinceSave ? <BookmarkCheck className="fill-current" /> : <Bookmark />}
              {savedId ? (changedSinceSave ? "Update saved" : "Saved") : "Save"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 text-sm">
          <p className="text-xs font-semibold text-muted-foreground">Offered by</p>
          <p className="font-medium">{p.agency_name}</p>
          {p.agency_phone && (
            <div className="flex flex-wrap gap-2">
              <a href={`tel:${digits(p.agency_phone)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Phone />
                {p.agency_phone}
              </a>
              <a
                href={`https://wa.me/${digits(p.agency_phone).replace(/^\+/, "").replace(/^(\d{10})$/, "91$1")}`}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <MessageCircle />
                WhatsApp
              </a>
            </div>
          )}
          {p.agency_email && (
            <a href={`mailto:${p.agency_email}`} className="flex items-center gap-1.5 text-primary hover:underline">
              <Mail className="size-3.5" />
              {p.agency_email}
            </a>
          )}
          {p.agency_contact && <p className="text-xs text-muted-foreground">{p.agency_contact}</p>}
          {p.agency_url && (
            <a href={p.agency_url} target="_blank" rel="noopener noreferrer" className="block text-xs font-medium text-primary hover:underline">
              Operator website
            </a>
          )}
          {p.source_url && (
            <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="block text-xs text-muted-foreground underline">
              Where this listing comes from (checked {p.source_checked})
            </a>
          )}
          {p.is_sample && (
            <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">
              A sample listing with typical prices, not a live offer. Your booking request reaches the AI Trip Optimizer team, who match you with an operator.
            </p>
          )}
        </CardContent>
      </Card>

      {booking && (
        <BookingDialog
          p={p}
          token={token}
          name={name}
          email={email}
          choice={{ start, removed, added, people }}
          total={price.total}
          onClose={() => setBooking(false)}
        />
      )}
    </div>
  );
}

function BookingDialog({
  p,
  token,
  name,
  email,
  choice,
  total,
  onClose,
}: {
  p: TravelPackage;
  token: string;
  name: string;
  email: string;
  choice: { start: string | null; removed: string[]; added: string[]; people: number };
  total: number;
  onClose: () => void;
}) {
  const [form, setForm] = useState({ name, phone: "", email, travel_date: "", message: "" });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const up = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const sent = await api.sendEnquiry(token, p.id, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        travel_date: form.travel_date || null,
        travellers: choice.people,
        starting_point: choice.start,
        removed: choice.removed,
        added: choice.added,
        message: form.message.trim() || null,
      });
      toast("Booking request sent", { description: `${p.title} for ${choice.people}, about ${formatInr(sent.estimated_total ?? total)}. Follow it under Packages > My bookings.` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Request to book {p.title}</DialogTitle>
          <DialogDescription>Nothing is paid here. The operator confirms dates and seats, then takes payment.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-1 rounded-xl bg-muted/60 p-3 text-sm">
          {choice.start && (
            <li className="flex gap-1.5">
              <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
              {choice.start}
            </li>
          )}
          {choice.removed.map((r) => (
            <li key={r} className="flex gap-1.5 text-muted-foreground">
              <Minus className="mt-0.5 size-3.5 shrink-0" />
              Without {r}
            </li>
          ))}
          {choice.added.map((a) => (
            <li key={a} className="flex gap-1.5">
              <Plus className="mt-0.5 size-3.5 shrink-0 text-primary" />
              {a}
            </li>
          ))}
          <li className="flex justify-between border-t pt-1.5 font-medium">
            <span>{choice.people} traveller{choice.people > 1 ? "s" : ""}</span>
            <span className="tabular-nums">{formatInr(total)}</span>
          </li>
        </ul>
        <form id="booking" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bk-name">Name</Label>
            <Input id="bk-name" value={form.name} onChange={(e) => up({ name: e.target.value })} required maxLength={100} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bk-phone">Mobile</Label>
            <Input id="bk-phone" type="tel" value={form.phone} onChange={(e) => up({ phone: e.target.value })} required placeholder="+91 98765 43210" pattern="\+?[0-9 \-]{7,20}" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bk-email">Email</Label>
            <Input id="bk-email" type="email" value={form.email} onChange={(e) => up({ email: e.target.value })} required />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bk-date">When do you want to go? (optional)</Label>
            <Input id="bk-date" type="date" min={toIsoDate(new Date())} value={form.travel_date} onChange={(e) => up({ travel_date: e.target.value })} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bk-msg">Message (optional)</Label>
            <Textarea id="bk-msg" value={form.message} onChange={(e) => up({ message: e.target.value })} maxLength={1000} placeholder="Food, ages, pickup address…" />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <DialogClose className={buttonVariants({ variant: "outline", size: "lg" })}>Cancel</DialogClose>
          <Button type="submit" form="booking" size="lg" disabled={sending}>
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
