import { useCallback, useEffect, useState } from "react";
import { loadShardDescriptions } from "../../data/shardDescriptions";
import { DataService } from "../../services";
import type { ShardDescriptions } from "../../types/shardDescription";
import type { ShardWithDirectInfo } from "../../types/types";
import type { PriceKind } from "./model";

// The page's data: the shards with their default rates (rates.json; 0 = no base rate, a Fuse shard) and the descriptions
// (the search, the effect line, the lore), loaded together with Retry; and one price source's live Bazaar prices, loaded
// only in price mode (Ironmen never fetch the Bazaar here; judge P1-7).

export type LoadStatus = "loading" | "ready" | "error";

export interface ShardsData {
  status: LoadStatus;
  shards: ShardWithDirectInfo[];
  /** rates.json: 0 = no base rate (Fuse shards). */
  defaults: Readonly<Record<string, number>>;
  descriptions: ShardDescriptions | null;
  retry: () => void;
}

interface Loaded {
  shards: ShardWithDirectInfo[];
  defaults: Record<string, number>;
  descriptions: ShardDescriptions;
}

const EMPTY_SHARDS: ShardWithDirectInfo[] = [];
const NO_RATES: Record<string, number> = {};

/** Fetched once per page load (DataService and the descriptions cache their files; a failure is retried). */
const loadAll = async (): Promise<Loaded> => {
  const data = DataService.getInstance();
  const [shards, defaults, descriptions] = await Promise.all([data.loadShards(), data.loadDefaultRates(), loadShardDescriptions()]);
  return {
    shards: shards.map((shard) => ({ ...shard, rate: defaults[shard.id] || 0, isDirect: (defaults[shard.id] || 0) > 0 })),
    defaults,
    descriptions,
  };
};

/** The shards, their default rates and descriptions; `retry` loads again after an error. */
export const useShardsData = (): ShardsData => {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadAll().then(
      (result) => live && setLoaded(result),
      (error: unknown) => {
        console.error("Failed to load the shards:", error);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  return {
    status: loaded ? "ready" : failed ? "error" : "loading",
    shards: loaded?.shards ?? EMPTY_SHARDS,
    defaults: loaded?.defaults ?? NO_RATES,
    descriptions: loaded?.descriptions ?? null,
    retry,
  };
};

export interface LivePrices {
  status: LoadStatus;
  /** Shard id → the live price; a shard missing from the Bazaar (or one side empty) has none. */
  prices: Readonly<Record<string, number>>;
  retry: () => void;
}

const NO_PRICES: Record<string, number> = {};

/** One source's live Bazaar prices, loaded while `enabled` (price mode) and kept per source for the visit. */
export const useLivePrices = (source: PriceKind, enabled: boolean): LivePrices => {
  const [loaded, setLoaded] = useState<Partial<Record<PriceKind, Record<string, number>>>>({});
  const [failed, setFailed] = useState<Partial<Record<PriceKind, boolean>>>({});
  const [attempt, setAttempt] = useState(0);
  const have = loaded[source] !== undefined;
  useEffect(() => {
    if (!enabled || have) return;
    let live = true;
    DataService.getInstance()
      .loadShardCosts(source === "instantBuy")
      .then(
        (prices) => {
          if (!live) return;
          setLoaded((current) => ({ ...current, [source]: prices }));
          setFailed((current) => ({ ...current, [source]: false }));
        },
        (error: unknown) => {
          console.error("Failed to load Bazaar prices:", error);
          if (live) setFailed((current) => ({ ...current, [source]: true }));
        },
      );
    return () => {
      live = false;
    };
  }, [source, enabled, have, attempt]);
  const retry = useCallback(() => {
    setFailed({});
    setAttempt((n) => n + 1);
  }, []);
  return { status: have ? "ready" : failed[source] ? "error" : "loading", prices: loaded[source] ?? NO_PRICES, retry };
};
