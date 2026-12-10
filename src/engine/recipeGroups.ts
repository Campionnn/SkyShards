import type { Recipe } from "../types/types";

// The ways to make one shard, grouped the way the old Alternative Recipes dialog did (d50df21^ modals/alternativeOptions.ts,
// owner 2026-12-09: "the grouping ... was an important UX"): mirrored recipes (same inputs in either order, same output and
// cost) are dropped, then every recipe is grouped under whichever of its inputs appears in the most recipes (the left one on
// a tie). Grove's 5,860 recipes become 23 groups, Tiamat's 42 two. Pure: the engine uses it to choose which options to re-plan
// (one per group), the inspector to show them.

/** The fields grouping needs (RecipeOptionCost satisfies it). */
export interface GroupableOption {
  recipe: Recipe | null;
  unitCostWithInventory: number;
  isCurrent: boolean;
}

export interface RecipeGroup<T extends GroupableOption> {
  /** The shared input: the shard most of the shard's recipes use. */
  key: string;
  /** Cheapest first (per shard, with the inventory); the current recipe leads a tie. */
  options: T[];
}

export interface GroupedOptions<T extends GroupableOption> {
  /** Farming / buying the shard (no recipe), when it is an option. */
  direct: T | null;
  /** Groups, cheapest best option first. */
  groups: RecipeGroup<T>[];
}

const byCost = <T extends GroupableOption>(a: T, b: T) =>
  a.unitCostWithInventory - b.unitCostWithInventory || (a.isCurrent === b.isCurrent ? 0 : a.isCurrent ? -1 : 1);

export const groupRecipeOptions = <T extends GroupableOption>(options: readonly T[]): GroupedOptions<T> => {
  const direct = options.find((option) => option.recipe === null) ?? null;
  const seen = new Set<string>();
  const recipes = options.filter((option) => {
    if (!option.recipe) return false;
    const [a, b] = [...option.recipe.inputs].sort();
    const key = `${a}+${b}x${option.recipe.outputQuantity}@${option.unitCostWithInventory}`;
    // The current recipe always stays (a mirror of it must not hide it).
    if (seen.has(key) && !option.isCurrent) return false;
    seen.add(key);
    return true;
  });
  const counts = new Map<string, number>();
  for (const option of recipes) for (const shard of option.recipe!.inputs) counts.set(shard, (counts.get(shard) ?? 0) + 1);
  const byKey = new Map<string, T[]>();
  for (const option of recipes) {
    const [a, b] = option.recipe!.inputs;
    const key = (counts.get(a) ?? 0) >= (counts.get(b) ?? 0) ? a : b;
    const group = byKey.get(key);
    if (group) group.push(option);
    else byKey.set(key, [option]);
  }
  const groups = [...byKey].map(([key, group]) => ({ key, options: group.sort(byCost) }));
  groups.sort((a, b) => byCost(a.options[0], b.options[0]));
  return { direct, groups };
};
