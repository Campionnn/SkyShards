import { areRecipesEqual, calculateMultipliers, getDirectCost, getEffectiveOutputQuantity } from "../services/fusionMath";
import { findCycleNodesIfNeeded } from "../services/minCostSolver";
import type { Recipe } from "../types/types";
import { planTargets, type PlanContext, type ShardId, type Target } from "./plan";
import { groupRecipeOptions } from "./recipeGroups";
import { repriceContextCached } from "./plan/reprice";

/**
 * Ways to make one shard, priced for the inspector (P3.7): what each costs per shard with
 * nothing owned, with the player's owned shards at their keep value, and what switching to
 * it does to the whole plan. The override modal still uses alternatives.ts.
 */
export interface RecipeOptionCost {
  /** null: farm or buy it. */
  recipe: Recipe | null;
  /** Per shard, inputs at their min cost with nothing owned. */
  unitCost: number;
  /** Per shard, inputs at their cost with owned shards at their keep value (the Stage B re-solve); `unitCost` without an inventory. */
  unitCostWithInventory: number;
  /** `unitCostWithInventory` minus the current option's: negative is cheaper. */
  delta: number;
  /**
   * The whole request re-planned with this shard pinned to this option: its objective (cost +
   * keep value of the inventory used) minus the unpinned plan's (which may already have
   * switched recipes for owned shards, so even the current option can be > 0). Only for the
   * PLAN_DELTA_OPTIONS cheapest options and the current one (`planScope` "groups": the best other option of each recipe group, farming
   * and the current one instead). The shards that use this one keep their recipes
   * (an override's full effect may re-route them too), so this is the option's local effect.
   */
  planDelta?: number;
  isCurrent: boolean;
}

export interface RecipeOptionsRequest {
  shardId: ShardId;
  /** What the shard is made by now (null: farmed). */
  currentRecipe: Recipe | null;
  /** The request the shard is part of, for `planDelta`; omitted: no plan deltas. */
  targets?: readonly Target[];
  /** Owned shards (disabled ones already removed) and their keep values; omitted: nothing owned. */
  inventory?: ReadonlyMap<ShardId, number>;
  keepValue?: (shard: ShardId) => number;
  /**
   * Which options get a `planDelta`: "cheapest" (default) the PLAN_DELTA_OPTIONS cheapest + the current one; "groups" the
   * best option of each recipe group other than the current one (engine/recipeGroups: the inspector's grouped "other ways"; in the
   * current one's group, its runner-up), farming / buying and the current one;
   * "current" only the current one (a partner picked in a group: pass it as `currentRecipe`).
   */
  planScope?: "cheapest" | "groups" | "current";
}

/** What the ShardSheet ranks (job `shardRecipes`): one shard's ways in, priced for the player's settings with nothing owned. */
export interface ShardRecipes {
  /** Every recipe plus getting it directly, cheapest first; `isCurrent` = the calculator's pick (the context's choice, overrides included). */
  options: RecipeOptionCost[];
  /** What one shard costs the calculator (its min cost). */
  minCost: number;
  /** A recipe override pins the shard. */
  pinned: boolean;
  /** Shards whose chosen recipe takes this one as an input, in shard order. */
  chosenUses: ShardId[];
}

/** `recipeOptions` against the context's own choice, plus the shards whose choice uses the shard (no inventory, no plan deltas). */
export const shardRecipes = (ctx: PlanContext, shardId: ShardId): ShardRecipes => {
  if (!ctx.data.shards[shardId]) return { options: [], minCost: Infinity, pinned: false, chosenUses: [] };
  const chosenUses: ShardId[] = [];
  for (const [shard, choice] of ctx.choices) {
    if (choice.recipe && (choice.recipe.inputs[0] === shardId || choice.recipe.inputs[1] === shardId)) chosenUses.push(shard);
  }
  return {
    options: recipeOptions(ctx, { shardId, currentRecipe: ctx.choices.get(shardId)?.recipe ?? null }),
    minCost: ctx.minCosts.get(shardId) ?? Infinity,
    pinned: ctx.overrides.some((override) => override.shardId === shardId),
    chosenUses,
  };
};

/** Options re-planned in full for `planDelta`: the cheapest few, plus the current one. */
export const PLAN_DELTA_OPTIONS = 8;

/** Every recipe for the shard plus farming it, cheapest with the inventory first (ties: data order, farming last). */
export const recipeOptions = (
  ctx: PlanContext,
  { shardId, currentRecipe, targets, inventory = new Map(), keepValue, planScope = "cheapest" }: RecipeOptionsRequest,
): RecipeOptionCost[] => {
  const { data, params } = ctx;
  if (!data.shards[shardId]) return [];
  const { craftPenalty, crocodileMultiplier } = calculateMultipliers(params);

  // Owned shards worth spending, at their keep value: the same re-solve Stage B starts from.
  const owned = keepValue
    ? new Map(
        [...inventory]
          .filter(([shard, quantity]) => quantity > 0 && data.shards[shard] && keepValue(shard) < (ctx.minCosts.get(shard) ?? Infinity))
          .map(([shard]): [ShardId, number] => [shard, keepValue(shard)]),
      )
    : new Map<ShardId, number>();
  const withInventory = owned.size > 0 ? repriceContextCached(ctx, owned) : ctx;

  const unitCost = (recipe: Recipe | null, costs: Map<ShardId, number>): number => {
    if (!recipe) return getDirectCost(data.shards[shardId], params.rateAsCoinValue);
    const [a, b] = recipe.inputs;
    const total = (costs.get(a) ?? Infinity) * data.shards[a].fuse_amount + (costs.get(b) ?? Infinity) * data.shards[b].fuse_amount + craftPenalty;
    return total / getEffectiveOutputQuantity(recipe, crocodileMultiplier);
  };

  const recipes: (Recipe | null)[] = [...(data.recipes[shardId] ?? []), null];
  const options = recipes.map((recipe, index) => ({
    index,
    recipe,
    unitCost: unitCost(recipe, ctx.minCosts),
    unitCostWithInventory: unitCost(recipe, withInventory.minCosts),
    isCurrent: areRecipesEqual(recipe, currentRecipe),
  }));
  options.sort((a, b) => a.unitCostWithInventory - b.unitCostWithInventory || a.index - b.index);
  const current = options.find((option) => option.isCurrent) ?? options[0];

  // Plan deltas: the request re-planned with the shard pinned to each of the cheapest options.
  const planned = new Map<number, number>();
  if (targets && targets.length > 0) {
    const objective = (context: PlanContext) => planTargets(context, targets, inventory, keepValue ? { keepValue } : {}).totals.objective;
    const base = objective(ctx);
    const pinned = (recipe: Recipe | null): PlanContext => {
      const overrides = [...ctx.overrides.filter((override) => override.shardId !== shardId), { shardId, recipe }];
      const choices = new Map(ctx.choices).set(shardId, { recipe });
      return { data, params, overrides, minCosts: ctx.minCosts, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, overrides) };
    };
    const grouped = planScope === "groups" ? groupRecipeOptions(options) : null;
    const chosen =
      planScope === "current"
        ? [current]
        : grouped
          ? [
              ...new Set([
                current,
                ...(grouped.direct ? [grouped.direct] : []),
                ...grouped.groups.flatMap((group) => group.options.filter((option) => !option.isCurrent).slice(0, 1)),
              ]),
            ]
          : [...options.slice(0, PLAN_DELTA_OPTIONS), ...(options.indexOf(current) >= PLAN_DELTA_OPTIONS ? [current] : [])];
    const loopsBefore = ctx.cycleNodes.some((cycle) => cycle.includes(shardId));
    // A plan that can't be made (a target with no way at all: `base` is Infinity) has no whole-plan deltas (the subtraction
    // gave "−Infinity", shown as a gain, or NaN), and neither has a way whose plan can't be made: none then.
    for (const option of Number.isFinite(base) ? chosen : []) {
      if (!Number.isFinite(option.unitCost) && !Number.isFinite(option.unitCostWithInventory)) continue;
      const context = pinned(option.recipe);
      // A pin that closes a loop through the shard (an input made from the shard itself) can't be priced by the plan:
      // its loop accounting read Grove ×94 pinned to Phanpyre (made from Grove) on Normal as −504K coins when the real
      // result costs +3.46M (S4 follow-up). No plan delta then: the inspector shows "—", the result after pinning tells.
      if (!loopsBefore && context.cycleNodes.some((cycle) => cycle.includes(shardId))) continue;
      const delta = objective(context) - base;
      if (Number.isFinite(delta)) planned.set(option.index, delta);
    }
  }

  return options.map(({ index, recipe, unitCost: cost, unitCostWithInventory, isCurrent }) => ({
    recipe,
    unitCost: cost,
    unitCostWithInventory,
    delta: unitCostWithInventory - current.unitCostWithInventory,
    ...(planned.has(index) ? { planDelta: planned.get(index)! } : {}),
    isCurrent,
  }));
};
