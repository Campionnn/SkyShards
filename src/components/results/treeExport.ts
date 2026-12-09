import type { Data, InventoryRecipeTree, RecipeTree, Shard, TreeExportOptions } from "../../types/types";

/** What the NoFrills export needs to know: only whether the player's NoFrills reads their Hunting Box. */
type NoFrillsExportOptions = Pick<TreeExportOptions, "noFrillsReadsBox">;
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

const sumQuantity = (parts: TreeNode[]) => parts.reduce((sum, part) => sum + part.quantity, 0);

/**
 * What SkyOcean still asks for at a child exported with quantity `quantity`, under a parent exported
 * with `parentQuantity` of which `parentMissing` isn't in the Hunting Box. SkyOcean (RecipeView,
 * CraftHelperContext.amountThroughParents) credits a child with the share of the parent already
 * covered: floor(quantity × covered / parentQuantity), in 32-bit floats like the Kotlin it mirrors.
 */
const skyOceanStillNeeded = (quantity: number, parentQuantity: number, parentMissing: number): number => {
  const covered = Math.fround((parentQuantity - parentMissing) / Math.fround(parentQuantity));
  return quantity - Math.min(Math.max(Math.floor(Math.fround(quantity * covered)), 0), quantity);
};

/**
 * The quantity to export for a child the site needs `needed` of, so that SkyOcean, after crediting it
 * for the parent's owned share, asks for exactly `needed`. Without an owned share it is `needed`.
 */
const scaleForSkyOcean = (needed: number, parentQuantity: number, parentMissing: number): number => {
  if (parentMissing >= parentQuantity) return needed;
  const estimate = Math.floor((needed * parentQuantity) / parentMissing);
  for (const quantity of [estimate, estimate + 1, estimate - 1, estimate + 2]) {
    if (quantity >= needed && skyOceanStillNeeded(quantity, parentQuantity, parentMissing) === needed) return quantity;
  }
  return estimate;
};

/**
 * The parts of one shard demand (taken from the inventory, farmed, crafted by one or more recipes)
 * as one SkyOcean node, the way SkyOcean reads a tree: each node's quantity is the whole amount, and
 * SkyOcean takes what the player owns from their Hunting Box itself. When part of a node is owned,
 * SkyOcean credits the node's inputs with that same share ("amount through parents"), so the inputs
 * here are scaled up by quantity / missing: after SkyOcean's credit they ask for exactly what the
 * site plans to craft. An owned shard is a plain direct node. A tree without inventory parts exports
 * exactly like skyOceanTreeString.
 *
 * `quantity` is what this node is exported with (already scaled by its parent); the root's is its demand.
 */
const inventoryToSkyOcean = (parts: TreeNode[], quantity: number = sumQuantity(parts)): SkyOceanTree => {
  const shard = parts[0].shard;
  const crafted = parts.filter((part) => part.method === "recipe" || part.method === "cycle");
  if (crafted.length === 0) return { shard, method: "direct", quantity };
  // Not taken from the inventory: what SkyOcean will find missing in the Hunting Box at this node.
  const missing = sumQuantity(parts.filter((part) => part.method !== "inventory"));
  const input = (group: TreeNode[]) => inventoryToSkyOcean(group, scaleForSkyOcean(sumQuantity(group), quantity, missing));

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
  // So is a recipe that takes the same shard twice once part of it is owned: SkyOcean hands out the Hunting
  // Box in its own order, so two nodes of one shard could swap which is owned and which is crafted.
  const [first, second] = main.inputs.map(flattenParts);
  const ownedTwins = recipes.length === 1 && first[0].shard === second[0].shard && [...first, ...second].some((part) => part.method === "inventory");
  const groups = recipes.length > 1 || ownedTwins ? groupByShard(recipes.flatMap((part) => part.inputs)) : [first, second];
  const inputs = groups.map(input);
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

/**
 * The name SkyHanni finds this shard by. SkyHanni (ItemResolutionQuery.attributeNameToInternalName) looks
 * a shard up as "SHARD_" + its name in capitals with underscores, the Bazaar id, plus a few renames of its
 * own. Some Bazaar ids don't follow the shard's name, and SkyHanni skips a shard it can't find: Packrat's
 * id is SHARD_PACKRAT_SKULL, which its renames don't cover. For those the name is spelled from the Bazaar
 * id ("Packrat Skull"), which SkyHanni always finds; it shows its own name for the shard either way.
 */
const skyHanniName = (shard: Shard): string => {
  const id = shard.internal_id;
  if (!id?.startsWith("SHARD_") || id === `SHARD_${shard.name.toUpperCase().split(" ").join("_")}`) return shard.name;
  return id
    .slice("SHARD_".length)
    .split("_")
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(" ");
};

const toMaterialList = (quantities: Map<string, number>, data: Data, nameOf: (shard: Shard) => string = (shard) => shard.name): MaterialList =>
  Array.from(quantities, ([shardId, needed]) => ({ name: nameOf(data.shards[shardId]), needed }));

export const skyOceanTreeString = (tree: RecipeTree): string => encode("<SkyOceanRecipe>(V2):", toSkyOcean(tree));

/** An inventory result's tree for SkyOcean, which counts the player's owned shards itself (see inventoryToSkyOcean). */
export const skyOceanInventoryTreeString = (tree: InventoryRecipeTree): string => encode("<SkyOceanRecipe>(V2):", inventoryToSkyOcean(flattenParts(tree)));

/**
 * Every node, tagged with how it is obtained (Direct, Fuse, Cycle), for NoFrills' Shard Tracker.
 *
 * NoFrills (ShardTracker.importTreeData) imports each entry with 0 obtained and counts the shards the
 * player gets from then on, so by default the shards taken from the inventory are left out: only the
 * remaining work is listed. With its "Apply From Box" setting on it reads the Hunting Box instead, and
 * then `readsHuntingBox` adds them to the entry of the same shard, for owned / total.
 */
export const noFrillsTreeString = (tree: InventoryRecipeTree, data: Data, options: NoFrillsExportOptions = DEFAULT_TREE_EXPORT_OPTIONS): string => {
  const totals = sumNodes(tree, (node) => (node.method === "inventory" ? null : `${node.shard}|${NO_FRILLS_SOURCE[node.method]}`));
  // NoFrills applies the Hunting Box to one entry per shard, the last one listed: the owned shards go there.
  if (options.noFrillsReadsBox)
    addOwned(totals, tree, (shardId) =>
      Array.from(totals.keys())
        .reverse()
        .find((key) => key.startsWith(`${shardId}|`)),
    );
  const list = Array.from(totals, ([key, needed]) => {
    const [shardId, source] = key.split("|");
    return { name: data.shards[shardId].name, needed, source: source as NoFrillsSource };
  });
  return encode("<NoFrillsRecipe>(V1):", list);
};

/**
 * The directly gathered shards, for SkyHanni's Shard Tracker, which shows "in your Hunting Box / needed"
 * (ShardTrackerDisplay). So `needed` is the whole amount, shards taken from the inventory included:
 * without them a shard would show as done while the player still has to get the rest. Only direct
 * shards, as SkyHanni imports from NoFrills strings too: fused shards are used up by the next fusion,
 * so their Hunting Box count wouldn't show progress.
 */
export const skyHanniTreeString = (tree: InventoryRecipeTree, data: Data): string => {
  const totals = sumNodes(tree, (node) => (node.method === "direct" ? node.shard : null));
  addOwned(totals, tree, (shardId) => (totals.has(shardId) ? shardId : undefined));
  return encode("<SkyHanniRecipe>(V1):", toMaterialList(totals, data, skyHanniName));
};

/**
 * Several trees as one export (multi-shard mode). A list of trees is walked like a split node,
 * so amounts of the same shard are added up across trees.
 */
export const noFrillsTreesString = (trees: InventoryRecipeTree[], data: Data, options?: NoFrillsExportOptions): string =>
  noFrillsTreeString(trees, data, options);

export const skyHanniTreesString = (trees: InventoryRecipeTree[], data: Data): string => skyHanniTreeString(trees, data);

/** A flat material total (multi-shard mode without trees), every entry treated as directly gathered. */
export const noFrillsMaterialsString = (totalQuantities: Map<string, number>, data: Data): string =>
  encode(
    "<NoFrillsRecipe>(V1):",
    toMaterialList(totalQuantities, data).map((item) => ({ ...item, source: "Direct" as const })),
  );

export const skyHanniMaterialsString = (totalQuantities: Map<string, number>, data: Data): string =>
  encode("<SkyHanniRecipe>(V1):", toMaterialList(totalQuantities, data, skyHanniName));
