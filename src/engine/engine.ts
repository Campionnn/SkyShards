import { optimizeAttributes } from "../services/attributeOptimizer";
import { calculatePath, emptyCalculationResult } from "../services/recipeTree";
import type { CalculationParams, CalculationResult, Data, InventoryCalculationResult, RecipeOverride } from "../types/types";
import type { CalculationTarget, EngineJob, EngineResult, EngineStats, WorkerProgress } from "../workers/workerProtocol";
import { alternativesForNode } from "./alternatives";
import { EngineContext, contextKey } from "./context";
import { dataForParams, dataKey, type EngineData } from "./data/engineData";
import { LruCache } from "./lru";
import { planTargets, projectTree } from "./plan";

/**
 * Several targets on one shared inventory ledger (engine/plan, Stage A): the plan's own
 * per-target shares as results the calculator can show, each with its projected tree.
 */
const planWithInventory = (
  context: EngineContext,
  targets: CalculationTarget[],
  inventory: Map<string, number>,
): Omit<Extract<EngineResult, { kind: "plan" }>, "kind" | "shards" | "dataKey"> => {
  const plan = planTargets(context, targets, inventory);
  const remainingInventory = new Map(plan.totals.leftover);

  const results = targets.map(({ shard }, t): InventoryCalculationResult => {
    const totals = plan.perTarget[t];
    return {
      timePerShard: totals.produced > 0 ? totals.cost / totals.produced : 0,
      totalTime: totals.cost,
      totalShardsProduced: totals.produced,
      craftsNeeded: totals.crafts,
      totalQuantities: new Map(totals.farmed),
      craftTime: totals.craftCost,
      tree: context.data.shards[shard] ? projectTree(plan, context, t) : { shard, method: "direct", quantity: 0 },
      remainingInventory,
    };
  });

  const materialBreakdown = new Map<string, Map<string, number>>();
  targets.forEach(({ shard }, t) => {
    for (const [materialId, quantity] of plan.perTarget[t].farmed) {
      const perTarget = materialBreakdown.get(materialId) ?? new Map<string, number>();
      perTarget.set(shard, (perTarget.get(shard) ?? 0) + quantity);
      materialBreakdown.set(materialId, perTarget);
    }
  });

  const { totals } = plan;
  return {
    results,
    totals: {
      totalTime: totals.cost,
      craftTime: totals.craftCost,
      craftsNeeded: totals.crafts,
      totalQuantities: new Map(totals.farmed),
      totalShardsProduced: totals.produced,
    },
    materialBreakdown,
    remainingInventory,
  };
};

/** Contexts kept: the current settings, plus a few recent ones to flip back to (profile switch, undoing an override). */
export const MAX_CONTEXTS = 4;

export interface RunHooks {
  /** Long jobs (the optimizer) stop at their next yield once aborted. */
  signal?: AbortSignal;
  onProgress?: (progress: WorkerProgress) => void;
}

/**
 * The calculation engine behind the worker, independent of any messaging: one parsed
 * data set and recipe graph, and an LRU of solved contexts per (params, overrides).
 * The engine worker runs one; tests run one in-process.
 */
export class Engine {
  readonly engineData: EngineData;
  private readonly contexts: LruCache<string, EngineContext>;
  /** Shard tables per buildData key, shared by contexts that differ only in craft penalty or overrides. */
  private readonly dataTables: LruCache<string, Data>;

  constructor(engineData: EngineData, { maxContexts = MAX_CONTEXTS }: { maxContexts?: number } = {}) {
    this.engineData = engineData;
    this.contexts = new LruCache(maxContexts);
    this.dataTables = new LruCache(maxContexts);
  }

  /** Keys of the cached contexts, least recently used first. */
  contextKeys(): string[] {
    return this.contexts.keys();
  }

  /** The solved context for (params, overrides), solving a new one if it isn't cached. */
  context(params: CalculationParams, overrides: RecipeOverride[], key = contextKey(params, overrides)): { context: EngineContext; created: boolean } {
    const cached = this.contexts.get(key);
    if (cached) return { context: cached, created: false };

    const tableKey = dataKey(params);
    let data = this.dataTables.get(tableKey);
    if (!data) {
      data = dataForParams(this.engineData, params);
      this.dataTables.set(tableKey, data);
    }
    const context = new EngineContext(this.engineData, data, params, overrides, { key, dataKey: tableKey });
    this.contexts.set(key, context);
    return { context, created: true };
  }

  async run(job: EngineJob, { signal, onProgress }: RunHooks = {}): Promise<{ result: EngineResult; stats: EngineStats }> {
    const started = performance.now();
    const key = contextKey(job.params, job.overrides);
    if (!this.contexts.get(key)) onProgress?.({ phase: "computing", progress: 0, message: "Computing optimal costs..." });
    const { context, created } = this.context(job.params, job.overrides, key);
    const { data, params, choices, cycleNodes } = context;
    const table = { shards: data.shards, dataKey: context.dataKey };

    const result = await (async (): Promise<EngineResult> => {
      switch (job.kind) {
        case "single": {
          onProgress?.({ phase: "building", progress: 0.4, message: "Building recipe tree..." });
          const result = data.shards[job.target]
            ? calculatePath(data, job.target, job.quantity, choices, cycleNodes, params)
            : emptyCalculationResult(job.target);
          return { kind: "single", result, ...table };
        }

        case "multi": {
          const results: CalculationResult[] = [];
          const materialBreakdown = new Map<string, Map<string, number>>();
          job.targets.forEach(({ shard, quantity }, i) => {
            if (!data.shards[shard]) {
              results.push(emptyCalculationResult(shard));
            } else {
              const result = calculatePath(data, shard, quantity, choices, cycleNodes, params);
              for (const [materialId, materialQuantity] of result.totalQuantities) {
                const perTarget = materialBreakdown.get(materialId) ?? new Map<string, number>();
                perTarget.set(shard, (perTarget.get(shard) || 0) + materialQuantity);
                materialBreakdown.set(materialId, perTarget);
              }
              results.push(result);
            }
            onProgress?.({ phase: "building", progress: (i + 1) / job.targets.length, message: `Calculating ${i + 1} of ${job.targets.length} shards...` });
          });
          for (const result of results) result.materialBreakdown = materialBreakdown;
          return { kind: "multi", results, ...table };
        }

        case "inventory": {
          onProgress?.({ phase: "building", progress: 0.4, message: "Planning with your inventory..." });
          const result = context.planner(job.ownedAttributes).plan(job.target, job.quantity, job.inventory);
          return { kind: "inventory", result, ...table };
        }

        case "plan": {
          onProgress?.({ phase: "building", progress: 0.4, message: "Planning with your inventory..." });
          return { kind: "plan", ...planWithInventory(context, job.targets, job.inventory), ...table };
        }

        case "alternatives":
          return { kind: "alternatives", alternatives: alternativesForNode(data, params, context.minCosts, job.shardId, job.context), ...table };

        case "optimize": {
          // A planner of its own: the optimizer updates its owned attributes as it goes.
          const planner = context.planner(job.ownedAttributes, { fresh: true });
          const plan = await optimizeAttributes(planner, job.inventory, job.ownedAttributes, {
            signal,
            rarityOrder: job.rarityOrder,
            minSavingsShare: job.minSavingsShare,
            onProgress: (fraction) => onProgress?.({ phase: "building", progress: fraction, message: "Planning attributes..." }),
          });
          return { kind: "optimize", plan, ...table };
        }
      }
    })();

    onProgress?.({ phase: "finalizing", progress: 1, message: "Done" });
    return { result, stats: { contextCreated: created, ms: performance.now() - started, contexts: this.contexts.size } };
  }
}
