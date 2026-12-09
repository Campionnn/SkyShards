import type { CalculationOutcome } from "../../pages/calculator/calculations";
import type { CalculationFormData } from "../../schemas";
import type { CalculationResult, InventoryCalculationResult, InventoryRecipeTree } from "../../types/types";
import type { Target } from "./targets";

// Reading a calculation outcome the way every block of the page needs it: which targets it was for, each target's own
// result and tree, and what it takes from the inventory. Pure; the results and tree lanes derive their views from these.

export type AnyResult = CalculationResult | InventoryCalculationResult;

/**
 * The targets an outcome was calculated for, in list order: Multi-Shard's selection (multi / plan runs), else the one
 * target (single / inventory runs, by the key the run resolved).
 */
export const outcomeTargetsOf = (outcome: CalculationOutcome | null, form: CalculationFormData | null): Target[] => {
  if (!outcome || !form) return [];
  if (outcome.mode === "standard" && form.materialsOnly) {
    const quantities = new Map((form.shardQuantities ?? []).map(({ shard, quantity }) => [shard.id, quantity]));
    return (form.selectedShardKeys ?? []).map((shard) => ({ shard, quantity: quantities.get(shard) || 1 }));
  }
  return outcome.targetShardKey ? [{ shard: outcome.targetShardKey, quantity: form.quantity }] : [];
};

/** Each target's own result: the per-shard results (2+ targets), or the one result for the one target. */
export const ownResults = (outcome: CalculationOutcome | null, targets: readonly Target[]): Map<string, AnyResult> => {
  const own = new Map<string, AnyResult>();
  if (!outcome) return own;
  if (outcome.mode === "standard" && outcome.perShardResults.size > 0) outcome.perShardResults.forEach((result, id) => own.set(id, result));
  else if (targets[0]) own.set(targets[0].shard, outcome.result);
  return own;
};

/** The tree shown for a target (`tab`; the first target when it has none) and how many shards it yields. */
export const treeOf = (outcome: CalculationOutcome | null, tab: string | null): { tree: InventoryRecipeTree; produced: number } | null => {
  if (!outcome) return null;
  if (outcome.mode === "standard" && outcome.perShardResults.size > 0) {
    const result = (tab && outcome.perShardResults.get(tab)) || outcome.perShardResults.values().next().value;
    return result?.tree ? { tree: result.tree, produced: Math.floor(result.totalShardsProduced) } : null;
  }
  return outcome.result.tree ? { tree: outcome.result.tree, produced: Math.floor(outcome.result.totalShardsProduced) } : null;
};

/** What a tree takes from the inventory (id → count), added into `into`. */
export const inventoryUsedBy = (tree: InventoryRecipeTree, into = new Map<string, number>()): Map<string, number> => {
  if (Array.isArray(tree)) {
    tree.forEach((part) => inventoryUsedBy(part, into));
    return into;
  }
  if (tree.method === "inventory") into.set(tree.shard, (into.get(tree.shard) ?? 0) + tree.quantity);
  else if (tree.method === "recipe") tree.inputs.forEach((input) => inventoryUsedBy(input, into));
  else if (tree.method === "cycle") [tree.inputRecipe, ...tree.cycleInputs].forEach((input) => inventoryUsedBy(input, into));
  return into;
};

/** What the whole outcome takes from the inventory (every target's tree; empty without inventory trees). */
export const inventoryUsedByOutcome = (outcome: CalculationOutcome | null, targets: readonly Target[]): Map<string, number> => {
  const used = new Map<string, number>();
  ownResults(outcome, targets).forEach((result) => result.tree && inventoryUsedBy(result.tree, used));
  return used;
};
