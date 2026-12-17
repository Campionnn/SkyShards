import { parseRatesMeta, type RatesMeta } from "./ratesMetaFile";

export { monthLabel, parseRatesMeta, rateSourceText, type RateMetaEntry, type RatesMeta } from "./ratesMetaFile";

/*
 * public/rates-meta.json (D16): where each rates.json base came from and when (shape, parser and the
 * "12 player reports, Dec 2026" label in data/ratesMetaFile.ts). Loaded on demand like the shard descriptions
 * (data/shardDescriptions.ts): nothing on first paint needs it. No React in here.
 */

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
