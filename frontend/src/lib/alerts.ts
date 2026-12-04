"use client";

import { useEffect, useSyncExternalStore } from "react";
import { CalendarHeart, Luggage, Plane, type LucideIcon } from "lucide-react";
import * as api from "@/lib/api";
import type { TravelAlert } from "@/lib/api";

/**
 * Travel alerts (GET /notifications): festival rushes coming up, trips not booked yet, new packages
 * that match the user's interests. Shared by the bell and the Notifications page, and checked again
 * every few minutes while the app is open.
 */
type AlertState = { token: string | null; items: TravelAlert[]; unread: number; loaded: boolean; error: string | null };

export const ALERT_ICON: Record<string, LucideIcon> = { festival: CalendarHeart, trip: Plane, package: Luggage };

const EMPTY: AlertState = { token: null, items: [], unread: 0, loaded: false, error: null };
let state: AlertState = EMPTY;
const listeners = new Set<() => void>();
const REFRESH_MS = 10 * 60 * 1000;

function set(patch: Partial<AlertState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function loadAlerts(token: string) {
  if (state.token !== token) set({ ...EMPTY, token });
  return api
    .listAlerts(token)
    .then(({ items, unread }) => state.token === token && set({ items, unread, loaded: true, error: null }))
    .catch((e) => state.token === token && set({ loaded: true, error: (e as Error).message }));
}

/** The alerts for this token, loaded on first use and refreshed every 10 minutes. */
export function useAlerts(token: string | undefined) {
  const snap = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  useEffect(() => {
    if (!token) return;
    void loadAlerts(token);
    const timer = setInterval(() => void loadAlerts(token), REFRESH_MS);
    return () => clearInterval(timer);
  }, [token]);
  return snap.token === token ? snap : EMPTY;
}

export async function readAlert(token: string, alertId: string) {
  const was = state.items.find((a) => a.id === alertId);
  if (!was || was.read) return;
  set({ items: state.items.map((a) => (a.id === alertId ? { ...a, read: true } : a)), unread: Math.max(0, state.unread - 1) });
  await api.markAlertRead(token, alertId).catch(() => undefined);
}

export async function readAllAlerts(token: string) {
  set({ items: state.items.map((a) => ({ ...a, read: true })), unread: 0 });
  await api.markAllAlertsRead(token).catch(() => undefined);
}
