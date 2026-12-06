import { calculateMultipliers } from "../services/fusionMath";
import { computeMinCosts, findCycleNodesIfNeeded } from "../services/minCostSolver";
import type { CalculationParams, Data, RecipeChoice, RecipeOverride } from "../types/types";
import { computeFreelyUsableShards } from "../utilities";
import { dataKey, stableStringify, type EngineData } from "./data/engineData";

/** Freely-usable sets kept per context, one per owned-attributes set (the optimizer walks through several). */
const FREELY_USABLE_PER_CONTEXT = 4;

/** Cache key of a context: every param (craftPenalty included, it feeds the solve) and the overrides in order (the first per shard wins). */
export const contextKey = (params: CalculationParams, overrides: readonly RecipeOverride[]): string => {
  const customRates = Object.fromEntries(Object.entries(params.customRates).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return stableStringify([{ ...params, customRates }, overrides]);
};

const attributesKey = (ownedAttributes: ReadonlyMap<string, number>): string =>
  stableStringify([...ownedAttributes].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/**
 * Everything solved for one (params, overrides): the Data, min costs, recipe choices
 * and cycles. Target, quantity and inventory changes reuse it; only a settings or
 * override change makes a new one. Read-only once built: requests share it.
 */
export class EngineContext {
  readonly key: string;
  /** buildData key of `data` (engineData.dataKey). */
  readonly dataKey: string;
  readonly data: Data;
  readonly params: CalculationParams;
  readonly overrides: RecipeOverride[];
  readonly minCosts: Map<string, number>;
  readonly choices: Map<string, RecipeChoice>;
  readonly cycleNodes: string[][];
  readonly multipliers: ReturnType<typeof calculateMultipliers>;
  private readonly defaultRates: Record<string, number>;
  private readonly freelyUsableSets = new Map<string, Set<string>>();

  constructor(
    engineData: EngineData,
    data: Data,
    params: CalculationParams,
    overrides: RecipeOverride[],
    keys: { key: string; dataKey: string } = { key: contextKey(params, overrides), dataKey: dataKey(params) },
  ) {
    const { minCosts, choices } = computeMinCosts(data, params, overrides);
    this.key = keys.key;
    this.dataKey = keys.dataKey;
    this.data = data;
    this.params = params;
    this.overrides = overrides;
    this.minCosts = minCosts;
    this.choices = choices;
    this.cycleNodes = findCycleNodesIfNeeded(choices, params, overrides);
    this.multipliers = calculateMultipliers(params);
    this.defaultRates = engineData.defaultRates;
  }

  /**
   * Shards whose whole fusion line is maxed in `ownedAttributes`: nothing left to keep
   * them for, so their keep value is 0. Cached per attributes set (it walks the fusion graph).
   */
  freelyUsable(ownedAttributes: ReadonlyMap<string, number>): Set<string> {
    const key = attributesKey(ownedAttributes);
    let shards = this.freelyUsableSets.get(key);
    if (shards) {
      this.freelyUsableSets.delete(key);
    } else {
      shards = computeFreelyUsableShards(
        this.data,
        new Map(ownedAttributes),
        (id) => (this.defaultRates[id] ?? 0) > 0,
        (id) => this.minCosts.get(id) ?? Infinity,
      );
      if (this.freelyUsableSets.size >= FREELY_USABLE_PER_CONTEXT) this.freelyUsableSets.delete(this.freelyUsableSets.keys().next().value!);
    }
    this.freelyUsableSets.set(key, shards);
    return shards;
  }
}
