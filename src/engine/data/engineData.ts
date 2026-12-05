import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { buildData } from "../../services/shardData";
import type { CalculationParams, Data, FusionJson, Recipes, Shards } from "../../types/types";

/**
 * The parsed data files, loaded once per engine (per worker, or per test run).
 *
 * The recipe graph (131k recipes, ~7 MB) does not depend on any calculator setting:
 * only shard rates do. So it is built once here and every `Data` shares it, instead of
 * `buildData` rebuilding all of it for every params (which is what made the old
 * per-params Data cache cost ~7.4 MB per entry).
 */
export interface EngineData {
  readonly fusionJson: FusionJson;
  readonly defaultRates: Record<string, number>;
  /** Shared by every Data built from this EngineData. Never mutate it. */
  readonly recipes: Recipes;
}

const recipeGraphs = new WeakMap<FusionJson, Recipes>();

/** The recipe graph of `fusionJson`, built once per parsed file (memoised on the object). */
export const sharedRecipes = (fusionJson: FusionJson): Recipes => {
  let recipes = recipeGraphs.get(fusionJson);
  if (!recipes) {
    // buildData's recipe half reads no params; any params do.
    recipes = buildData(fusionJson, {}, DEFAULT_CALCULATION_PARAMS).recipes;
    recipeGraphs.set(fusionJson, recipes);
  }
  return recipes;
};

export const createEngineData = (fusionJson: FusionJson, defaultRates: Record<string, number>): EngineData => ({
  fusionJson,
  defaultRates,
  recipes: sharedRecipes(fusionJson),
});

/** Every shard with its effective rate for `params`: buildData's shard half, without rebuilding the recipes. */
export const shardTable = (fusionJson: FusionJson, defaultRates: Record<string, number>, params: CalculationParams): Shards =>
  buildData({ shards: fusionJson.shards, recipes: {} }, defaultRates, params).shards;

/** The `Data` the engine runs on for `params`: this params' shard table plus the shared recipe graph. */
export const dataForParams = ({ fusionJson, defaultRates, recipes }: EngineData, params: CalculationParams): Data => ({
  recipes,
  shards: shardTable(fusionJson, defaultRates, params),
});

/** JSON with ±Infinity/NaN kept apart from null (plain JSON writes all three as null). */
export const stableStringify = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? `#${v}` : v));

/** Custom rates in id order, so the same rates typed in a different order give the same key. */
const sortedRates = (rates: CalculationParams["customRates"]) => Object.fromEntries(Object.entries(rates).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/**
 * Every param buildData reads, as a cache key for the shard table. `craftPenalty` is
 * absent on purpose: it only affects the min-cost solve, never Data.
 */
export const dataKey = (params: CalculationParams): string =>
  stableStringify({
    customRates: sortedRates(params.customRates),
    hunterFortune: params.hunterFortune,
    safariFortune: params.safariFortune,
    excludeChameleon: params.excludeChameleon,
    frogBonus: params.frogBonus,
    newtLevel: params.newtLevel,
    salamanderLevel: params.salamanderLevel,
    lizardKingLevel: params.lizardKingLevel,
    leviathanLevel: params.leviathanLevel,
    pythonLevel: params.pythonLevel,
    kingCobraLevel: params.kingCobraLevel,
    seaSerpentLevel: params.seaSerpentLevel,
    tiamatLevel: params.tiamatLevel,
    crocodileLevel: params.crocodileLevel,
    kuudraTier: params.kuudraTier,
    moneyPerHour: params.moneyPerHour,
    customKuudraTime: params.customKuudraTime,
    kuudraTimeSeconds: params.kuudraTimeSeconds,
    noWoodenBait: params.noWoodenBait,
    rateAsCoinValue: params.rateAsCoinValue,
  });

/** Loads fusion-data.json and rates.json (static files under public/). */
export const loadEngineData = async (): Promise<EngineData> => {
  const load = async <T>(name: string): Promise<T> => {
    const response = await fetch(`${import.meta.env.BASE_URL}${name}`);
    if (!response.ok) throw new Error(`Failed to load ${name}: HTTP ${response.status}`);
    return (await response.json()) as T;
  };
  const [fusionJson, defaultRates] = await Promise.all([load<FusionJson>("fusion-data.json"), load<Record<string, number>>("rates.json")]);
  return createEngineData(fusionJson, defaultRates);
};
