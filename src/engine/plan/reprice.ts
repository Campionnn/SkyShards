import { areRecipesEqual, calculateMultipliers } from "../../services/fusionMath";
import { findCycleNodesIfNeeded } from "../../services/minCostSolver";
import type { Data, Recipe, Recipes } from "../../types/types";
import type { PlanContext, ShardId } from "./types";

/** The recipe graph as flat arrays, so a re-solve touches numbers instead of maps. One per shared graph. */
interface RecipeIndex {
  shards: ShardId[];
  indexOf: Map<ShardId, number>;
  recipes: Recipe[];
  output: Int32Array;
  input1: Int32Array;
  input2: Int32Array;
  /** Fuse amounts of each recipe's inputs (shard properties, the same for every params). */
  fuse1: Float64Array;
  fuse2: Float64Array;
  /** Recipes each shard is an input of (CSR: usesStart[i]..usesStart[i + 1] into uses). */
  usesStart: Int32Array;
  uses: Int32Array;
}

const indexCache = new WeakMap<Recipes, RecipeIndex>();

const recipeIndex = (data: Data): RecipeIndex => {
  const cached = indexCache.get(data.recipes);
  if (cached) return cached;

  const shards = Object.keys(data.shards);
  const indexOf = new Map(shards.map((shard, i) => [shard, i]));
  const recipes: Recipe[] = [];
  const outputs: number[] = [];
  for (const output of Object.keys(data.recipes)) {
    if (!indexOf.has(output)) continue;
    for (const recipe of data.recipes[output]) {
      if (!indexOf.has(recipe.inputs[0]) || !indexOf.has(recipe.inputs[1])) continue;
      recipes.push(recipe);
      outputs.push(indexOf.get(output)!);
    }
  }
  const count = recipes.length;
  const output = Int32Array.from(outputs);
  const input1 = new Int32Array(count);
  const input2 = new Int32Array(count);
  const fuse1 = new Float64Array(count);
  const fuse2 = new Float64Array(count);
  const usesCount = new Int32Array(shards.length + 1);
  recipes.forEach((recipe, r) => {
    input1[r] = indexOf.get(recipe.inputs[0])!;
    input2[r] = indexOf.get(recipe.inputs[1])!;
    fuse1[r] = data.shards[recipe.inputs[0]].fuse_amount;
    fuse2[r] = data.shards[recipe.inputs[1]].fuse_amount;
    usesCount[input1[r] + 1]++;
    if (input2[r] !== input1[r]) usesCount[input2[r] + 1]++;
  });
  const usesStart = new Int32Array(shards.length + 1);
  for (let i = 0; i < shards.length; i++) usesStart[i + 1] = usesStart[i] + usesCount[i + 1];
  const uses = new Int32Array(usesStart[shards.length]);
  const fill = usesStart.slice(0, shards.length);
  recipes.forEach((_, r) => {
    uses[fill[input1[r]]++] = r;
    if (input2[r] !== input1[r]) uses[fill[input2[r]]++] = r;
  });

  const index = { shards, indexOf, recipes, output, input1, input2, fuse1, fuse2, usesStart, uses };
  indexCache.set(data.recipes, index);
  return index;
};

/**
 * The context's min costs and choices re-solved with each `priced` shard also obtainable
 * at the given cost (owned units at their keep value). Costs only go down, so the solve
 * warm-starts from the context's own fixpoint and re-prices only the recipes one of whose
 * inputs got cheaper, until nothing improves by more than computeMinCosts' tolerance: the
 * same fixpoint the full solve reaches (choices can differ only between recipes within the
 * tolerance). Overrides stay pinned: an overridden shard is never re-priced, and only its
 * pinned recipe can make it cheaper.
 */
export const repriceContext = (ctx: PlanContext, priced: ReadonlyMap<ShardId, number>): PlanContext => {
  const { data, params } = ctx;
  const index = recipeIndex(data);
  const { shards, indexOf, recipes, output, input1, input2, fuse1, fuse2, usesStart, uses } = index;
  const { crocodileMultiplier, craftPenalty } = calculateMultipliers(params);
  const tolerance = params.rateAsCoinValue ? 1e-2 : 1e-10;

  const cost = Float64Array.from(shards, (shard) => ctx.minCosts.get(shard) ?? Infinity);
  const chosen = new Int32Array(shards.length).fill(-2); // -2 unchanged, -1 direct (owned), else recipe index
  const pinned = new Map<number, Recipe | null>();
  for (const override of ctx.overrides) {
    const i = indexOf.get(override.shardId);
    if (i !== undefined && !pinned.has(i)) pinned.set(i, override.recipe);
  }
  const isPinnedRecipe = (r: number) => {
    const recipe = pinned.get(output[r]);
    return recipe === undefined || (recipe !== null && areRecipesEqual(recipe, recipes[r]));
  };

  const queue: number[] = [];
  const queued = new Uint8Array(shards.length);
  const lower = (i: number, value: number, recipe: number) => {
    cost[i] = value;
    chosen[i] = recipe;
    if (!queued[i]) {
      queued[i] = 1;
      queue.push(i);
    }
  };

  for (const [shard, value] of [...priced].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const i = indexOf.get(shard);
    if (i === undefined || pinned.has(i) || !(value < cost[i] - tolerance)) continue;
    lower(i, value, -1);
  }

  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    queued[i] = 0;
    for (let u = usesStart[i]; u < usesStart[i + 1]; u++) {
      const r = uses[u];
      const out = output[r];
      if (!isPinnedRecipe(r)) continue;
      const recipe = recipes[r];
      const value =
        (cost[input1[r]] * fuse1[r] + cost[input2[r]] * fuse2[r] + craftPenalty) /
        (recipe.isReptile ? recipe.outputQuantity * crocodileMultiplier : recipe.outputQuantity);
      if (value < cost[out] - tolerance) lower(out, value, r);
    }
  }

  const minCosts = new Map(ctx.minCosts);
  const choices = new Map(ctx.choices);
  chosen.forEach((choice, i) => {
    if (choice === -2) return;
    minCosts.set(shards[i], cost[i]);
    choices.set(shards[i], { recipe: choice === -1 ? null : recipes[choice] });
  });
  return { data, params, overrides: ctx.overrides, minCosts, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, ctx.overrides) };
};

/** Re-solves kept per context: the optimizer plans many targets against the same owned shards. */
const REPRICED_PER_CONTEXT = 8;
const repricedCache = new WeakMap<PlanContext, Map<string, PlanContext>>();

/**
 * repriceContext, memoised per context on the exact prices (most recently used kept). The
 * same inventory and keep values give the same re-solve whatever the target, so planning
 * several targets against one inventory solves once.
 */
export const repriceContextCached = (ctx: PlanContext, priced: ReadonlyMap<ShardId, number>): PlanContext => {
  const key = [...priced]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([shard, price]) => `${shard}:${price}`)
    .join(",");
  let cache = repricedCache.get(ctx);
  if (!cache) repricedCache.set(ctx, (cache = new Map()));
  let repriced = cache.get(key);
  if (repriced) cache.delete(key);
  else {
    repriced = repriceContext(ctx, priced);
    if (cache.size >= REPRICED_PER_CONTEXT) cache.delete(cache.keys().next().value!);
  }
  cache.set(key, repriced);
  return repriced;
};
