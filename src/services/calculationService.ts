import type { CalculationParams, Data, FusionJson, Recipe, RecipeOverride } from "../types/types";
import { dataKey, shardTable, sharedRecipes } from "../engine/data/engineData";
import { DataService } from "./dataService";
import { areRecipesEqual, calculateMultipliers, computeCycleQuantities, getDirectCost, getEffectiveOutputQuantity } from "./fusionMath";
import { computeExclusivityScores, computeMinCosts, findCycleNodes } from "./minCostSolver";
import { assignQuantities, buildRecipeTree, calculateTotalTimeFromQuantities, collectTreeStats } from "./recipeTree";

export { snapToInteger, craftsForQuantity } from "./fusionMath";

const DATA_CACHE_LIMIT = 50;

/**
 * Main-thread access to the engine's pure functions, for pages that need Data or min
 * costs outside the calculator (Profits, Fusion Lines) and for tests. The calculator
 * itself goes through `engineClient` (the engine worker).
 */
export class CalculationService {
  private static instance: CalculationService | undefined;

  public static getInstance(): CalculationService {
    return (CalculationService.instance ??= new CalculationService());
  }

  /**
   * Built Data per params, oldest evicted first. Each entry is only a shard table
   * (~100 KB): the recipe graph is shared by all of them (engine/data/engineData).
   */
  private dataCache = new Map<string, Data>();
  private defaultRates: Record<string, number> = {};

  /** Base rates.json values (rate > 0 ⇒ directly obtainable). Available after the first parseData/buildData call; empty before that. */
  public getDefaultRates(): Record<string, number> {
    return this.defaultRates;
  }

  /** Loads fusion-data.json and rates.json (cached by DataService) and builds Data for these params. */
  async parseData(params: CalculationParams): Promise<Data> {
    const cacheKey = dataKey(params);
    const cached = this.dataCache.get(cacheKey);
    if (cached) return cached;

    try {
      const dataService = DataService.getInstance();
      const [fusionJson, defaultRates] = await Promise.all([dataService.loadFusionJson(), dataService.loadDefaultRates()]);
      const result = this.buildData(fusionJson, defaultRates, params);

      if (this.dataCache.size > DATA_CACHE_LIMIT) {
        const oldestKey = this.dataCache.keys().next().value;
        if (oldestKey) this.dataCache.delete(oldestKey);
      }
      this.dataCache.set(cacheKey, result);
      return result;
    } catch (error) {
      throw new Error(`Failed to parse data: ${error}`);
    }
  }

  /** shardData's buildData, with the recipe graph built once per fusion-data file and shared. */
  buildData(fusionJson: FusionJson, defaultRates: Record<string, number>, params: CalculationParams): Data {
    this.defaultRates = defaultRates;
    return { recipes: sharedRecipes(fusionJson), shards: shardTable(fusionJson, defaultRates, params) };
  }

  // Pure engine functions, exposed on the instance for existing callers.
  calculateMultipliers = calculateMultipliers;
  getEffectiveOutputQuantity = getEffectiveOutputQuantity;
  getDirectCost = getDirectCost;
  areRecipesEqual = areRecipesEqual;
  computeMinCosts = computeMinCosts;
  computeExclusivityScores = computeExclusivityScores;
  findCycleNodes = findCycleNodes;
  buildRecipeTree = buildRecipeTree;
  assignQuantities = assignQuantities;
  computeCycleQuantities = computeCycleQuantities;
  collectTreeStats = collectTreeStats;
  calculateTotalTimeFromQuantities = calculateTotalTimeFromQuantities;

  /** Replaces any existing override for `shardId` with `selectedRecipe` (null = obtain directly). */
  applyRecipeOverride(shardId: string, selectedRecipe: Recipe | null, existingOverrides: RecipeOverride[] = []): RecipeOverride[] {
    return [...existingOverrides.filter((o) => o.shardId !== shardId), { shardId, recipe: selectedRecipe }];
  }
}
