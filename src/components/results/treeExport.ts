import type { Data, InventoryRecipeTree, RecipeTree, TreeExportOptions } from "../../types/types";
import { DEFAULT_TREE_EXPORT_OPTIONS } from "../../constants";
import { gzipBase64 } from "../../utilities";

/**
 * Clipboard formats understood by the SkyOcean, NoFrills and SkyHanni mods. Each is a
 * versioned prefix followed by gzipped, base64-encoded JSON.
 */

type SkyOceanTree =
  | { shard: string; method: "direct"; quantity: number }
  | {
      shard: string;
      method: "cycle";
      quantity: number;
      craftsExpected: number;
      outputQuantity: number;
      pureReptile: number;
      steps: { shard: string; inputs: [string, string] }[];
      inputRecipe?: SkyOceanTree;
      cycleInputs: SkyOceanTree[];
    }
  | {
      shard: string;
      method: "recipe";
      quantity: number;
      craftsExpected: number;
      outputQuantity: number;
      pureReptile: number;
      inputs: SkyOceanTree[];
    };

type NoFrillsSource = "Direct" | "Fuse" | "Cycle";
type MaterialList = { name: string; needed: number }[];

const toSkyOcean = (tree: RecipeTree): SkyOceanTree => {
  if (tree.method === "direct") return { shard: tree.shard, method: "direct", quantity: tree.quantity };

  if (tree.method === "cycle") {
    const outputQuantity = tree.steps[0].recipe.outputQuantity;
    return {
      shard: tree.shard,
      method: "cycle",
      quantity: tree.quantity,
      craftsExpected: tree.craftsNeeded,
      outputQuantity,
      pureReptile: tree.quantity / outputQuantity,
      steps: tree.steps.map((step) => ({ shard: step.outputShard, inputs: step.recipe.inputs })),
      inputRecipe: tree.inputRecipe ? toSkyOcean(tree.inputRecipe) : undefined,
      cycleInputs: tree.cycleInputs ? tree.cycleInputs.map(toSkyOcean) : [],
    };
  }

  const { outputQuantity } = tree.recipe;
  return {
    shard: tree.shard,
    method: "recipe",
    quantity: tree.quantity,
    craftsExpected: tree.craftsNeeded,
    outputQuantity,
    pureReptile: (tree.quantity - tree.craftsNeeded * outputQuantity) / outputQuantity,
    inputs: tree.inputs ? tree.inputs.map(toSkyOcean) : [],
  };
};

/** A single tree node: an inventory tree without its split (array) nodes. A RecipeTree node is one too. */
type TreeNode = Exclude<InventoryRecipeTree, InventoryRecipeTree[]>;

const flattenParts = (tree: InventoryRecipeTree): TreeNode[] => (Array.isArray(tree) ? tree.flatMap(flattenParts) : [tree]);

/** Input trees grouped by shard, in first-seen order: several crafted parts of one shard share one list of inputs. */
const groupByShard = (trees: InventoryRecipeTree[]): TreeNode[][] => {
  const groups = new Map<string, TreeNode[]>();
  for (const part of trees.flatMap(flattenParts)) groups.set(part.shard, [...(groups.get(part.shard) ?? []), part]);
  return [...groups.values()];
};

/**
 * The parts of one shard demand (taken from the inventory, farmed, crafted by one or more recipes)
 * as one SkyOcean node for the whole amount. SkyOcean has no "owned" node: it counts the shards in
 * the player's Hunting Box against each node's quantity itself, so an owned shard is a plain direct
 * node, and a crafted node's quantity includes the owned part while its inputs cover only what is
 * crafted. A tree without inventory parts exports exactly like skyOceanTreeString.
 */
const inventoryToSkyOcean = (parts: TreeNode[]): SkyOceanTree => {
  const shard = parts[0].shard;
  const quantity = parts.reduce((sum, part) => sum + part.quantity, 0);
  const crafted = parts.filter((part) => part.method === "recipe" || part.method === "cycle");
  if (crafted.length === 0) return { shard, method: "direct", quantity };

  // One node can hold one method: the largest crafted part's. (Several recipes for one shard happen
  // when owned shards make an alternative cheaper for part of the amount; a cycle never shares.)
  const main = crafted.reduce((largest, part) => (part.quantity > largest.quantity ? part : largest));
  if (main.method === "cycle") {
    const outputQuantity = main.steps[0].recipe.outputQuantity;
    return {
      shard,
      method: "cycle",
      quantity,
      craftsExpected: main.craftsNeeded,
      outputQuantity,
      pureReptile: main.quantity / outputQuantity,
      steps: main.steps.map((step) => ({ shard: step.outputShard, inputs: step.recipe.inputs })),
      inputRecipe: main.inputRecipe ? inventoryToSkyOcean(flattenParts(main.inputRecipe)) : undefined,
      cycleInputs: main.cycleInputs.map((input) => inventoryToSkyOcean(flattenParts(input))),
    };
  }

  const recipes = crafted.filter((part) => part.method === "recipe");
  const craftedQuantity = recipes.reduce((sum, part) => sum + part.quantity, 0);
  const craftsExpected = recipes.reduce((sum, part) => sum + part.craftsNeeded, 0);
  const { outputQuantity } = main.recipe;
  // One recipe keeps its two inputs as they are (same shape as a plain export); several are merged by shard.
  const inputs =
    recipes.length === 1
      ? main.inputs.map((input) => inventoryToSkyOcean(flattenParts(input)))
      : groupByShard(recipes.flatMap((part) => part.inputs)).map(inventoryToSkyOcean);
  return {
    shard,
    method: "recipe",
    quantity,
    craftsExpected,
    outputQuantity,
    pureReptile: (craftedQuantity - craftsExpected * outputQuantity) / outputQuantity,
    inputs,
  };
};

/**
 * Sum node quantities by `keyOf(node)`, visiting every node (keyOf returns null to skip one).
 * Takes inventory trees too: split nodes are walked into, and inventory leaves have no children.
 */
const sumNodes = (tree: InventoryRecipeTree, keyOf: (node: TreeNode) => string | null): Map<string, number> => {
  const totals = new Map<string, number>();
  const visit = (node: InventoryRecipeTree | undefined) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const key = keyOf(node);
    if (key !== null) totals.set(key, (totals.get(key) || 0) + node.quantity);
    if (node.method === "recipe") node.inputs?.forEach(visit);
    else if (node.method === "cycle") {
      visit(node.inputRecipe);
      node.cycleInputs.forEach(visit);
    }
  };
  visit(tree);
  return totals;
};

/**
 * Adds shards taken from the inventory to the entry `keyFor` picks for that shard. A shard
 * with no entry is skipped: it is fully covered by the inventory, so there is nothing to track.
 */
const addOwned = (totals: Map<string, number>, tree: InventoryRecipeTree, keyFor: (shardId: string) => string | undefined): void => {
  const owned = sumNodes(tree, (node) => (node.method === "inventory" ? node.shard : null));
  for (const [shardId, quantity] of owned) {
    const key = keyFor(shardId);
    if (key !== undefined) totals.set(key, (totals.get(key) || 0) + quantity);
  }
};

const NO_FRILLS_SOURCE: Record<RecipeTree["method"], NoFrillsSource> = { direct: "Direct", recipe: "Fuse", cycle: "Cycle" };

const encode = (prefix: string, payload: unknown) => prefix + gzipBase64(JSON.stringify(payload));

const toMaterialList = (quantities: Map<string, number>, data: Data): MaterialList =>
  Array.from(quantities, ([shardId, needed]) => ({ name: data.shards[shardId].name, needed }));

export const skyOceanTreeString = (tree: RecipeTree): string => encode("<SkyOceanRecipe>(V2):", toSkyOcean(tree));

/** An inventory result's tree for SkyOcean, which counts the player's owned shards itself (see inventoryToSkyOcean). */
export const skyOceanInventoryTreeString = (tree: InventoryRecipeTree): string => encode("<SkyOceanRecipe>(V2):", inventoryToSkyOcean(flattenParts(tree)));

/**
 * Every node, tagged with how it is obtained. With `countOwned`, shards taken from the inventory
 * are added to the entry of the same shard; without it they are left out, so only the remaining
 * work is listed.
 */
export const noFrillsTreeString = (tree: InventoryRecipeTree, data: Data, options: TreeExportOptions = DEFAULT_TREE_EXPORT_OPTIONS): string => {
  const totals = sumNodes(tree, (node) => (node.method === "inventory" ? null : `${node.shard}|${NO_FRILLS_SOURCE[node.method]}`));
  if (options.countOwned) addOwned(totals, tree, (shardId) => Array.from(totals.keys()).find((key) => key.startsWith(`${shardId}|`)));
  const list = Array.from(totals, ([key, needed]) => {
    const [shardId, source] = key.split("|");
    return { name: data.shards[shardId].name, needed, source: source as NoFrillsSource };
  });
  return encode("<NoFrillsRecipe>(V1):", list);
};

/**
 * Directly-gathered shards, plus:
 * - `includeFused`: fused (and cycled) shards, so the tracker also shows when enough are fused.
 * - `countOwned`: shards taken from the inventory, added to the listed shard they belong to.
 *   SkyHanni's tracker compares `needed` with the shards the player owns, so it needs the full
 *   amount; without them it shows owned / missing instead of owned / total.
 */
export const skyHanniTreeString = (tree: InventoryRecipeTree, data: Data, options: TreeExportOptions = DEFAULT_TREE_EXPORT_OPTIONS): string => {
  const totals = sumNodes(tree, (node) => {
    if (node.method === "direct") return node.shard;
    if (node.method === "inventory") return null;
    return options.includeFused ? node.shard : null;
  });
  if (options.countOwned) addOwned(totals, tree, (shardId) => (totals.has(shardId) ? shardId : undefined));
  return encode("<SkyHanniRecipe>(V1):", toMaterialList(totals, data));
};

/**
 * Several trees as one export (multi-shard mode). A list of trees is walked like a split node,
 * so amounts of the same shard are added up across trees.
 */
export const noFrillsTreesString = (trees: InventoryRecipeTree[], data: Data, options?: TreeExportOptions): string => noFrillsTreeString(trees, data, options);

export const skyHanniTreesString = (trees: InventoryRecipeTree[], data: Data, options?: TreeExportOptions): string => skyHanniTreeString(trees, data, options);

/** A flat material total (multi-shard mode), every entry treated as directly gathered. */
export const noFrillsMaterialsString = (totalQuantities: Map<string, number>, data: Data): string =>
  encode(
    "<NoFrillsRecipe>(V1):",
    toMaterialList(totalQuantities, data).map((item) => ({ ...item, source: "Direct" as const })),
  );

export const skyHanniMaterialsString = (totalQuantities: Map<string, number>, data: Data): string =>
  encode("<SkyHanniRecipe>(V1):", toMaterialList(totalQuantities, data));
