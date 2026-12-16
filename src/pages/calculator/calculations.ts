import type { CalculationFormData } from "../../schemas";
import type { CalculationParams, CalculationResult, Data, InventoryCalculationResult, RecipeOverride } from "../../types/types";
import { DEFAULT_KEEP_VALUE_SHARE } from "../../engine/plan/keepValue";
import { DataService, buildCalculationParams, engineClient, type AttributeOptimization, type WorkerProgress } from "../../services";
import { loadSpareValuePercent, type OptimizerSettings } from "../../utilities";

/**
 * The calculator page's calculation runs, independent of React. Each resolves to null
 * when the form has no valid target, and calls `onStart` once it actually begins.
 *
 * The work happens in the engine worker (services/engineClient). A run whose `signal`
 * is aborted, or that a newer run supersedes, rejects with an AbortError.
 */

type CustomRates = { [shardId: string]: number | undefined };

/**
 * Normal profile's price overrides for the form's price source. Left out (the player's own calculator), the run reads the
 * player's saved prices (buildCalculationParams' default); a shared link's view passes the link's own (S8), so a run there
 * never reads the viewer's saved prices.
 */
type CustomPrices = Map<string, number> | undefined;

export interface StandardOutcome {
  mode: "standard";
  result: CalculationResult;
  data: Data;
  params: CalculationParams;
  targetShardName: string;
  targetShardKey: string;
  /**
   * Multi-shard mode: each selected shard's own result (incl. its tree), so trees can be
   * viewed without recalculating. Inventory results when the inventory was used.
   */
  perShardResults: Map<string, CalculationResult | InventoryCalculationResult>;
  /** Multi-shard mode with Use Inventory: the inventory left once every selected shard is made. */
  remainingInventory?: Map<string, number>;
}

export interface InventoryOutcome {
  mode: "inventory";
  result: InventoryCalculationResult;
  data: Data;
  params: CalculationParams;
  targetShardName: string;
  targetShardKey: string;
}

export type CalculationOutcome = StandardOutcome | InventoryOutcome;

export interface RunCallbacks {
  signal: AbortSignal;
  onStart: (initialProgress: WorkerProgress | null) => void;
  onProgress: (progress: WorkerProgress) => void;
}

export const hasTarget = (form: CalculationFormData): boolean => form.shard.trim() !== "" || (form.materialsOnly && (form.selectedShardKeys?.length ?? 0) > 0);

/** Picking a shard or changing what is made should feel immediate; tweaking a setting can wait for the user to stop. */
export const isTargetChange = (previous: CalculationFormData, next: CalculationFormData): boolean =>
  next.shard !== previous.shard ||
  next.quantity !== previous.quantity ||
  next.materialsOnly !== previous.materialsOnly ||
  JSON.stringify(next.selectedShardKeys) !== JSON.stringify(previous.selectedShardKeys);

const resolveShardKey = async (name: string): Promise<string | undefined> => {
  if (name.trim() === "") return undefined;
  const nameToKey = await DataService.getInstance().getShardNameToKeyMap();
  return nameToKey[name.toLowerCase()];
};

/** Combine per-shard results into one materials total. */
const combineResults = (results: CalculationResult[], totalShardsRequested: number): CalculationResult => {
  const totalQuantities = new Map<string, number>();
  let totalTime = 0;
  let craftTime = 0;
  let craftsNeeded = 0;

  for (const result of results) {
    result.totalQuantities?.forEach((quantity, shardId) => totalQuantities.set(shardId, (totalQuantities.get(shardId) || 0) + quantity));
    totalTime += result.totalTime || 0;
    craftTime += result.craftTime || 0;
    craftsNeeded += result.craftsNeeded || 0;
  }

  return {
    timePerShard: totalShardsRequested > 0 ? totalTime / totalShardsRequested : 0,
    totalTime,
    totalShardsProduced: totalShardsRequested,
    craftsNeeded,
    totalQuantities,
    craftTime,
    tree: null,
    // The engine gives every result the breakdown merged across shards.
    materialBreakdown: results[0]?.materialBreakdown,
  };
};

/**
 * Multi-shard ("materials only") mode: every selected shard against one solve, totals
 * combined. With the inventory, every shard is planned on one shared inventory (a shard
 * owned once is used once), and the totals are the plan's.
 */
const calculateMaterials = async (
  formData: CalculationFormData,
  customRates: CustomRates,
  recipeOverrides: RecipeOverride[],
  run: RunCallbacks,
  inventoryInputs?: InventoryInputs,
  customPrices?: CustomPrices,
): Promise<StandardOutcome | null> => {
  const selectedShardKeys = formData.selectedShardKeys ?? [];
  if (selectedShardKeys.length === 0) return null;

  const params = await buildCalculationParams(formData, customRates, customPrices);
  if (run.signal.aborted) return null;
  run.onStart(null);

  const quantities = new Map<string, number>();
  for (const { shard, quantity } of formData.shardQuantities ?? []) {
    if (shard && quantity) quantities.set(shard.id, quantity);
  }
  const targets = selectedShardKeys.map((shard) => ({ shard, quantity: quantities.get(shard) || 1 }));
  const totalShardsRequested = Array.from(quantities.values()).reduce((sum, quantity) => sum + quantity, 0) || selectedShardKeys.length;
  const outcome = {
    mode: "standard",
    params,
    targetShardName: `${selectedShardKeys.length} Shards`,
    targetShardKey: selectedShardKeys[0] || "",
  } as const;
  const requestOptions = { signal: run.signal, onProgress: run.onProgress };

  if (inventoryInputs) {
    const { inventory, disabledShards } = inventoryInputs;
    const plan = await engineClient.request(
      {
        kind: "plan",
        params,
        overrides: recipeOverrides,
        targets,
        inventory: usableInventory(inventory, disabledShards),
        ...(await valuation(params, inventoryInputs)),
      },
      requestOptions,
    );
    const { totalTime, craftTime, craftsNeeded, totalQuantities } = plan.totals;
    return {
      ...outcome,
      // "Shards Produced" counts what was asked for, as without the inventory.
      result: {
        timePerShard: totalShardsRequested > 0 ? totalTime / totalShardsRequested : 0,
        totalTime,
        totalShardsProduced: totalShardsRequested,
        craftsNeeded,
        totalQuantities,
        craftTime,
        tree: null,
        materialBreakdown: plan.materialBreakdown,
      },
      data: plan.data,
      perShardResults: new Map(plan.results.map((result, index) => [targets[index].shard, result])),
      remainingInventory: plan.remainingInventory,
    };
  }

  const { results, data } = await engineClient.request({ kind: "multi", params, overrides: recipeOverrides, targets }, requestOptions);
  // Results come back in `targets` order.
  const perShardResults = new Map(results.map((result, index) => [targets[index].shard, result]));
  return { ...outcome, result: combineResults(results, totalShardsRequested), data, perShardResults };
};

/**
 * The standard calculation: one target shard, or every selected shard in multi-shard
 * mode. `inventoryInputs` (Use Inventory) only applies to multi-shard mode; a single
 * target with the inventory is `calculateInventory`. `customPrices`: see CustomPrices (default: the player's saved ones).
 */
export const calculateStandard = async (
  formData: CalculationFormData,
  customRates: CustomRates,
  recipeOverrides: RecipeOverride[],
  run: RunCallbacks,
  inventoryInputs?: InventoryInputs,
  customPrices?: CustomPrices,
): Promise<StandardOutcome | null> => {
  if (formData.materialsOnly) return calculateMaterials(formData, customRates, recipeOverrides, run, inventoryInputs, customPrices);

  const shardKey = await resolveShardKey(formData.shard);
  if (!shardKey) return null;

  const params = await buildCalculationParams(formData, customRates, customPrices);
  if (run.signal.aborted) return null;
  run.onStart({ phase: "parsing", progress: 0, message: "Starting..." });

  const { result, data } = await engineClient.request(
    { kind: "single", params, overrides: recipeOverrides, target: shardKey, quantity: formData.quantity },
    { signal: run.signal, onProgress: run.onProgress },
  );

  return { mode: "standard", result, data, params, targetShardName: formData.shard, targetShardKey: shardKey, perShardResults: new Map() };
};

export interface InventoryInputs {
  inventory: Map<string, number>;
  disabledShards: Set<string>;
  ownedAttributes: Map<string, number>;
  /** How much a spare shard is worth kept, as a share of its min cost (Ironman only, decision D5). Default: the saved "Value of spare shards". */
  keepValueShare?: number;
}

/**
 * What owned shards are worth kept, for the planner: their fusion lines (owned attributes),
 * the share in time mode, and in coin mode what they sell for instantly (the highest buy
 * order, whichever price the costs use).
 */
const valuation = async (params: CalculationParams, { ownedAttributes, keepValueShare = loadSpareValuePercent() / 100 }: InventoryInputs) => ({
  ownedAttributes,
  // The Normal profile values spare shards at their sell price; the share only covers shards the Bazaar doesn't list.
  keepValueShare: params.rateAsCoinValue ? DEFAULT_KEEP_VALUE_SHARE : keepValueShare,
  sellPrices: params.rateAsCoinValue ? await DataService.getInstance().loadShardCosts(false) : undefined,
});

/** The inventory minus the shards marked "don't use". */
const usableInventory = (inventory: Map<string, number>, disabledShards: Set<string>) => new Map([...inventory].filter(([id]) => !disabledShards.has(id)));

/** Inventory-aware calculation (engine/plan): owned shards substitute for gathering or change how shards are made, by what they are worth kept. */
export const calculateInventory = async (
  formData: CalculationFormData,
  customRates: CustomRates,
  recipeOverrides: RecipeOverride[],
  inventoryInputs: InventoryInputs,
  run: RunCallbacks,
  customPrices?: CustomPrices,
): Promise<InventoryOutcome | null> => {
  const { inventory, disabledShards } = inventoryInputs;
  const shardKey = await resolveShardKey(formData.shard);
  if (!shardKey) return null;

  const params = await buildCalculationParams(formData, customRates, customPrices);
  if (run.signal.aborted) return null;
  run.onStart(null);

  const { result, data } = await engineClient.request(
    {
      kind: "inventory",
      params,
      overrides: recipeOverrides,
      target: shardKey,
      quantity: formData.quantity,
      inventory: usableInventory(inventory, disabledShards),
      ...(await valuation(params, inventoryInputs)),
    },
    { signal: run.signal, onProgress: run.onProgress },
  );

  return { mode: "inventory", result, data, params, targetShardName: formData.shard, targetShardKey: shardKey };
};

export interface InventoryOptimizationOutcome {
  plan: AttributeOptimization;
  data: Data;
  /** Costs are hours in ironman mode, coins otherwise. */
  ironManView: boolean;
}

/** "Optimize inventory": plan the attributes the inventory can max, cheapest first (see services/attributeOptimizer). */
export const optimizeInventory = async (
  formData: CalculationFormData,
  customRates: CustomRates,
  recipeOverrides: RecipeOverride[],
  inventoryInputs: InventoryInputs,
  settings: OptimizerSettings,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<InventoryOptimizationOutcome> => {
  const { inventory, disabledShards } = inventoryInputs;
  const params = await buildCalculationParams(formData, customRates);
  signal.throwIfAborted();
  const { plan, data } = await engineClient.request(
    {
      kind: "optimize",
      params,
      overrides: recipeOverrides,
      inventory: usableInventory(inventory, disabledShards),
      ...(await valuation(params, inventoryInputs)),
      rarityOrder: settings.rarityOrder,
      minSavingsShare: settings.minSavingsPercent / 100,
    },
    // Solving and loading count as not started; the planning itself reports its share done.
    { signal, onProgress: ({ phase, progress }) => onProgress(phase === "parsing" || phase === "computing" ? 0 : progress) },
  );
  return { plan, data, ironManView: formData.ironManView };
};
