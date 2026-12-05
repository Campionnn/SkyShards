import { areRecipesEqual, calculateMultipliers, getDirectCost, recipeUnitCost } from "../services/fusionMath";
import type { AlternativeRecipeOption, AlternativeSelectionContext, CalculationParams, Data } from "../types/types";

/** The alternative-recipe modal's options: the direct option apart, fusion recipes grouped by first input. */
export type GroupedAlternatives = { direct: AlternativeRecipeOption | null; grouped: Record<string, AlternativeRecipeOption[]> };

/**
 * Options for the recipe-override modal, priced with already-solved min costs. For a
 * recipe node: every recipe for the shard plus the direct option, with the current one
 * marked. For a direct input: every recipe, nothing marked.
 */
export const alternativesForNode = (
  data: Data,
  params: CalculationParams,
  minCosts: Map<string, number>,
  shardId: string,
  context: AlternativeSelectionContext,
): GroupedAlternatives => {
  const forDirectInput = !!context?.isDirectInput;
  const { craftPenalty, crocodileMultiplier } = calculateMultipliers(params);

  const alternatives: AlternativeRecipeOption[] = (data.recipes[shardId] || []).map((recipe) => {
    const cost = recipeUnitCost(recipe, data, minCosts, craftPenalty, crocodileMultiplier);
    return { recipe, cost, timePerShard: cost, isCurrent: false };
  });
  if (!forDirectInput) {
    const directCost = getDirectCost(data.shards[shardId], params.rateAsCoinValue);
    alternatives.push({ recipe: null, cost: directCost, timePerShard: directCost, isCurrent: false });
  }

  const result = groupAlternatives(alternatives);
  if (!forDirectInput) {
    if (result.direct) result.direct.isCurrent = areRecipesEqual(result.direct.recipe, context.currentRecipe);
    for (const group of Object.values(result.grouped)) {
      for (const alt of group) alt.isCurrent = areRecipesEqual(alt.recipe, context.currentRecipe);
    }
  }
  return result;
};

/** Splits off the direct option, dedupes fusion recipes, and groups them by first input, cheapest first. */
const groupAlternatives = (alternatives: AlternativeRecipeOption[]): GroupedAlternatives => {
  const direct = alternatives.find((alt) => alt.recipe === null) || null;

  const seen = new Set<string>();
  const grouped: Record<string, AlternativeRecipeOption[]> = {};
  for (const alt of alternatives) {
    if (!alt.recipe) continue;
    const key = `${alt.recipe.inputs[0]}-${alt.recipe.inputs[1]}-${alt.recipe.outputQuantity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    (grouped[alt.recipe.inputs[0]] ??= []).push(alt);
  }

  for (const group of Object.values(grouped)) {
    group.sort((a, b) => a.timePerShard - b.timePerShard);
  }
  return { direct, grouped };
};
