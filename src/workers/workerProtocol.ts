import type { GroupedAlternatives } from "../engine/alternatives";
import type { AttributeOptimization } from "../services/attributeOptimizer";
import type {
  AlternativeSelectionContext,
  CalculationParams,
  CalculationResult,
  Data,
  InventoryCalculationResult,
  RecipeChoice,
  RecipeOverride,
  Shard,
  Shards,
} from "../types/types";

/**
 * Messages between the main thread and the engine worker: `engineClient` ⇄
 * `engine.worker` (and, until it is removed, `workerCalculationService` ⇄
 * `calculationWorker`). Everything here is structured-cloned: Maps survive, class
 * instances and functions don't.
 */

export type ProgressPhase = "parsing" | "computing" | "building" | "assigning" | "finalizing";

export type WorkerProgress = {
  phase: ProgressPhase;
  progress: number;
  message: string;
};

export type CalculationTarget = { shard: string; quantity: number };

/* ── Persistent engine worker (engine.worker.ts) ─────────────────────────────────── */

/**
 * Independent lanes of work. A new request supersedes the previous one on its channel
 * (latest request wins); requests on different channels don't affect each other.
 */
export type EngineChannel = "calculation" | "alternatives" | "optimizer";

interface JobBase {
  params: CalculationParams;
  overrides: RecipeOverride[];
}

export type EngineJob =
  /** One target, the standard (no inventory) calculation. */
  | (JobBase & { kind: "single"; target: string; quantity: number })
  /** Multi-shard ("materials only"): every target against one solve, results in target order. */
  | (JobBase & { kind: "multi"; targets: CalculationTarget[] })
  /** "Use Inventory": one target, owned shards substitute for gathering. `inventory` excludes disabled shards. */
  | (JobBase & { kind: "inventory"; target: string; quantity: number; inventory: Map<string, number>; ownedAttributes: Map<string, number> })
  /** Options for the recipe-override modal. */
  | (JobBase & { kind: "alternatives"; shardId: string; context: AlternativeSelectionContext })
  /** "Optimize Inventory" (services/attributeOptimizer). Long: reports progress and stops when cancelled. */
  | (JobBase & {
      kind: "optimize";
      inventory: Map<string, number>;
      ownedAttributes: Map<string, number>;
      rarityOrder: Shard["rarity"][];
      minSavingsShare: number;
    });

export type EngineJobKind = EngineJob["kind"];

export const CHANNEL_OF_JOB: Record<EngineJobKind, EngineChannel> = {
  single: "calculation",
  multi: "calculation",
  inventory: "calculation",
  alternatives: "alternatives",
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
  | (ResultBase & { kind: "alternatives"; alternatives: GroupedAlternatives })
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

/* ── Legacy per-run worker (calculationWorker.ts), removed once nothing uses it ──── */

/** Main thread -> worker. */
export type WorkerRequest =
  | {
      /** Calculate one shard from scratch. */
      type: "start";
      targetShard: string;
      requiredQuantity: number;
      params: CalculationParams;
      recipeOverrides: RecipeOverride[];
    }
  | {
      /** Calculate a chunk of shards against Data and choices already solved on the main thread. */
      type: "batch-start-with-data";
      targets: CalculationTarget[];
      params: CalculationParams;
      recipeOverrides: RecipeOverride[];
      parsedData: Data;
      /** Plain object rather than a Map, as solved on the main thread. */
      choices: Record<string, RecipeChoice>;
      cycleNodes: string[][];
    };

/** Worker -> main thread. */
export type WorkerResponse =
  | ({ type: "progress" } & WorkerProgress)
  | { type: "result"; result: CalculationResult }
  /** `materialBreakdown`: material shard -> target shard -> quantity, for this chunk. */
  | { type: "batch-result"; results: CalculationResult[]; materialBreakdown?: Map<string, Map<string, number>> }
  | { type: "error"; message: string };
