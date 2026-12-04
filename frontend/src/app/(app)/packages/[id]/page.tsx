"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BedDouble, Bus, CalendarDays, Check, Clock, ExternalLink, Info, Loader2, MapPin, MapPinned, Phone, Send, Sparkles, Ticket, Users, Utensils, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/fields";
import { EmptyState } from "@/components/app/common";
import { SaveButton } from "@/components/app/save-button";
import { PackagePhoto, categoryLabel, durationLabel, savedPackage, travelTypeLabel } from "@/components/packages/package-card";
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
  const [enquiring, setEnquiring] = useState(false);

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
          <Card>
            <CardContent className="space-y-4">
              <div>
                <p className="text-3xl font-semibold tabular-nums">{formatInr(p.price)}</p>
                <p className="text-xs text-muted-foreground">per person{p.is_sample ? ", typical market price" : ""}</p>
              </div>
              <dl className="space-y-2 text-sm">
                <Row icon={Clock} label="Length" value={durationLabel(p)} />
                {p.start_city && <Row icon={MapPin} label="Starts from" value={p.start_city} />}
                {p.best_season && <Row icon={CalendarDays} label="Best time" value={p.best_season} />}
              </dl>
              <div className="flex gap-2">
                <Button className="flex-1" size="lg" onClick={() => setEnquiring(true)} disabled={p.status !== "APPROVED"}>
                  <Send />
                  Send enquiry
                </Button>
                <SaveButton item={savedPackage(p)} className="h-9" />
              </div>
              {p.place_code && (
                <Link href={`/destinations/${p.place_code}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}>
                  <MapPinned />
                  More about {p.destination.split(",")[0]}
                </Link>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-2 text-sm">
              <p className="text-xs font-semibold text-muted-foreground">Offered by</p>
              <p className="font-medium">{p.agency_name}</p>
              {p.agency_contact && (
                <p className="flex items-center gap-1.5 text-muted-foreground">
                  <Phone className="size-3.5" />
                  {p.agency_contact}
                </p>
              )}
              {p.agency_url && (
                <a href={p.agency_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                  Agency website
                  <ExternalLink className="size-3.5" />
                </a>
              )}
              {p.is_sample && (
                <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">
                  A sample listing with a typical price for this trip, not a live offer. Your enquiry reaches the AI Trip Optimizer team, who match you with an agency.
                </p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      <EnquiryDialog open={enquiring} onOpenChange={setEnquiring} p={p} token={token} name={s.session?.name ?? ""} email={s.session?.email ?? ""} />
    </div>
  );
}

function Row({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <dt className="sr-only">{label}</dt>
      <dd>
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="block">{value}</span>
      </dd>
    </div>
  );
}

function EnquiryDialog({ open, onOpenChange, p, token, name, email }: { open: boolean; onOpenChange: (v: boolean) => void; p: TravelPackage; token: string; name: string; email: string }) {
  const [form, setForm] = useState({ name, phone: "", email, travel_date: "", travellers: 2, message: "" });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const up = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      await api.sendEnquiry(token, p.id, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        travel_date: form.travel_date || null,
        travellers: form.travellers,
        message: form.message.trim() || null,
      });
      toast("Enquiry sent", { description: `About ${p.title}. You'll be contacted on ${form.phone.trim()}.` });
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Enquire about {p.title}</DialogTitle>
          <DialogDescription>Share how to reach you and when you want to go. Nothing is booked or paid here.</DialogDescription>
        </DialogHeader>
        <form id="enquiry" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="eq-name">Name</Label>
            <Input id="eq-name" value={form.name} onChange={(e) => up({ name: e.target.value })} required maxLength={100} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eq-phone">Phone</Label>
            <Input id="eq-phone" type="tel" value={form.phone} onChange={(e) => up({ phone: e.target.value })} required placeholder="+91 98765 43210" pattern="\+?[0-9 \-]{7,20}" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eq-email">Email</Label>
            <Input id="eq-email" type="email" value={form.email} onChange={(e) => up({ email: e.target.value })} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eq-date">Travel date (optional)</Label>
            <Input id="eq-date" type="date" min={toIsoDate(new Date())} value={form.travel_date} onChange={(e) => up({ travel_date: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eq-people" className="flex items-center gap-1">
              <Users className="size-3.5" />
              Travellers
            </Label>
            <Input id="eq-people" type="number" min={1} max={50} value={form.travellers} onChange={(e) => up({ travellers: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="eq-msg">Message (optional)</Label>
            <Textarea id="eq-msg" value={form.message} onChange={(e) => up({ message: e.target.value })} maxLength={1000} placeholder="Anything the agency should know: food, age of travellers, pickup city…" />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <DialogClose className={buttonVariants({ variant: "outline", size: "lg" })}>Cancel</DialogClose>
          <Button type="submit" form="enquiry" size="lg" disabled={sending}>
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
            Send enquiry
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
