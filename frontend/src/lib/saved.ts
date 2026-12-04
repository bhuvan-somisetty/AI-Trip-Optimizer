"use client";

import { useEffect, useSyncExternalStore } from "react";
import * as api from "@/lib/api";
import type { SavedItem, SavedItemBody, SavedKind } from "@/lib/api";

/**
 * The signed-in user's saved recommendations (GET /saved), loaded once and shared by every Save
 * button and the Saved page, so a bookmark made on one page shows as saved everywhere at once.
 */
type SavedState = { token: string | null; items: SavedItem[]; loaded: boolean; error: string | null };

let state: SavedState = { token: null, items: [], loaded: false, error: null };
const listeners = new Set<() => void>();
const EMPTY: SavedState = { token: null, items: [], loaded: false, error: null };

function set(patch: Partial<SavedState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

let loading: Promise<void> | null = null;

export function loadSaved(token: string, force = false) {
  if (!force && state.token === token && (state.loaded || loading)) return loading ?? Promise.resolve();
  if (state.token !== token) set({ token, items: [], loaded: false, error: null });
  loading = api
    .listSaved(token)
    .then((items) => set({ items, loaded: true, error: null }))
    .catch((e) => set({ loaded: true, error: (e as Error).message }))
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Saved items for this token; loads them the first time. */
export function useSaved(token: string | undefined) {
  const snap = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  useEffect(() => {
    if (token) void loadSaved(token);
  }, [token]);
  return snap.token === token ? snap : EMPTY;
}

export function findSaved(items: SavedItem[], kind: SavedKind, ref: string) {
  return items.find((i) => i.kind === kind && i.ref === ref);
}

export async function save(token: string, body: SavedItemBody) {
  const item = await api.saveItem(token, body);
  set({ items: [item, ...state.items.filter((i) => i.id !== item.id)] });
  return item;
}

export async function unsave(token: string, itemId: string) {
  await api.removeSaved(token, itemId);
  set({ items: state.items.filter((i) => i.id !== itemId) });
}
