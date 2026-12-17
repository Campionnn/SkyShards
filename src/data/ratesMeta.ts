import type { AcquisitionMethod } from "./shardSourceTypes";

/*
 * public/rates-meta.json (D16, docs/revamp/rate-reports.md §4.5): where each rates.json base came from and when.
 * Keyed by internal id (renumber-safe); rates.json keeps its shape for DataService and Profits. Written by
 * scripts/seed-rates-meta.ts (hand-set rates, once) and `scripts/rate-review.ts --apply` (bases from player reports).
 * The shard sheet's base row reads it: "Base rate · Pocket Black Hole · 12 player reports, Dec 2026".
 *
 * Loaded on demand like the shard descriptions (data/shardDescriptions.ts): nothing on first paint needs it.
 * No React in here.
 */

export interface RateMetaEntry {
  /** How the base was measured (the shard's `rateMethod` when it was set). */
  method: AcquisitionMethod;
  /** "reports": the median of player reports (a true base, Q4); "hand": set by hand before D16. */
  source: "reports" | "hand";
  /** YYYY-MM: the newest report behind the base, or when the hand-set number last changed. */
  month: string;
  /** Players behind a reported base. */
  players?: number;
  /** p25–p75 of their bases. */
  spread?: [number, number];
}

/** Internal id → where its rates.json base came from. */
export type RatesMeta = Record<string, RateMetaEntry>;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;
const isRate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** One entry, or null when it isn't one (the file is hand-reviewed, but a bad line must not break the sheet). */
const parseEntry = (value: unknown): RateMetaEntry | null => {
  if (!isObject(value)) return null;
  const { method, source, month, players, spread } = value;
  if (typeof method !== "string" || !method || (source !== "reports" && source !== "hand") || typeof month !== "string" || !MONTH.test(month)) return null;
  const entry: RateMetaEntry = { method: method as AcquisitionMethod, source, month };
  if (isCount(players)) entry.players = players;
  if (Array.isArray(spread) && spread.length === 2 && isRate(spread[0]) && isRate(spread[1])) entry.spread = [spread[0], spread[1]];
  return entry;
};

/** The file's entries; anything malformed is left out. */
export const parseRatesMeta = (json: unknown): RatesMeta => {
  const meta: RatesMeta = {};
  if (!isObject(json)) return meta;
  for (const [internalId, value] of Object.entries(json)) {
    const entry = parseEntry(value);
    if (entry) meta[internalId] = entry;
  }
  return meta;
};

/** "Dec 2026" for "2026-12". */
export const monthLabel = (month: string): string => {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};

/** Where a base came from, for the sheet's base row: "12 player reports, Dec 2026" / "hand-set, Aug 2025". */
export const rateSourceText = (entry: RateMetaEntry): string => {
  const when = monthLabel(entry.month);
  if (entry.source === "hand") return `hand-set, ${when}`;
  const players = entry.players ?? 0;
  return `${players.toLocaleString("en-US")} player report${players === 1 ? "" : "s"}, ${when}`;
};

let meta: RatesMeta | null = null;
let pending: Promise<RatesMeta> | null = null;
const listeners = new Set<() => void>();

/** Loads public/rates-meta.json once (a failed load can be retried) and resolves with it. */
export const loadRatesMeta = (): Promise<RatesMeta> => {
  pending ??= fetch(`${import.meta.env.BASE_URL}rates-meta.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`rates-meta.json: HTTP ${response.status}`);
      return response.json() as Promise<unknown>;
    })
    .then(
      (json) => {
        meta = parseRatesMeta(json);
        for (const listener of listeners) listener();
        return meta;
      },
      (error: unknown) => {
        pending = null;
        throw error;
      },
    );
  return pending;
};

/** The entries, or null while they haven't loaded yet. */
export const ratesMetaSnapshot = (): RatesMeta | null => meta;

/** Called once the entries have loaded. Returns the unsubscribe function. */
export const subscribeRatesMeta = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
