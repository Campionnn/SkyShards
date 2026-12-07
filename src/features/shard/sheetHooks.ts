import { createContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useShards } from "../../hooks/useShards";
import type { Shard } from "../../types/types";

/**
 * The level of the sheet's section titles: h3 under the dialog's h2, h2 under the shard page's h1 (no skipped level).
 * SheetBody provides it; Section reads it.
 */
export const SectionLevelContext = createContext<2 | 3>(3);

/** Below this width a label opens the dialog straight away (phones); from it up, the peek at the label. */
export const PEEK_MEDIA = "(min-width: 640px)";

/** Whether the media query matches now (outside React: in an event handler). */
export const mediaMatches = (query: string): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;

/** A media query as state. */
export const useMediaQuery = (query: string): boolean =>
  useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => mediaMatches(query),
    () => false,
  );

/** The current time, ticking every `intervalMs` while mounted (the Bazaar's age). */
export const useNow = (intervalMs = 5000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
};

export interface ShardIndex {
  list: readonly Shard[];
  byId: Readonly<Record<string, Shard>>;
  /** Lower-case name → shard: shard names in lore lines become labels. */
  byName: ReadonlyMap<string, Shard>;
}

/** The shard list with lookups by id and by name. */
export const useShardIndex = (): ShardIndex => {
  const { shards } = useShards();
  return useMemo(
    () => ({ list: shards, byId: Object.fromEntries(shards.map((s) => [s.id, s])), byName: new Map(shards.map((s) => [s.name.toLowerCase(), s])) }),
    [shards],
  );
};
