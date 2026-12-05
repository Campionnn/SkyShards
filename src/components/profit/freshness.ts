import { useEffect, useState } from "react";

/* How old the Bazaar prices on the Profits page are. */

/** Hypixel refreshes the Bazaar about once a minute; older prices are refetched when the tab is focused again. */
export const STALE_AFTER_MS = 60_000;

/** "just now", "45s ago", "3m ago", "2h ago". */
export const formatAge = (ms: number) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m ago` : `${Math.round(minutes / 60)}h ago`;
};

/**
 * How old prices last updated at `updatedAt` are at `now`, for "… from 3m ago"; null when the Bazaar
 * didn't say when it was updated (pages-audit C2: unknown, not "just now").
 */
export const pricesAge = (updatedAt: number | null, now: number): string | null => (updatedAt === null ? null : formatAge(now - updatedAt));

/** Prices of unknown age are treated as stale. */
export const isStale = (updatedAt: number | null, now: number) => updatedAt === null || now - updatedAt > STALE_AFTER_MS;

/** The current time, updated every few seconds while mounted. */
export const useNow = (intervalMs: number) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
};
