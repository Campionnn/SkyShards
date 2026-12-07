import { useEffect, useSyncExternalStore } from "react";
import type { ShardDescriptions } from "../types/shardDescription";
import { loadShardDescriptions, shardDescriptionsSnapshot, subscribeShardDescriptions } from "./shardDescriptions";

/**
 * Every shard's description, or null while loading (the first caller starts the load).
 * Show the shard's name and no description text meanwhile; it usually arrives before
 * anyone can hover a tooltip.
 */
export const useShardDescriptions = (): ShardDescriptions | null => {
  const current = useSyncExternalStore(subscribeShardDescriptions, shardDescriptionsSnapshot, shardDescriptionsSnapshot);
  useEffect(() => {
    if (!current) loadShardDescriptions().catch(() => undefined);
  }, [current]);
  return current;
};
