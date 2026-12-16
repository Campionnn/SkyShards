import { getDirectCost } from "../services/fusionMath";
import type { CalculationParams, RecipeOverride, Shards } from "../types/types";

// Which pinned recipes (recipe overrides) can apply under a set of settings. Kept apart from engine.ts so the main thread (the
// shared view counts the pins a link's settings leave without a source) reads the same rule without the engine's imports.

/**
 * Whether these settings give the shard a direct source: Ironman a rate above 0 (after custom rates; Exclude Chameleon
 * takes Chameleon's away), Normal a price. Without one, getting it directly costs Infinity.
 */
export const hasDirectSource = (shards: Shards, shardId: string, { rateAsCoinValue }: Pick<CalculationParams, "rateAsCoinValue">): boolean => {
  const shard = shards[shardId];
  return shard !== undefined && Number.isFinite(getDirectCost(shard, rateAsCoinValue));
};

/**
 * A "farm / buy it directly" pin on a shard these settings give no direct source (a Normal "Buy instead" taken to Ironman,
 * Exclude Chameleon, a custom rate of 0) would price the shard, and everything made from it, at Infinity: such a pin can't
 * apply. Recipe pins always can.
 */
export const pinApplies = (shards: Shards, override: RecipeOverride, params: Pick<CalculationParams, "rateAsCoinValue">): boolean =>
  override.recipe !== null || hasDirectSource(shards, override.shardId, params);

/** The pins that apply under these settings (`overrides` itself when all do). */
export const applicablePins = (shards: Shards, overrides: RecipeOverride[], params: Pick<CalculationParams, "rateAsCoinValue">): RecipeOverride[] =>
  overrides.every((override) => pinApplies(shards, override, params)) ? overrides : overrides.filter((override) => pinApplies(shards, override, params));
