import type { CalculationParams, CycleStep, Data, Recipe, RecipeChoice, RecipeOverride } from "../../types/types";

/*
 * The Plan model (calculator-audit §2.6): one node per shard over every target, one
 * shared inventory ledger. Stage A keeps the standard calculator's recipe choices and
 * substitutes owned shards; Stage B gives owned shards a keep value, re-solves the
 * choices with them priced at it, and keeps the better plan. The tree the UI renders is
 * a projection of the plan (projectTree).
 */

export type ShardId = string;

/** One shard to make. Targets are identified by their index in the list, so the same shard may be asked for twice. */
export interface Target {
  shard: ShardId;
  quantity: number;
}

/** What planning needs from an engine context (src/engine/context.ts's EngineContext satisfies it). Read-only. */
export interface PlanContext {
  readonly data: Data;
  readonly params: CalculationParams;
  readonly overrides: RecipeOverride[];
  /** Cost of one unit of each shard with nothing owned (computeMinCosts with the overrides). */
  readonly minCosts: Map<ShardId, number>;
  /** Recipe (or null for direct) per shard, from the same solve. */
  readonly choices: Map<ShardId, RecipeChoice>;
  /** Recipe loops among the choices (findCycleNodesIfNeeded): the same ones the standard path builds cycle nodes for. */
  readonly cycleNodes: ShardId[][];
}

export interface InventoryPolicy {
  /** "Don't use" shards: never taken, left in the leftover untouched. */
  disabled: ReadonlySet<ShardId>;
  /** Owned copies of a target count towards that target (today's implicit behaviour, calculator-audit B10); they are worth nothing kept. */
  countOwnedTargets: boolean;
  /**
   * λ: what keeping one owned unit is worth, in cost units (hours or coins); see
   * keepValue.ts. Omitted: owned shards are free and only Stage A runs (substitution on
   * the standard choices).
   */
  keepValue?: (shard: ShardId) => number;
  /** With `keepValue`: also try recipe changes that owned shards make worth it (Stage B). */
  allowRecipeChanges: boolean;
  /** Stage B re-solves at most this many times (default MAX_REPRICE_ROUNDS); fewer is faster, slightly less thorough. */
  repriceRounds?: number;
}

export const DEFAULT_POLICY: InventoryPolicy = { disabled: new Set(), countOwnedTargets: true, allowRecipeChanges: true };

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

/**
 * One way a node makes (part of) what isn't taken from the inventory. A node has one
 * segment, or two in Stage B: a recipe from owned inputs for as many crafts as they cover
 * (`reason: "inventory"`), then the standard way for the rest.
 */
export interface PlanSegment {
  method: "direct" | "recipe" | "cycle";
  /** The recipe crafted; for a `cycle` segment, the loop step that makes this shard. */
  recipe: Recipe | null;
  cycle?: CycleInfo;
  reason: "default" | "inventory";
  /** Farmed or bought (direct segments). */
  farmed: number;
  crafts: number;
  /** What the segment yields (reptile output can over-produce, fractionally). */
  produced: number;
  /** Inputs in recipe order (for a cycle: the entry, then the external inputs) and how many this segment needs of each. */
  inputs: { key: string; shard: ShardId; quantity: number }[];
  /** Per-target integers, indexed like `Plan.targets`, each summing to the segment's total; `inputs[i][t]`. */
  byTarget: { farmed: number[]; crafts: number[]; inputs: number[][] };
}

/** Per-target integers of one node; every array is indexed like `Plan.targets` and sums to the node's total. */
export interface NodeShares {
  demand: number[];
  fromInventory: number[];
}

export interface PlanNode {
  /** The shard id for `main` nodes, `<shard>@cycle` / `<shard>@entry` otherwise. */
  key: string;
  shard: ShardId;
  regime: Regime;
  /** Gross demand from every consumer and target. */
  demand: number;
  fromInventory: number;
  /** Sums over the segments. */
  farmed: number;
  crafts: number;
  /** What the node yields: inventory plus every segment's output. */
  produced: number;
  segments: PlanSegment[];
  byTarget: NodeShares;
}

export interface PlanTotals {
  /** Farming/buying plus craft penalties (hours or coins). Shards from the inventory cost nothing here. */
  cost: number;
  craftCost: number;
  crafts: number;
  /** Keep value (λ) of everything taken from the inventory. */
  inventoryValue: number;
  /** What the plan is chosen by: cost + inventoryValue. */
  objective: number;
  /** "Shards produced": what the target nodes yield (a target's share of it, per target). */
  produced: number;
  /** Shards to farm or buy, sorted by id. */
  farmed: ReadonlyMap<ShardId, number>;
  /** Shards taken from the inventory, sorted by id. */
  usedFromInventory: ReadonlyMap<ShardId, number>;
}

/**
 * Which candidate won: `none` ignores the inventory, `substitution` is Stage A (owned
 * shards replace farming and crafting on the standard choices), `repriced` is Stage B.
 */
export type PlanStage = "none" | "substitution" | "repriced";

export interface Plan {
  targets: readonly Target[];
  /** Node keys in topological order: every consumer before its inputs. */
  order: readonly string[];
  nodes: ReadonlyMap<string, PlanNode>;
  /** `leftover` is the inventory after the plan, per owned shard (disabled shards included, untouched). */
  totals: PlanTotals & { leftover: ReadonlyMap<ShardId, number> };
  perTarget: readonly PlanTotals[];
  stage: PlanStage;
}
