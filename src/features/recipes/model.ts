import type { FusionJson, Shard } from "../../types/types";
import { categorizeAndGroupRecipes, processOutputRecipes, type GroupedRecipe, type PairRecipe } from "../../utilities/recipeUtils";

// The Recipes page's data (P7, S6; docs/revamp/recipes-revamp.md): today's recipes and today's groups, unchanged
// (utilities/recipeUtils `categorizeAndGroupRecipes`: same recipes, same groups, keyed by content), in both modes.
// Pure: no React, no engine.

/** "out": how to make the shard (?out=, the Output Shard field). "in": what you can make with it (?in=, the Input Shard field). */
export type Side = "out" | "in";
export type Category = GroupedRecipe["fusionType"];

/** Today's category heads and their second lines (labels kept as they are). */
export const CATEGORIES: readonly { type: Category; heading: string; sub: string }[] = [
  { type: "special", heading: "Special Fusions", sub: "Produces 2 shards" },
  { type: "id", heading: "ID Fusions", sub: "Produces 1 shard" },
  { type: "chameleon", heading: "Chameleon Fusions", sub: "Produces 1 shard" },
];

/** A recipe's identity for prices: inputs in either order, the output and how many it makes. */
export const recipeKey = (output: string, a: string, b: string, quantity: number): string => {
  const [x, y] = a < b ? [a, b] : [b, a];
  return `${output}:${x}+${y}x${quantity}`;
};

export const pairKey = (r: PairRecipe): string => recipeKey(r.output, r.input1, r.input2, r.quantity);

/** One row of the result: a single recipe, a common-shard group (one side varies) or a matrix group (both vary). */
export interface RecipeRowModel {
  /** Today's content key (a row keeps its state while the filter changes). */
  key: string;
  category: Category;
  output: string;
  kind: "single" | "common" | "matrix";
  /** Every recipe of the row, in today's order. */
  recipes: PairRecipe[];
  /** Which side varies (output mode): left, right, both (a matrix) or none (a single recipe). */
  varies: "left" | "right" | "both" | "none";
}

export interface RecipeResult {
  /** Recipes before grouping (today's count). */
  total: number;
  rows: Record<Category, RecipeRowModel[]>;
}

/** Every two-input recipe that uses `shardId` as either input (today's getInputRecipes). */
export const inputRecipes = (shardId: string, fusion: FusionJson): PairRecipe[] => {
  const recipes: PairRecipe[] = [];
  for (const [output, data] of Object.entries(fusion.recipes)) {
    for (const [quantityText, list] of Object.entries(data)) {
      const quantity = parseInt(quantityText, 10);
      for (const recipe of list) {
        if (recipe.length !== 2) continue;
        const [input1, input2] = recipe;
        if (input1 === shardId || input2 === shardId) recipes.push({ input1, input2, quantity, output });
      }
    }
  }
  return recipes;
};

/** Every recipe that makes `shardId` (today's processOutputRecipes; it reads only the id). */
export const outputRecipes = (shardId: string, fusion: FusionJson): PairRecipe[] => processOutputRecipes({ id: shardId } as Shard, fusion);

export const distinctCount = (ids: readonly string[]): number => new Set(ids).size;

/** Today's row key (RecipePage groupKey). */
export const groupKey = (group: GroupedRecipe): string => {
  const { input1, input2, output, quantity } = group.recipes[0];
  return `${input1}-${input2}-${output}-${quantity}-${group.recipes.length}-${group.variantLeft?.join(",") ?? ""}`;
};

const toRow = (group: GroupedRecipe): RecipeRowModel => {
  const kind = group.matrix ? "matrix" : group.isGroup ? "common" : "single";
  const left = distinctCount(group.recipes.map((r) => r.input1));
  const right = distinctCount(group.recipes.map((r) => r.input2));
  const varies = kind === "matrix" || (left > 1 && right > 1) ? "both" : left > 1 ? "left" : right > 1 ? "right" : "none";
  return { key: groupKey(group), category: group.fusionType, output: group.recipes[0].output, kind, recipes: group.recipes, varies };
};

const EMPTY_ROWS = (): Record<Category, RecipeRowModel[]> => ({ special: [], id: [], chameleon: [] });

/** The recipes for one side, in today's groups. */
export const buildResult = (side: Side, shardId: string, fusion: FusionJson): RecipeResult => {
  const recipes = side === "out" ? outputRecipes(shardId, fusion) : inputRecipes(shardId, fusion);
  const rows = EMPTY_ROWS();
  if (recipes.length === 0) return { total: 0, rows };
  const grouped = categorizeAndGroupRecipes(recipes, fusion);
  for (const { type } of CATEGORIES) rows[type] = grouped[type].map(toRow);
  return { total: recipes.length, rows };
};

/** How many recipes the question has for the shard (the swap to the other question shows only when it has some). */
export const countRecipes = (side: Side, shardId: string, fusion: FusionJson): number =>
  side === "in" ? inputRecipes(shardId, fusion).length : outputRecipes(shardId, fusion).length;

/** Every row of a result, in section order. */
export const allRows = (result: RecipeResult): RecipeRowModel[] => CATEGORIES.flatMap(({ type }) => result.rows[type]);

/** Input mode: the picked shard's partner in a recipe (the picked shard itself when it fuses with itself). */
export const partnerOf = (r: Pick<PairRecipe, "input1" | "input2">, shardId: string): string => (r.input1 === shardId ? r.input2 : r.input1);

/** How many copies of `shardId` a recipe takes (2 when it fuses with itself). */
export const copiesOf = (r: Pick<PairRecipe, "input1" | "input2">, shardId: string): number => Number(r.input1 === shardId) + Number(r.input2 === shardId);

/** Output mode: how many other shards each varying side of a row offers ("Caiman or 28 others"). */
export const othersOf = (row: Pick<RecipeRowModel, "varies">, recipes: readonly PairRecipe[]): { left: number; right: number } => ({
  left: row.varies === "left" || row.varies === "both" ? distinctCount(recipes.map((r) => r.input1)) - 1 : 0,
  right: row.varies === "right" || row.varies === "both" ? distinctCount(recipes.map((r) => r.input2)) - 1 : 0,
});

const nameHas = (fusion: FusionJson, id: string, term: string) => (fusion.shards[id]?.name.toLowerCase() ?? "").includes(term);

/**
 * Today's filter, by recipe: a recipe matches when one of its names (inputs or output) has the text, so the picked shard's
 * own name matches everything. A row shows only its matching recipes (a match hidden in a group comes up front, and counts
 * are matches only).
 */
export const recipeMatches = (r: PairRecipe, text: string, fusion: FusionJson): boolean => {
  const term = text.trim().toLowerCase();
  if (!term) return true;
  return nameHas(fusion, r.input1, term) || nameHas(fusion, r.input2, term) || nameHas(fusion, r.output, term);
};
