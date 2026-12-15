import { calculateMultipliers, getDirectCost, getEffectiveOutputQuantity } from "../services/fusionMath";
import type { Recipe, Recipes } from "../types/types";
import { keepValues, keepValueSource, type KeepValueInputs, type KeepValueSource, type PlanContext, type ShardId } from "./plan";

/**
 * The Recipes page's "What can you make with X" (S6, mockup NOTES "The holder's number"): every recipe that takes X,
 * priced for the player with nothing owned and with the player's own X, and each result's usual way, in one pass over a
 * reverse index (shard → recipes that use it) instead of one recipeOptions job per result.
 */

/** One recipe that takes a shard as an input. */
export interface RecipeUse {
  output: ShardId;
  recipe: Recipe;
}

/** One recipe that takes X, priced per result shard made. */
export interface ShardUse {
  output: ShardId;
  /** The data's recipe (of a mirrored pair, the first in data order); key it like recipeUtils: output + sorted inputs + output quantity. */
  recipe: Recipe;
  /** The other input; X itself for X + X. */
  partner: ShardId;
  /** Every input at its min cost (nothing owned): (Σ minCost × fuse amount + craft penalty) / effective output. */
  unitCost: number;
  /**
   * With your X: every copy of X at the keep value (`ShardUses.keepValue`), the partner at its min cost (nothing for
   * X + X: both copies are yours): (minCost(partner) × fuse(partner) + keepValue × fuse(X) × copies + craft penalty)
   * / effective output. Finite even when X itself can't be bought or made.
   */
  held: number;
  /** X used per result shard made: fuse(X) × copies of X / effective output (per fusion: fuse(X) × copies). */
  xPerShard: number;
}

/** How a result shard is made today. */
export interface ResultWay {
  /**
   * Its usual (best) way per shard: the cheapest of its recipes (inputs at their min cost, nothing owned) and getting it
   * directly; `recipe` null = directly. Ties go to the first recipe in data order, directly last (recipeOptions' order).
   */
  best: { unitCost: number; recipe: Recipe | null };
  /** The calculator's pick (the context's choice, recipe overrides included); null = directly. */
  chosen: Recipe | null;
  /** Coin mode (Normal): what buying one costs (its direct cost); null in time mode or when the Bazaar doesn't sell it. */
  bazaar: number | null;
}

export interface ShardUses {
  /** X's min cost (the context's solve, pins included); Infinity for an unknown shard. */
  minCost: number;
  /** λ, what one of your X is counted at (engine/plan/keepValue, decision D5), never above X's min cost. */
  keepValue: number;
  /** The rule `keepValue` came from: X's fusion line is maxed (0), its sell price after tax (coin mode), or the share of its min cost. */
  keepSource: KeepValueSource;
  /** Every recipe that takes X, mirrored pairs once, in data order (by output, then its recipes). */
  uses: ShardUse[];
  /** Every result shard of `uses`, in first-use order. */
  results: Map<ShardId, ResultWay>;
}

const useIndexes = new WeakMap<Recipes, Map<ShardId, RecipeUse[]>>();

/**
 * Shard → every recipe that takes it as an input, built once per shared recipe graph (memoised on the `Recipes` object,
 * engineData `sharedRecipes`). Order: the graph's (outputs, then each output's recipes). A mirrored pair (same output,
 * same inputs in either order, same output quantity) counts once, the first in data order: recipeUtils' dedup key.
 */
export const recipeUses = (recipes: Recipes): ReadonlyMap<ShardId, readonly RecipeUse[]> => {
  let index = useIndexes.get(recipes);
  if (!index) {
    index = new Map();
    for (const output in recipes) {
      const seen = new Set<string>();
      for (const recipe of recipes[output]) {
        const [a, b] = recipe.inputs;
        const key = `${a < b ? a : b}+${a < b ? b : a}x${recipe.outputQuantity}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const use: RecipeUse = { output, recipe };
        for (const input of a === b ? [a] : [a, b]) {
          const list = index.get(input);
          if (list) list.push(use);
          else index.set(input, [use]);
        }
      }
    }
    useIndexes.set(recipes, index);
  }
  return index;
};

/** `shardId`'s uses on the context's solve, with X valued as `keep` says (the job's valuation, engine.ts `keepInputsFor`). */
export const shardUses = (ctx: PlanContext, shardId: ShardId, keep: KeepValueInputs): ShardUses => {
  const { data, params, minCosts, choices } = ctx;
  const x = data.shards[shardId];
  if (!x) return { minCost: Infinity, keepValue: 0, keepSource: "share", uses: [], results: new Map() };

  const { craftPenalty, crocodileMultiplier } = calculateMultipliers(params);
  const coinMode = params.rateAsCoinValue;
  const minCost = minCosts.get(shardId) ?? Infinity;
  // Your X is worth at most what another one costs (you could make or buy one instead of spending yours).
  const lambda = keepValues(keep)(shardId);
  const keepValue = Number.isFinite(minCost) ? Math.min(lambda, minCost) : lambda;

  // recipeOptions' arithmetic, term for term, so the numbers match the sheet's and the inspector's.
  const unitCost = (recipe: Recipe): number => {
    const [a, b] = recipe.inputs;
    const total = (minCosts.get(a) ?? Infinity) * data.shards[a].fuse_amount + (minCosts.get(b) ?? Infinity) * data.shards[b].fuse_amount + craftPenalty;
    return total / getEffectiveOutputQuantity(recipe, crocodileMultiplier);
  };

  const resultWay = (output: ShardId): ResultWay => {
    let best: ResultWay["best"] | null = null;
    for (const recipe of data.recipes[output] ?? []) {
      const cost = unitCost(recipe);
      if (!best || cost < best.unitCost) best = { unitCost: cost, recipe };
    }
    const direct = getDirectCost(data.shards[output], coinMode);
    if (!best || direct < best.unitCost) best = { unitCost: direct, recipe: null };
    return { best, chosen: choices.get(output)?.recipe ?? null, bazaar: coinMode && Number.isFinite(direct) ? direct : null };
  };

  const uses: ShardUse[] = [];
  const results = new Map<ShardId, ResultWay>();
  for (const { output, recipe } of recipeUses(data.recipes).get(shardId) ?? []) {
    const [a, b] = recipe.inputs;
    const copies = (a === shardId ? 1 : 0) + (b === shardId ? 1 : 0);
    const partner = a === shardId ? b : a;
    const effective = getEffectiveOutputQuantity(recipe, crocodileMultiplier);
    const partnerCost = partner === shardId ? 0 : (minCosts.get(partner) ?? Infinity) * data.shards[partner].fuse_amount;
    uses.push({
      output,
      recipe,
      partner,
      unitCost: unitCost(recipe),
      held: (partnerCost + keepValue * x.fuse_amount * copies + craftPenalty) / effective,
      xPerShard: (x.fuse_amount * copies) / effective,
    });
    if (!results.has(output)) results.set(output, resultWay(output));
  }

  return { minCost, keepValue, keepSource: keepValueSource(keep, shardId), uses, results };
};
