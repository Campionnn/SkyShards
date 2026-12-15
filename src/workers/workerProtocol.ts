import type { GroupedAlternatives } from "../engine/alternatives";
import type { ShardFusionLine } from "../engine/engine";
import type { RecipeOptionCost, ShardRecipes } from "../engine/recipeOptions";
import type { ShardUses } from "../engine/shardUses";
import type { AttributeOptimization } from "../services/attributeOptimizer";
import type {
  AlternativeSelectionContext,
  CalculationParams,
  CalculationResult,
  InventoryCalculationResult,
  Recipe,
  RecipeOverride,
  Shard,
  Shards,
} from "../types/types";

/**
 * Messages between the main thread (`services/engineClient`) and the persistent
 * engine worker (`workers/engine.worker`). Everything here is structured-cloned:
 * Maps survive, class instances and functions don't.
 */

export type ProgressPhase = "parsing" | "computing" | "building" | "assigning" | "finalizing";

export type WorkerProgress = {
  phase: ProgressPhase;
  progress: number;
  message: string;
};

export type CalculationTarget = { shard: string; quantity: number };

/**
 * Independent lanes of work. A new request supersedes the previous one on its channel
 * (latest request wins); requests on different channels don't affect each other.
 * `sheet`: the global ShardSheet, open next to the calculator's modals and inspector.
 * `recipes`: the Recipes page's ranking, so a sheet peek or the inspector opened over it never cancels it.
 */
export type EngineChannel = "calculation" | "alternatives" | "optimizer" | "sheet" | "recipes";

interface JobBase {
  params: CalculationParams;
  overrides: RecipeOverride[];
}

/**
 * What an owned shard is worth kept (engine/plan/keepValue.ts, decision D5): nothing once its
 * fusion line is maxed in `ownedAttributes`; else `keepValueShare` of its min cost (time
 * mode) or its instant-sell price after tax (coin mode: `sellPrices`, the highest buy order).
 */
export interface InventoryValuation {
  ownedAttributes: Map<string, number>;
  /** 0–1. */
  keepValueShare: number;
  /** Coin mode only. */
  sellPrices?: Record<string, number>;
}

export type EngineJob =
  /** One target, the standard (no inventory) calculation. */
  | (JobBase & { kind: "single"; target: string; quantity: number })
  /** Multi-shard ("materials only"): every target against one solve, results in target order. */
  | (JobBase & { kind: "multi"; targets: CalculationTarget[] })
  /** "Use Inventory": one target planned with the inventory (engine/plan). `inventory` excludes disabled shards. */
  | (JobBase & InventoryValuation & { kind: "inventory"; target: string; quantity: number; inventory: Map<string, number> })
  /** Multi-shard with "Use Inventory": every target on one shared inventory ledger (engine/plan). `inventory` excludes disabled shards. */
  | (JobBase & InventoryValuation & { kind: "plan"; targets: CalculationTarget[]; inventory: Map<string, number> })
  /** Options for the recipe-override modal. */
  | (JobBase & { kind: "alternatives"; shardId: string; context: AlternativeSelectionContext })
  /**
   * Every way to make one shard with cost deltas (engine/recipeOptions), for the inspector: with
   * an inventory, priced with owned shards at their keep value; with `targets`, also what pinning
   * each of the cheapest options does to the whole plan.
   */
  | (JobBase &
      Partial<InventoryValuation> & {
        kind: "recipeOptions";
        shardId: string;
        currentRecipe: Recipe | null;
        targets?: CalculationTarget[];
        /** Which options get a whole-plan delta (engine/recipeOptions `planScope`); default "cheapest". */
        planScope?: "cheapest" | "groups" | "current";
        /** Owned shards, disabled ones removed. */
        inventory?: Map<string, number>;
      })
  /**
   * What the ShardSheet needs from the engine for one shard: the "Made from" ranking (engine/recipeOptions
   * `shardRecipes`: every recipe plus getting it directly, priced with nothing owned, against the calculator's own
   * pick, and the shards whose pick uses it) and its neighbours on the Fusion Lines graph (neutral params: `params`
   * don't change them). Own channel, so opening a sheet never cancels the override modal or the inspector.
   */
  | (JobBase & { kind: "shardSheet"; shardId: string })
  /**
   * The Recipes page's "What can you make with X" (engine/shardUses): every recipe that takes `shardId` (mirrored pairs
   * once), priced per result shard with nothing owned and with your X at its keep value (the valuation the calculator's
   * Use Inventory jobs carry: `ownedAttributes`, the "Value of spare shards" share, coin-mode sell prices), plus each
   * result's usual way, the calculator's pick and its Bazaar price. Own channel "recipes".
   */
  | (JobBase & InventoryValuation & { kind: "shardUses"; shardId: string })
  /** "Optimize Inventory" (services/attributeOptimizer on engine/plan). Long: reports progress and stops when cancelled. */
  | (JobBase &
      InventoryValuation & {
        kind: "optimize";
        inventory: Map<string, number>;
        rarityOrder: Shard["rarity"][];
        minSavingsShare: number;
      });

export type EngineJobKind = EngineJob["kind"];

export const CHANNEL_OF_JOB: Record<EngineJobKind, EngineChannel> = {
  single: "calculation",
  multi: "calculation",
  inventory: "calculation",
  plan: "calculation",
  alternatives: "alternatives",
  recipeOptions: "alternatives",
  shardSheet: "sheet",
  shardUses: "recipes",
  optimize: "optimizer",
};

interface ResultBase {
  /** Every shard with its effective rate for the job's params: what the UI reads from `Data`. */
  shards: Shards;
  /** Identifies `shards`: equal keys, equal tables. */
  dataKey: string;
}

export type EngineResult =
  /** `materialBreakdown` stays unset, as before. */
  | (ResultBase & { kind: "single"; result: CalculationResult })
  /** Every result carries the same merged `materialBreakdown` (material → target → quantity). */
  | (ResultBase & { kind: "multi"; results: CalculationResult[] })
  | (ResultBase & { kind: "inventory"; result: InventoryCalculationResult })
  | (ResultBase & {
      kind: "plan";
      /** Each target's share of the plan (integers that add up to the totals) and its tree, in target order. */
      results: InventoryCalculationResult[];
      /** The whole plan: `totalQuantities` is what to farm or buy, `produced` what the targets yield. */
      totals: Pick<InventoryCalculationResult, "totalTime" | "craftTime" | "craftsNeeded" | "totalQuantities" | "totalShardsProduced">;
      /** Material → target → quantity farmed for it. */
      materialBreakdown: Map<string, Map<string, number>>;
      /** The inventory left once every target is made. */
      remainingInventory: Map<string, number>;
    })
  | (ResultBase & { kind: "alternatives"; alternatives: GroupedAlternatives })
  | (ResultBase & { kind: "recipeOptions"; options: RecipeOptionCost[] })
  | (ResultBase & ShardRecipes & { kind: "shardSheet"; line: ShardFusionLine })
  | (ResultBase & ShardUses & { kind: "shardUses" })
  | (ResultBase & { kind: "optimize"; plan: AttributeOptimization });

export type EngineResultFor<K extends EngineJobKind> = Extract<EngineResult, { kind: K }>;

/** How a request was served, for tests and measurements. */
export interface EngineStats {
  /** A new context was solved for this request (settings/overrides changed); false = reused. */
  contextCreated: boolean;
  /** Time in the engine, ms. */
  ms: number;
  /** Contexts cached after the request. */
  contexts: number;
}

/** Main thread → engine worker. */
export type EngineRequest = { type: "run"; id: number; channel: EngineChannel; job: EngineJob } | { type: "cancel"; id: number };

/** Engine worker → main thread. Exactly one of result/error/cancelled ends each run. */
export type EngineResponse =
  | { type: "progress"; id: number; progress: WorkerProgress }
  | { type: "result"; id: number; result: EngineResult; stats: EngineStats }
  | { type: "error"; id: number; message: string }
  | { type: "cancelled"; id: number };
