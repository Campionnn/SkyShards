import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { loadShardDescriptions, shardDescriptionsSnapshot, subscribeShardDescriptions } from "../../data/shardDescriptions";
import { DataService } from "../../services";
import type { Shard } from "../../types/types";
import { createShardSearchIndex, emptyShardSearchResult, searchShardIndex, type ShardSearchOptions, type ShardSearchResult } from "./shardSearch";

// The header search is on every page, and content pages (Guide, About, Privacy) deliberately don't load fusion-data.json
// (hooks/useShardIconPreload.ts). So unlike `useShards`, which loads on mount, the search loads the shard list (the
// same DataService cache, so the same array and one index) and the attribute titles (desc.json) only once someone
// searches: on the first letter typed, while `active`, or on `prefetchShardSearch()` (call it on focus / open).

let shards: Shard[] | null = null;
let pending: Promise<Shard[]> | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => shards;

/** Loads the shard list once (a failed load can be retried). */
const loadSearchShards = (): Promise<Shard[]> => {
  pending ??= DataService.getInstance()
    .loadShards()
    .then(
      (loaded) => {
        shards = loaded;
        for (const listener of listeners) listener();
        return loaded;
      },
      (error: unknown) => {
        pending = null;
        throw error;
      },
    );
  return pending;
};

/** Starts loading what the search needs (the shard list, then the attribute titles) without waiting for it. */
export const prefetchShardSearch = (): void => {
  loadSearchShards().catch(() => undefined);
  loadShardDescriptions().catch(() => undefined);
};

export interface UseShardSearchOptions extends ShardSearchOptions {
  /** Load the data even while the query is empty (the field has focus, the panel is open). */
  active?: boolean;
}

export interface ShardSearchState extends ShardSearchResult<Shard> {
  /**
   * "idle": nothing asked for yet (no query, not active). "loading": the shard list isn't in yet (show neither hits nor
   * "No shard matches"). "error": it failed to load (`retry`). "ready": the result is real.
   */
  status: "idle" | "loading" | "ready" | "error";
  /** Attribute titles are in; until then (they load after the list) titles don't match. */
  hasTitles: boolean;
  /** Loads the shard list again after an error. */
  retry: () => void;
}

/**
 * The global search over every shard: ranked hits grouped by rarity, with the best match to make active
 * (`searchShardIndex`). Memoised on the query and the data; titles join in once they arrive.
 */
export const useShardSearch = (query: string, { active = false, perGroup, limit, flat }: UseShardSearchOptions = {}): ShardSearchState => {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  // The snapshot only: reading the titles must not start their load before anyone searches (useShardDescriptions would).
  const titles = useSyncExternalStore(subscribeShardDescriptions, shardDescriptionsSnapshot, shardDescriptionsSnapshot);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const wanted = active || query.trim() !== "";

  useEffect(() => {
    if (!wanted) return;
    let live = true;
    loadSearchShards().catch((error: unknown) => {
      console.error("Failed to load shards for the search:", error);
      if (live) setFailed(true);
    });
    // Names, ids and internal ids work without the titles.
    loadShardDescriptions().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [wanted, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  const index = useMemo(() => (list ? createShardSearchIndex(list, titles) : null), [list, titles]);
  const result = useMemo(
    () => (index ? searchShardIndex(index, query, { perGroup, limit, flat }) : emptyShardSearchResult<Shard>(query)),
    [index, query, perGroup, limit, flat],
  );
  const status = list ? "ready" : failed ? "error" : wanted ? "loading" : "idle";
  return useMemo(() => ({ ...result, status, hasTitles: titles !== null, retry }), [result, status, titles, retry]);
};
