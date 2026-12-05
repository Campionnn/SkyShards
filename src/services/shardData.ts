import type { CalculationParams, Data, FusionJson, Recipes, Shard, Shards } from "../types/types";
import { calculateMultipliers } from "./fusionMath";
import { effectiveRate } from "./rateModel";

/**
 * What buildData stores as a shard's `rate`: the Bazaar price in coin mode (Infinity when
 * there is none), otherwise its hourly rate from the rate model.
 */
export const shardRate = (
  shardId: string,
  shard: Pick<Shard, "internal_id" | "rarity">,
  defaultRate: number | undefined,
  params: CalculationParams,
  multipliers = calculateMultipliers(params),
): number =>
  params.rateAsCoinValue
    ? (params.customRates[shardId] ?? Infinity)
    : effectiveRate({ id: shardId, internal_id: shard.internal_id, rarity: shard.rarity }, defaultRate, params, multipliers).rate;

/**
 * Turns the raw fusion-data.json into the graph the engine runs on: recipes flattened
 * per output shard (tagged reptile if any input is in a Reptile family), and every
 * shard given its effective rate for these params (`shardRate`).
 */
export const buildData = (fusionJson: FusionJson, defaultRates: Record<string, number>, params: CalculationParams): Data => {
  const recipes: Recipes = {};
  for (const outputShard in fusionJson.recipes) {
    recipes[outputShard] = [];
    for (const qtyStr in fusionJson.recipes[outputShard]) {
      const outputQuantity = parseInt(qtyStr);
      for (const inputs of fusionJson.recipes[outputShard][qtyStr]) {
        const isReptile = inputs.some((input) => fusionJson.shards[input].family.includes("Reptile"));
        recipes[outputShard].push({ inputs, outputQuantity, isReptile });
      }
    }
  }

  const multipliers = calculateMultipliers(params);
  const shards: Shards = {};
  for (const shardId in fusionJson.shards) {
    const shard = fusionJson.shards[shardId];
    shards[shardId] = { ...shard, id: shardId, rate: shardRate(shardId, shard, defaultRates[shardId], params, multipliers) };
  }

  return { recipes, shards };
};
