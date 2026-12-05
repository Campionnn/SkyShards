import type { ShardDescriptions } from "../types/shardDescription";

/*
 * src/desc.json (titles, descriptions and How to Hunt lore for every shard, ~486 KB) is
 * loaded on demand in its own chunk instead of riding in the entry chunk: nothing on
 * first paint needs it, only tooltips, search and the Shards page. Components read it
 * through `useShardDescriptions` (data/useShardDescriptions.ts, re-renders once it
 * arrives); plain code reads the snapshot, which is null until then.
 *
 * No React in here: utilities import this, and the engine worker imports utilities.
 */

let descriptions: ShardDescriptions | null = null;
let pending: Promise<ShardDescriptions> | null = null;
const listeners = new Set<() => void>();

/** Loads the descriptions once (a failed load can be retried) and resolves with them. */
export const loadShardDescriptions = (): Promise<ShardDescriptions> => {
  pending ??= import("../desc.json").then(
    (module) => {
      descriptions = module.default as unknown as ShardDescriptions;
      for (const listener of listeners) listener();
      return descriptions;
    },
    (error: unknown) => {
      pending = null;
      throw error;
    },
  );
  return pending;
};

/** The descriptions, or null while they haven't loaded yet. */
export const shardDescriptionsSnapshot = (): ShardDescriptions | null => descriptions;

/** Called once the descriptions have loaded. Returns the unsubscribe function. */
export const subscribeShardDescriptions = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
