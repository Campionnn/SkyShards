import { useEffect, useSyncExternalStore } from "react";
import { loadRatesMeta, ratesMetaSnapshot, subscribeRatesMeta, type RateMetaEntry } from "../../data/ratesMeta";
import { loadRatesSummary, playersFor, ratesSummarySnapshot, subscribeRatesSummary } from "../rates/ratesClient";

// The sheet's "Report my rate" data (D16 RR-01 / RR-02). Both files are fetched when a sheet (dialog or shard page) shows
// the section that needs them, never on first paint, and once per page (ratesMeta / ratesClient cache them).

/** Where the shard's base rate comes from (public/rates-meta.json, RR-01); null until it has loaded, when it failed, or without an entry. */
export const useRateMetaEntry = (internalId: string | null): RateMetaEntry | null => {
  const meta = useSyncExternalStore(subscribeRatesMeta, ratesMetaSnapshot, () => null);
  useEffect(() => {
    // A failed load shows no provenance; the next sheet asks again.
    if (internalId) loadRatesMeta().catch(() => undefined);
  }, [internalId]);
  return internalId ? (meta?.[internalId] ?? null) : null;
};

/** Players who reported the shard (any method, RR-02); null while the public summary loads or when it failed. */
export const useReportedPlayers = (internalId: string | null): number | null => {
  const summary = useSyncExternalStore(subscribeRatesSummary, ratesSummarySnapshot, () => null);
  useEffect(() => {
    if (internalId) void loadRatesSummary();
  }, [internalId]);
  return internalId && summary ? playersFor(summary, internalId) : null;
};
