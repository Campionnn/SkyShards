import { DEFAULT_CALCULATION_PARAMS } from "../constants";
import { optimizeAttributes } from "../services/attributeOptimizer";
import { areRecipesEqual } from "../services/fusionMath";
import { computeMinCosts } from "../services/minCostSolver";
import { calculatePath, emptyCalculationResult } from "../services/recipeTree";
import type { CalculationParams, CalculationResult, Data, InventoryCalculationResult, RecipeOverride } from "../types/types";
import { buildFusionGraph, type FusionEdgeType, type FusionGraph } from "../utilities/fusionLines";
import type { EngineJob, EngineResult, EngineStats, InventoryValuation, WorkerProgress } from "../workers/workerProtocol";
import { alternativesForNode } from "./alternatives";
import { createOptimizerPlanner } from "./optimizerPlanner";
import { recipeOptions, shardRecipes } from "./recipeOptions";
import { EngineContext, contextKey } from "./context";
import { applicablePins } from "./pins";
import { dataForParams, dataKey, type EngineData } from "./data/engineData";
import { LruCache } from "./lru";
import { keepValues, planTargets, projectTree, type KeepValueInputs, type Plan } from "./plan";
import { shardUses } from "./shardUses";

/** What a job's owned shards are valued by (decision D5): see engine/plan/keepValue.ts. */
const keepInputsFor = (context: EngineContext, { ownedAttributes, keepValueShare, sellPrices }: InventoryValuation): KeepValueInputs => ({
  minCosts: context.minCosts,
  freelyUsable: context.freelyUsable(ownedAttributes),
  share: keepValueShare,
  coinMode: context.params.rateAsCoinValue,
  sellPrices,
});

/** λ per owned shard for a job (decision D5): see engine/plan/keepValue.ts. */
const keepValueFor = (context: EngineContext, job: InventoryValuation) => keepValues(keepInputsFor(context, job));

/** One target's share of a plan as the result the calculator shows, with its projected tree. */
const targetResult = (context: EngineContext, plan: Plan, t: number, remainingInventory: Map<string, number>): InventoryCalculationResult => {
  const { shard } = plan.targets[t];
  if (!context.data.shards[shard]) return { ...emptyCalculationResult(shard), remainingInventory };
  const totals = plan.perTarget[t];
  return {
    timePerShard: totals.produced > 0 ? totals.cost / totals.produced : 0,
    totalTime: totals.cost,
    totalShardsProduced: totals.produced,
    craftsNeeded: totals.crafts,
    totalQuantities: new Map(totals.farmed),
    craftTime: totals.craftCost,
    tree: projectTree(plan, context, t),
    remainingInventory,
  };
};

/**
 * Several targets on one shared inventory ledger (engine/plan): the plan's own per-target
 * shares as results the calculator can show, each with its projected tree.
 */
const planWithInventory = (
  context: EngineContext,
  job: Extract<EngineJob, { kind: "plan" }>,
): Omit<Extract<EngineResult, { kind: "plan" }>, "kind" | "shards" | "dataKey"> => {
  const { targets } = job;
  const plan = planTargets(context, targets, job.inventory, { keepValue: keepValueFor(context, job) });
  const remainingInventory = new Map(plan.totals.leftover);
  const results = targets.map((_, t) => targetResult(context, plan, t, remainingInventory));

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
/** A shard's neighbours on the Fusion Lines graph: its line parents (`from`) and what it leads into (`into`). */
export interface ShardFusionLine {
  from: { shardId: string; edge: FusionEdgeType }[];
  into: { shardId: string; edge: FusionEdgeType }[];
}

const fusionLineGraphs = new WeakMap<EngineData, FusionGraph>();

/**
 * The Fusion Lines page's graph (pages/FusionGraphPage): neutral params, dominance edges pruned by min cost and by
 * roots that can't be obtained. Built once per data set, on the first ShardSheet (~60–90 ms, here in the worker).
 */
export const fusionLineGraph = (engineData: EngineData): FusionGraph => {
  let graph = fusionLineGraphs.get(engineData);
  if (!graph) {
    const data = dataForParams(engineData, DEFAULT_CALCULATION_PARAMS);
    const { minCosts } = computeMinCosts(data, DEFAULT_CALCULATION_PARAMS);
    graph = buildFusionGraph(data, {
      isDirectlyObtainable: (id) => (engineData.defaultRates[id] ?? 0) > 0,
      minCost: (id) => minCosts.get(id) ?? Infinity,
    });
    fusionLineGraphs.set(engineData, graph);
  }
  return graph;
};

/** `shardId`'s neighbours on `graph`: special edges first, each kind in graph order. */
export const shardFusionLine = (graph: FusionGraph, shardId: string): ShardFusionLine => {
  const tagged = (neighbours: Set<string> | undefined, edge: FusionEdgeType) => [...(neighbours ?? [])].map((id) => ({ shardId: id, edge }));
  return {
    from: [...tagged(graph.specialRev.get(shardId), "special"), ...tagged(graph.idRev.get(shardId), "id")],
    into: [...tagged(graph.special.get(shardId), "special"), ...tagged(graph.id.get(shardId), "id")],
  };
};

/** Overrides whose shard and recipe exist in the data (a pinned recipe from an older data release may not). */
export const knownOverrides = (engineData: EngineData, overrides: RecipeOverride[]): RecipeOverride[] =>
  overrides.every((override) => isKnownOverride(engineData, override)) ? overrides : overrides.filter((override) => isKnownOverride(engineData, override));

const isKnownOverride = ({ fusionJson, recipes }: EngineData, { shardId, recipe }: RecipeOverride): boolean =>
  Boolean(fusionJson.shards[shardId]) && (recipe === null || (recipes[shardId] ?? []).some((known) => areRecipesEqual(known, recipe)));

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

  /** The shard table for `params` (cached per buildData key), shared by the contexts that differ only in craft penalty or overrides. */
  private table(params: CalculationParams): { data: Data; tableKey: string } {
    const tableKey = dataKey(params);
    let data = this.dataTables.get(tableKey);
    if (!data) {
      data = dataForParams(this.engineData, params);
      this.dataTables.set(tableKey, data);
    }
    return { data, tableKey };
  }

  /** The solved context for (params, overrides), solving a new one if it isn't cached. */
  context(params: CalculationParams, overrides: RecipeOverride[], key = contextKey(params, overrides)): { context: EngineContext; created: boolean } {
    const cached = this.contexts.get(key);
    if (cached) return { context: cached, created: false };

    const { data, tableKey } = this.table(params);
    const context = new EngineContext(this.engineData, data, params, overrides, { key, dataKey: tableKey });
    this.contexts.set(key, context);
    return { context, created: true };
  }

  async run(job: EngineJob, { signal, onProgress }: RunHooks = {}): Promise<{ result: EngineResult; stats: EngineStats }> {
    const started = performance.now();
    // Saved overrides can outlive the data (a recipe removed by an update): those are skipped. So is a farm / buy pin on a
    // shard these settings give no direct source (engine/pins.ts): the saved pin stays (the player may switch back), the
    // engine picks that shard's way as if it weren't pinned.
    const overrides = applicablePins(this.table(job.params).data.shards, knownOverrides(this.engineData, job.overrides), job.params);
    const key = contextKey(job.params, overrides);
    if (!this.contexts.get(key)) onProgress?.({ phase: "computing", progress: 0, message: "Computing optimal costs..." });
    const { context, created } = this.context(job.params, overrides, key);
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
          if (!data.shards[job.target]) return { kind: "inventory", result: emptyCalculationResult(job.target), ...table };
          const plan = planTargets(context, [{ shard: job.target, quantity: job.quantity }], job.inventory, { keepValue: keepValueFor(context, job) });
          return { kind: "inventory", result: targetResult(context, plan, 0, new Map(plan.totals.leftover)), ...table };
        }

        case "plan": {
          onProgress?.({ phase: "building", progress: 0.4, message: "Planning with your inventory..." });
          return { kind: "plan", ...planWithInventory(context, job), ...table };
        }

        case "alternatives":
          return { kind: "alternatives", alternatives: alternativesForNode(data, params, context.minCosts, job.shardId, job.context), ...table };

        case "recipeOptions": {
          const valued = job.ownedAttributes !== undefined && job.keepValueShare !== undefined;
          const options = recipeOptions(context, {
            shardId: job.shardId,
            currentRecipe: job.currentRecipe,
            targets: job.targets,
            inventory: job.inventory,
            keepValue: valued ? keepValueFor(context, job as InventoryValuation) : undefined,
            planScope: job.planScope,
          });
          return { kind: "recipeOptions", options, ...table };
        }

        case "shardSheet":
          return {
            kind: "shardSheet",
            ...shardRecipes(context, job.shardId),
            line: shardFusionLine(fusionLineGraph(this.engineData), job.shardId),
            ...table,
          };

        case "shardUses":
          return { kind: "shardUses", ...shardUses(context, job.shardId, keepInputsFor(context, job)), ...table };

        case "optimize": {
          const planner = createOptimizerPlanner(context, {
            freelyUsable: (attributes) => context.freelyUsable(attributes),
            keepValueShare: job.keepValueShare,
            sellPrices: job.sellPrices,
          });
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
