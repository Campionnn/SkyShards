import type { InventoryRecipeTree } from "../types/types";
import { keepValues, planTargets, projectTree, type PlanContext, type ShardId } from "./plan";

/**
 * Stage B rounds per optimizer plan. The optimizer plans every unfinished attribute, often
 * several times; two rounds keep a large inventory around half a second (four: ~2 s).
 */
const OPTIMIZER_REPRICE_ROUNDS = 2;

/** One completion planned for "Optimize Inventory". */
export interface OptimizerPlan {
  /** Farming/buying plus fusions (hours or coins). */
  cost: number;
  craftCost: number;
  crafts: number;
  /** To farm or buy, by shard. */
  materials: Map<ShardId, number>;
  /** Taken from the inventory, by shard. */
  used: Map<ShardId, number>;
  /** The inventory after this plan (every owned shard). */
  leftover: Map<ShardId, number>;
  tree: InventoryRecipeTree | null;
}

/** What services/attributeOptimizer needs to plan one attribute at a time. */
export interface OptimizerPlanner {
  readonly data: PlanContext["data"];
  /**
   * `quantity` of `shardId` from `inventory`, owned shards valued for the attribute
   * progress `attributes` (a shard whose fusion line is maxed is worth nothing kept), so
   * a completion frees the next ones' shards as soon as it is committed.
   */
  plan(shardId: ShardId, quantity: number, inventory: ReadonlyMap<ShardId, number>, attributes: ReadonlyMap<ShardId, number>): OptimizerPlan;
}

export interface OptimizerValuation {
  /** Shards whose fusion line is maxed for these attributes (EngineContext.freelyUsable caches it). */
  freelyUsable: (attributes: ReadonlyMap<ShardId, number>) => ReadonlySet<ShardId>;
  /** Time mode: α, the share of its min cost a spare shard is worth kept (decision D5). */
  keepValueShare: number;
  /** Coin mode: instant-sell prices. */
  sellPrices?: Readonly<Record<ShardId, number>>;
}

/**
 * The optimizer on the plan engine (P3.6): each completion is `planTargets` for one target
 * against the working inventory, with keep values recomputed from the current attribute
 * progress (B15: today's planner kept the freely-usable set from before the first completion).
 * Callers must pass a new attributes map when progress changes (keep values are cached per map).
 */
export const createOptimizerPlanner = (ctx: PlanContext, { freelyUsable, keepValueShare, sellPrices }: OptimizerValuation): OptimizerPlanner => {
  // The optimizer hands in a new attributes map whenever progress changes; keep values follow it.
  const values = new WeakMap<ReadonlyMap<ShardId, number>, (shard: ShardId) => number>();
  const keepValueFor = (attributes: ReadonlyMap<ShardId, number>) => {
    let value = values.get(attributes);
    if (!value) {
      value = keepValues({
        minCosts: ctx.minCosts,
        freelyUsable: freelyUsable(attributes),
        share: keepValueShare,
        coinMode: ctx.params.rateAsCoinValue,
        sellPrices,
      });
      values.set(attributes, value);
    }
    return value;
  };
  return {
    data: ctx.data,
    plan(shardId, quantity, inventory, attributes) {
      const keepValue = keepValueFor(attributes);
      const plan = planTargets(ctx, [{ shard: shardId, quantity }], inventory, { keepValue, repriceRounds: OPTIMIZER_REPRICE_ROUNDS });
      const totals = plan.perTarget[0];
      return {
        cost: totals.cost,
        craftCost: totals.craftCost,
        crafts: totals.crafts,
        materials: new Map(totals.farmed),
        used: new Map(totals.usedFromInventory),
        leftover: new Map(plan.totals.leftover),
        tree: ctx.data.shards[shardId] ? projectTree(plan, ctx, 0) : null,
      };
    },
  };
};
