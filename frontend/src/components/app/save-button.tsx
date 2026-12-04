"use client";

import { useState } from "react";
import { Bookmark, BookmarkCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SavedItemBody } from "@/lib/api";
import { findSaved, save, unsave, useSaved } from "@/lib/saved";
import { useStore } from "@/lib/store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/**
 * Bookmarks a destination, package, hotel, restaurant or itinerary to My Saved (POST /saved), or
 * removes it again. Hidden outside API mode, where nothing can be saved to an account.
 */
export function SaveButton({ item, compact, className }: { item: SavedItemBody; compact?: boolean; className?: string }) {
  const session = useStore().session;
  const token = session?.mode === "api" ? session.token : undefined;
  const { items, loaded } = useSaved(token);
  const [busy, setBusy] = useState(false);
  if (!token) return null;
  const saved = findSaved(items, item.kind, item.ref);
  const label = saved ? `Remove ${item.title} from saved` : `Save ${item.title}`;

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!token || busy) return;
    setBusy(true);
    try {
      if (saved) {
        await unsave(token, saved.id);
        toast("Removed from saved");
      } else {
        await save(token, item);
        toast("Saved", { description: "Find it any time under My Saved." });
      }
    } catch (err) {
      toast(saved ? "Couldn't remove it" : "Couldn't save it", { description: (err as Error).message, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const Icon = busy || !loaded ? Loader2 : saved ? BookmarkCheck : Bookmark;
  return (
    <Button
      type="button"
      variant={saved ? "secondary" : "outline"}
      size={compact ? "icon-sm" : "sm"}
      onClick={toggle}
      disabled={busy || !loaded}
      aria-pressed={!!saved}
      aria-label={label}
      title={label}
      className={cn(saved && "text-primary", className)}
    >
      <Icon className={cn(busy || !loaded ? "animate-spin" : "", saved && "fill-current")} />
      {!compact && (saved ? "Saved" : "Save")}
    </Button>
  );
}
