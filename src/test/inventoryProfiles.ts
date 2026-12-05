import { maxQuantityForRarity } from "../constants";
import type { Data } from "../types/types";

/**
 * Seeded inventory profiles for the inventory property suite
 * (src/services/inventoryProperties.test.ts). Everything here is deterministic for a
 * seed, so a failing property names a case that reproduces exactly.
 */

/**
 * Park–Miller "minimal standard" generator, the one attributeOptimizer.test.ts uses:
 * the same seed gives the same sequence on every machine. `seed` must be in
 * [1, 2^31 − 2].
 */
export const seededRandom = (seed: number): (() => number) => {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
};

/** Attribute cap (shards fused to max) for a shard's rarity. */
export const attributeCap = (data: Data, shardId: string): number => maxQuantityForRarity(data.shards[shardId].rarity);

export interface RandomProfile {
  /** shard id → shards fused into its attribute. */
  attributes: Map<string, number>;
  /** shard id → owned count; only positive counts. */
  inventory: Map<string, number>;
}

export interface ProfileShape {
  /** Share of attributes left unfinished (the rest are maxed). */
  unfinishedShare?: number;
  /** Share of shards owned at all. */
  ownedShare?: number;
  /** Owned counts are uniform in [1, maxOwned]. */
  maxOwned?: number;
}

/**
 * A pseudo-random player: some attributes unfinished, a spread of owned shards. With the
 * default shape this is exactly `randomProfile` from attributeOptimizer.test.ts (same
 * draws in the same order), so a seed means the same profile in both suites.
 */
export const randomProfile = (data: Data, seed: number, { unfinishedShare = 0.33, ownedShare = 0.5, maxOwned = 150 }: ProfileShape = {}): RandomProfile => {
  const ids = Object.keys(data.shards).sort();
  const random = seededRandom(seed);
  const attributes = new Map(
    ids.map((shardId) => [shardId, random() < unfinishedShare ? Math.floor(random() * attributeCap(data, shardId)) : attributeCap(data, shardId)]),
  );
  const inventory = new Map(ids.filter(() => random() < ownedShare).map((shardId) => [shardId, 1 + Math.floor(random() * maxOwned)]));
  return { attributes, inventory };
};

/** Every attribute maxed: every shard is "freely usable", so owned shards are worth keeping for nothing. */
export const maxedAttributes = (data: Data): Map<string, number> => new Map(Object.keys(data.shards).map((shardId) => [shardId, attributeCap(data, shardId)]));

export interface InventoryCase {
  seed: number;
  target: string;
  quantity: number;
  profile: RandomProfile;
}

/**
 * `count` seeded cases: a target from `targets` (sorted ids), a quantity (1, 7, the
 * attribute cap or uniform in between) and a profile seeded from the same seed.
 */
export const randomCases = (data: Data, targets: readonly string[], count: number, baseSeed: number, shape: ProfileShape = {}): InventoryCase[] => {
  const cases: InventoryCase[] = [];
  for (let k = 0; k < count; k++) {
    const seed = baseSeed + k * 7919;
    const random = seededRandom(seed);
    const target = targets[Math.floor(random() * targets.length)];
    const cap = attributeCap(data, target);
    const quantities = [1, 7, cap, 1 + Math.floor(random() * cap)];
    const quantity = quantities[Math.floor(random() * quantities.length)];
    cases.push({ seed, target, quantity, profile: randomProfile(data, seed, shape) });
  }
  return cases;
};

/** `map[key] += quantity`. */
export const addTo = (map: Map<string, number>, key: string, quantity: number): void => {
  map.set(key, (map.get(key) ?? 0) + quantity);
};

/** Per-key sum of several maps. */
export const sumMaps = (maps: Iterable<ReadonlyMap<string, number>>): Map<string, number> => {
  const total = new Map<string, number>();
  for (const map of maps) for (const [key, quantity] of map) addTo(total, key, quantity);
  return total;
};

/** Sum of a map's values. */
export const sumValues = (map: ReadonlyMap<string, number>): number => [...map.values()].reduce((sum, quantity) => sum + quantity, 0);

/** Map → `[key, value][]` sorted by key, without zero entries: a stable, comparable form. */
export const nonZeroEntries = (map: ReadonlyMap<string, number>): [string, number][] =>
  [...map].filter(([, quantity]) => quantity !== 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
