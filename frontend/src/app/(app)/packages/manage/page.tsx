"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Archive, ArrowLeft, CheckCircle2, Inbox, Loader2, Pencil, Plus, Save, ShieldAlert, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChipToggle, NativeSelect, Textarea } from "@/components/ui/fields";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, PageHeader } from "@/components/app/common";
import { categoryLabel, durationLabel, travelTypeLabel } from "@/components/packages/package-card";
import * as api from "@/lib/api";
import type { Enquiry, PackageBody, PackageCategory, PackageStatus, TravelPackage, TravelType } from "@/lib/api";
import { formatDate, formatInr, timeAgo } from "@/lib/format";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const STATUS_CLASS: Record<PackageStatus, string> = {
  DRAFT: "border-border text-muted-foreground",
  PENDING: "border-warning/50 text-amber-700 dark:text-warning",
  APPROVED: "border-success/40 text-emerald-700 dark:text-success",
  ARCHIVED: "border-border text-muted-foreground line-through",
};

/** Admins: add, edit, approve, archive and delete packages (/packages admin endpoints) and work the enquiries. */
export default function ManagePackagesPage() {
  const s = useStore();
  const token = s.session?.mode === "api" ? s.session.token : undefined;
  const isAdmin = s.session?.role === "admin";
  const [packages, setPackages] = useState<TravelPackage[] | null>(null);
  const [enquiries, setEnquiries] = useState<Enquiry[] | null>(null);
  const [editing, setEditing] = useState<TravelPackage | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(() => {
    if (!token || !isAdmin) return;
    api.listPackages(token, { all: true, sort: "newest" }).then(setPackages, (e) => toast("Couldn't load packages", { description: (e as Error).message, variant: "error" }));
    api.listEnquiries(token).then(setEnquiries, () => setEnquiries([]));
  }, [token, isAdmin]);

  useEffect(() => {
    reload();
  }, [reload]);

  if (!token || !isAdmin) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title="Manage packages" />
        <EmptyState icon={ShieldAlert} title="Admins only" description="Ask an admin to add or change packages." />
      </div>
    );
  }

  async function act(p: TravelPackage, what: PackageStatus | "delete") {
    if (!token) return;
    setBusy(p.id);
    try {
      if (what === "delete") {
        await api.deletePackage(token, p.id);
        toast("Package deleted");
      } else {
        await api.setPackageStatus(token, p.id, what);
        toast(what === "APPROVED" ? "Package approved and listed" : what === "ARCHIVED" ? "Package archived" : "Package moved to drafts");
      }
      reload();
    } catch (e) {
      toast("Couldn't change the package", { description: (e as Error).message, variant: "error" });
    } finally {
      setBusy(null);
    }
  }

  async function setEnquiry(e: Enquiry, status: Enquiry["status"]) {
    if (!token) return;
    try {
      const saved = await api.setEnquiryStatus(token, e.id, status);
      setEnquiries((list) => list?.map((x) => (x.id === saved.id ? saved : x)) ?? null);
    } catch (err) {
      toast("Couldn't update the enquiry", { description: (err as Error).message, variant: "error" });
    }
  }

  const fresh = enquiries?.filter((e) => e.status === "NEW").length ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <Link href="/packages" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        All packages
      </Link>
      <PageHeader
        eyebrow="Admin"
        title="Manage packages"
        description="New packages start as drafts. Approve one to list it for everyone; archive it to take it down while keeping its enquiries."
        actions={
          <Button size="lg" onClick={() => setEditing("new")}>
            <Plus />
            New package
          </Button>
        }
      />

      <Tabs defaultValue="packages">
        <TabsList>
          <TabsTrigger value="packages">Packages{packages ? ` (${packages.length})` : ""}</TabsTrigger>
          <TabsTrigger value="enquiries">Enquiries{fresh ? ` (${fresh} new)` : ""}</TabsTrigger>
        </TabsList>

        <TabsContent value="packages" className="mt-4">
          {!packages ? (
            <Loading />
          ) : packages.length === 0 ? (
            <EmptyState icon={Plus} title="No packages yet" action={<Button onClick={() => setEditing("new")}>Add the first one</Button>} />
          ) : (
            <Card className="gap-0 py-0">
              <ul className="divide-y">
                {packages.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/packages/${p.id}`} className="font-medium hover:underline">
                        {p.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {categoryLabel[p.category]} · {durationLabel(p)} · {formatInr(p.price)} · {p.agency_name}
                        {p.is_sample && " · sample"}
                      </p>
                    </div>
                    <Badge variant="outline" className={STATUS_CLASS[p.status]}>
                      {p.status.toLowerCase()}
                    </Badge>
                    <div className="flex flex-wrap gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => setEditing(p)}>
                        <Pencil />
                        Edit
                      </Button>
                      {p.status !== "APPROVED" && p.status !== "ARCHIVED" && (
                        <Button size="sm" disabled={busy === p.id} onClick={() => act(p, "APPROVED")}>
                          <CheckCircle2 />
                          Approve
                        </Button>
                      )}
                      {p.status === "APPROVED" && (
                        <Button variant="outline" size="sm" disabled={busy === p.id} onClick={() => act(p, "ARCHIVED")}>
                          <Archive />
                          Archive
                        </Button>
                      )}
                      {p.status === "ARCHIVED" && (
                        <Button variant="outline" size="sm" disabled={busy === p.id} onClick={() => act(p, "DRAFT")}>
                          <Undo2 />
                          Restore
                        </Button>
                      )}
                      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${p.title}`} disabled={busy === p.id} onClick={() => act(p, "delete")}>
                        <Trash2 className="text-destructive" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="enquiries" className="mt-4">
          {!enquiries ? (
            <Loading />
          ) : enquiries.length === 0 ? (
            <EmptyState icon={Inbox} title="No enquiries yet" description="They appear here when someone sends one from a package page." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {enquiries.map((e) => (
                <Card key={e.id} className={cn("py-4", e.status === "NEW" && "ring-1 ring-primary/30")}>
                  <CardContent className="space-y-2 px-4 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{e.package_title ?? "Removed package"}</p>
                        <p className="text-xs text-muted-foreground">{timeAgo(e.created_at)}</p>
                      </div>
                      <NativeSelect aria-label="Enquiry status" value={e.status} onChange={(ev) => setEnquiry(e, ev.target.value as Enquiry["status"])} className="w-32">
                        <option value="NEW">In review</option>
                        <option value="CONTACTED">Contacted</option>
                        <option value="CONFIRMED">Confirmed</option>
                        <option value="CANCELLED">Cancelled</option>
                        <option value="CLOSED">Closed</option>
                      </NativeSelect>
                    </div>
                    <p>
                      {e.name} · <a href={`tel:${e.phone.replace(/\s/g, "")}`} className="text-primary hover:underline">{e.phone}</a> ·{" "}
                      <a href={`mailto:${e.email}`} className="text-primary hover:underline">{e.email}</a>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {e.travellers} traveller{e.travellers > 1 ? "s" : ""}
                      {e.travel_date && ` · from ${formatDate(e.travel_date)}`}
                    </p>
                    {(e.starting_point || e.removed.length > 0 || e.added.length > 0) && (
                      <p className="text-xs">
                        {[e.starting_point, ...e.removed.map((x) => `without ${x}`), ...e.added.map((x) => `+ ${x}`)].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    {e.estimated_total !== null && <p className="text-xs font-medium">Quoted {formatInr(e.estimated_total)} for all travellers</p>}
                    {e.message && <p className="rounded-lg bg-muted p-2 text-xs">{e.message}</p>}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {editing && (
        <PackageForm
          token={token}
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" />
      Loading…
    </div>
  );
}

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const orNull = (text: string) => text.trim() || null;

type FormState = {
  title: string; destination: string; region: string; place_code: string; category: PackageCategory; travel_types: TravelType[];
  price: string; duration_days: string; nights: string; start_city: string; best_season: string; image_url: string; photo_title: string;
  summary: string; highlights: string; itinerary: string; stay: string; transport: string; meals: string; activities: string;
  exclusions: string; extra_costs: string; agency_name: string; agency_contact: string; agency_url: string;
  agency_phone: string; agency_email: string; starts: string; discounts: string; features: string; source_url: string; source_checked: string;
};

const cells = (line: string) => line.split("|").map((c) => c.trim());

function toForm(p: TravelPackage | null): FormState {
  return {
    title: p?.title ?? "", destination: p?.destination ?? "", region: p?.region ?? "", place_code: p?.place_code ?? "",
    category: p?.category ?? "hills", travel_types: p?.travel_types ?? [], price: p ? String(p.price) : "",
    duration_days: p ? String(p.duration_days) : "3", nights: p ? String(p.nights) : "2", start_city: p?.start_city ?? "",
    best_season: p?.best_season ?? "", image_url: p?.image_url ?? "", photo_title: p?.photo_title ?? "", summary: p?.summary ?? "",
    highlights: (p?.highlights ?? []).join("\n"),
    itinerary: (p?.itinerary ?? []).map((d) => (d.detail ? `${d.title} | ${d.detail}` : d.title)).join("\n"),
    stay: (p?.inclusions.stay ?? []).join("\n"), transport: (p?.inclusions.transport ?? []).join("\n"),
    meals: (p?.inclusions.meals ?? []).join("\n"), activities: (p?.inclusions.activities ?? []).join("\n"),
    exclusions: (p?.exclusions ?? []).join("\n"), extra_costs: p?.extra_costs ?? "", agency_name: p?.agency_name ?? "",
    agency_contact: p?.agency_contact ?? "", agency_url: p?.agency_url ?? "",
    agency_phone: p?.agency_phone ?? "", agency_email: p?.agency_email ?? "",
    starts: (p?.starting_points ?? []).map((x) => [x.label, x.from_city, x.price, x.includes, x.pickup, x.drop].join(" | ")).join("\n"),
    discounts: (p?.group_discounts ?? []).map((g) => `${g.min_people} | ${g.percent}`).join("\n"),
    features: (p?.features ?? []).map((f) => [f.name, f.price, f.included ? (f.removable ? "included" : "always") : "extra", f.detail].join(" | ")).join("\n"),
    source_url: p?.source_url ?? "", source_checked: p?.source_checked ?? "",
  };
}

function toBody(f: FormState): PackageBody {
  return {
    title: f.title.trim(), destination: f.destination.trim(), region: f.region.trim(), place_code: orNull(f.place_code),
    category: f.category, travel_types: f.travel_types, price: Number(f.price.replace(/\D/g, "")) || 0,
    duration_days: Number(f.duration_days) || 1, nights: Number(f.nights) || 0, start_city: orNull(f.start_city),
    best_season: orNull(f.best_season), image_url: orNull(f.image_url), photo_title: orNull(f.photo_title), summary: f.summary.trim(),
    highlights: lines(f.highlights),
    // One day per line: "Title | what happens".
    itinerary: lines(f.itinerary).map((l, i) => {
      const [title, ...rest] = l.split("|");
      return { day: i + 1, title: title.trim(), detail: rest.join("|").trim() };
    }),
    inclusions: { stay: lines(f.stay), transport: lines(f.transport), meals: lines(f.meals), activities: lines(f.activities) },
    exclusions: lines(f.exclusions), extra_costs: orNull(f.extra_costs), agency_name: f.agency_name.trim(),
    agency_contact: orNull(f.agency_contact), agency_url: orNull(f.agency_url),
    agency_phone: orNull(f.agency_phone), agency_email: orNull(f.agency_email),
    // "Label | From city | price | travel included | pickup | drop"
    starting_points: lines(f.starts).map((l) => {
      const [label, from_city, price, includes, pickup, drop] = cells(l);
      return { label, from_city: from_city ?? "", price: Number((price ?? "").replace(/\D/g, "")) || 0, includes: includes ?? "", pickup: pickup ?? "", drop: drop ?? "" };
    }),
    // "people | percent"
    group_discounts: lines(f.discounts).map((l) => {
      const [min, pct] = cells(l);
      return { min_people: Number(min) || 0, percent: Number((pct ?? "").replace("%", "")) || 0 };
    }),
    // "Name | price | included, always or extra | detail"
    features: lines(f.features).map((l) => {
      const [name, price, kind, detail] = cells(l);
      const k = (kind ?? "included").toLowerCase();
      return { name, price: Number((price ?? "").replace(/\D/g, "")) || 0, included: k !== "extra", removable: k !== "always", detail: detail ?? "" };
    }),
    source_url: orNull(f.source_url), source_checked: orNull(f.source_checked),
  };
}

function PackageForm({ token, initial, onClose, onSaved }: { token: string; initial: TravelPackage | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<FormState>(() => toForm(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const up = (patch: Partial<FormState>) => setF((x) => ({ ...x, ...patch }));
  const text = (k: keyof FormState) => ({ value: f[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => up({ [k]: e.target.value } as Partial<FormState>) });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (initial) await api.updatePackage(token, initial.id, toBody(f));
      else await api.createPackage(token, toBody(f));
      toast(initial ? "Package updated" : "Package added as a draft", { description: initial ? undefined : "Approve it to list it." });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? `Edit ${initial.title}` : "New package"}</DialogTitle>
          <DialogDescription>Prices are per person in rupees. For lists, put one item per line. With start points, the listed price is the cheapest of them.</DialogDescription>
        </DialogHeader>
        <form id="package-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <F label="Title" id="pk-title" wide><Input id="pk-title" required minLength={3} maxLength={150} {...text("title")} /></F>
          <F label="Destination(s)" id="pk-dest"><Input id="pk-dest" required maxLength={120} placeholder="Munnar, Alappuzha" {...text("destination")} /></F>
          <F label="State or region" id="pk-region"><Input id="pk-region" required maxLength={80} {...text("region")} /></F>
          <F label="Kind of trip" id="pk-cat">
            <NativeSelect id="pk-cat" value={f.category} onChange={(e) => up({ category: e.target.value as PackageCategory })}>
              {(Object.keys(categoryLabel) as PackageCategory[]).map((c) => <option key={c} value={c}>{categoryLabel[c]}</option>)}
            </NativeSelect>
          </F>
          <F label="Place code for the destination page (optional)" id="pk-code"><Input id="pk-code" placeholder="GOI or munnar" {...text("place_code")} /></F>
          <F label="Good for" id="pk-types" wide>
            <ChipToggle selected={f.travel_types} onChange={(v) => up({ travel_types: v as TravelType[] })} options={(Object.keys(travelTypeLabel) as TravelType[]).map((t) => ({ value: t, label: travelTypeLabel[t] }))} />
          </F>
          <F label="Price per person (₹)" id="pk-price"><Input id="pk-price" required inputMode="numeric" {...text("price")} /></F>
          <div className="grid grid-cols-2 gap-3">
            <F label="Days" id="pk-days"><Input id="pk-days" type="number" min={1} max={60} required {...text("duration_days")} /></F>
            <F label="Nights" id="pk-nights"><Input id="pk-nights" type="number" min={0} max={60} required {...text("nights")} /></F>
          </div>
          <F label="Starts from" id="pk-start"><Input id="pk-start" maxLength={80} {...text("start_city")} /></F>
          <F label="Best time to go" id="pk-season"><Input id="pk-season" maxLength={120} {...text("best_season")} /></F>
          <F label="Photo URL (https, optional)" id="pk-img"><Input id="pk-img" type="url" placeholder="https://…" {...text("image_url")} /></F>
          <F label="Or a Wikipedia page for the photo" id="pk-photo"><Input id="pk-photo" placeholder="Kedarnath Temple" {...text("photo_title")} /></F>
          <F label="Summary" id="pk-sum" wide><Textarea id="pk-sum" required minLength={10} maxLength={400} {...text("summary")} /></F>
          <F label="Highlights (one per line)" id="pk-hi" wide><Textarea id="pk-hi" {...text("highlights")} /></F>
          <F label="Day by day (one day per line: Title | what happens)" id="pk-days-list" wide>
            <Textarea id="pk-days-list" rows={6} placeholder={"Arrive in Goa | Pickup and check-in\nNorth Goa tour | Forts and beaches"} {...text("itinerary")} />
          </F>
          <F label="Stay included" id="pk-stay"><Textarea id="pk-stay" {...text("stay")} /></F>
          <F label="Transport included" id="pk-tr"><Textarea id="pk-tr" {...text("transport")} /></F>
          <F label="Meals included" id="pk-meals"><Textarea id="pk-meals" {...text("meals")} /></F>
          <F label="Activities included" id="pk-act"><Textarea id="pk-act" {...text("activities")} /></F>
          <F label="Not included" id="pk-ex"><Textarea id="pk-ex" {...text("exclusions")} /></F>
          <F label="Extra costs to expect" id="pk-extra"><Textarea id="pk-extra" maxLength={400} {...text("extra_costs")} /></F>
          <F label="Agency name" id="pk-agency"><Input id="pk-agency" required maxLength={120} {...text("agency_name")} /></F>
          <F label="Agency phone or email" id="pk-contact"><Input id="pk-contact" maxLength={200} {...text("agency_contact")} /></F>
          <F label="Agency mobile (call and WhatsApp)" id="pk-phone"><Input id="pk-phone" type="tel" placeholder="+91 98765 43210" {...text("agency_phone")} /></F>
          <F label="Agency email" id="pk-mail"><Input id="pk-mail" type="email" {...text("agency_email")} /></F>
          <F label="Where you start (one per line: Label | From city | price | travel included | pickup | drop)" id="pk-starts" wide>
            <Textarea id="pk-starts" rows={4} placeholder={"Join at Leh | Leh | 21000 | Reach Leh on your own | Leh airport, day 1 | Leh airport, last day\nAll inclusive from Bengaluru | Bengaluru | 39000 | Return flights | Leh airport on arrival | Leh airport"} {...text("starts")} />
          </F>
          <F label="Features (one per line: Name | price | included, always or extra | detail)" id="pk-feat" wide>
            <Textarea id="pk-feat" rows={5} placeholder={"River rafting 16 km | 1000 | included | Grade III rapids\nCamp stay | 0 | always\nBungee jumping | 3700 | extra | Age 12+"} {...text("features")} />
          </F>
          <F label="Group discounts (one per line: people | percent)" id="pk-disc"><Textarea id="pk-disc" placeholder={"4 | 8\n8 | 12"} {...text("discounts")} /></F>
          <div className="grid gap-3">
            <F label="Source link (real operator listing)" id="pk-src"><Input id="pk-src" type="url" placeholder="https://…" {...text("source_url")} /></F>
            <F label="Checked on" id="pk-chk"><Input id="pk-chk" type="date" {...text("source_checked")} /></F>
          </div>
          <F label="Agency website" id="pk-url" wide><Input id="pk-url" type="url" placeholder="https://…" {...text("agency_url")} /></F>
          {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
        </form>
        <DialogFooter>
          <DialogClose className={buttonVariants({ variant: "outline", size: "lg" })}>Cancel</DialogClose>
          <Button type="submit" form="package-form" size="lg" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />}
            {initial ? "Save changes" : "Add as draft"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function F({ label, id, wide, children }: { label: string; id: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-1.5", wide && "sm:col-span-2")}>
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
