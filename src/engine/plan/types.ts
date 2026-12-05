import type { CalculationParams, CycleStep, Data, Recipe, RecipeChoice } from "../../types/types";

/*
 * The Plan model, Stage A (calculator-audit §2.6): one node per shard over every target,
 * one shared inventory ledger, recipe choices exactly as the standard calculator makes
 * them. The tree the UI renders is a projection of the plan (projectTree).
 */

export type ShardId = string;

/** One shard to make. Targets are identified by their index in the list, so the same shard may be asked for twice. */
export interface Target {
  shard: ShardId;
  quantity: number;
}

/** What planning needs from an engine context (src/engine/context.ts's EngineContext satisfies it). */
export interface PlanContext {
  readonly data: Data;
  readonly params: CalculationParams;
  /** Recipe (or null for direct) per shard, from computeMinCosts with the overrides applied. Not mutated. */
  readonly choices: Map<ShardId, RecipeChoice>;
  /** Recipe loops among the choices (findCycleNodesIfNeeded): the same ones the standard path builds cycle nodes for. Not mutated. */
  readonly cycleNodes: ShardId[][];
}

export interface InventoryPolicy {
  /** "Don't use" shards: never taken, left in the leftover untouched. */
  disabled: ReadonlySet<ShardId>;
  /** Owned copies of a target count towards that target (today's implicit behaviour, calculator-audit B10). */
  countOwnedTargets: boolean;
}

export const DEFAULT_POLICY: InventoryPolicy = { disabled: new Set(), countOwnedTargets: true };

/**
 * Which recipe choices a node follows. Everything is `main` except inside a recipe loop:
 * the standard tree builds a loop's external inputs (`cycle`) and the one fuse of the
 * member it is entered through (`entry`, quantified without Crocodile) with the
 * no-Crocodile choices, so the plan keeps those apart to stay identical to it.
 */
export type Regime = "main" | "cycle" | "entry";

/** A recipe loop node: `steps` run whole laps; `entry` is fused once to get in; `inputs` come from outside. */
export interface CycleInfo {
  steps: CycleStep[];
  entry: { shard: ShardId; quantity: number };
  inputs: ShardId[];
}

/** Per-target integers of one node; every array is indexed like `Plan.targets` and sums to the node's total. */
export interface NodeShares {
  demand: number[];
  fromInventory: number[];
  farmed: number[];
  crafts: number[];
  /** Demand this node puts on each of `PlanNode.inputs`, per target: `inputs[i][t]`. */
  inputs: number[][];
}

export interface PlanNode {
  /** The shard id for `main` nodes, `<shard>@cycle` / `<shard>@entry` otherwise. */
  key: string;
  shard: ShardId;
  regime: Regime;
  method: "direct" | "recipe" | "cycle";
  /** The recipe a `recipe` node crafts with; for a `cycle` node, the loop step that makes this shard. */
  recipe: Recipe | null;
  cycle?: CycleInfo;
  /** Gross demand from every consumer and target. */
  demand: number;
  fromInventory: number;
  /** Farmed or bought (direct nodes only). */
  farmed: number;
  crafts: number;
  /** What the node yields: inventory plus farmed or crafted output (reptile output can over-produce, fractionally). */
  produced: number;
  /** Inputs in recipe order (for a cycle: the entry, then the external inputs) and how many this node needs of each. */
  inputs: { key: string; shard: ShardId; quantity: number }[];
  byTarget: NodeShares;
}

export interface PlanTotals {
  /** Farming/buying plus craft penalties (hours or coins). Shards from the inventory cost nothing. */
  cost: number;
  craftCost: number;
  crafts: number;
  /** "Shards produced": what the target nodes yield (a target's share of it, per target). */
  produced: number;
  /** Shards to farm or buy, sorted by id. */
  farmed: ReadonlyMap<ShardId, number>;
  /** Shards taken from the inventory, sorted by id. */
  usedFromInventory: ReadonlyMap<ShardId, number>;
}

export interface Plan {
  targets: readonly Target[];
  /** Node keys in topological order: every consumer before its inputs. */
  order: readonly string[];
  nodes: ReadonlyMap<string, PlanNode>;
  /** `leftover` is the inventory after the plan, per owned shard (disabled shards included, untouched). */
  totals: PlanTotals & { leftover: ReadonlyMap<ShardId, number> };
  perTarget: readonly PlanTotals[];
  /** Stage A only: today's recipe choices, inventory substitutes for farming and crafting. */
  stage: "substitution";
}
