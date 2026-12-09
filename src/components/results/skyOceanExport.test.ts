import { describe, expect, it } from "vitest";
import { CalculationService } from "../../services/calculationService";
import { InvCalculationService } from "../../services/invCalculationService";
import { makeParams } from "../../test/fixtures";
import { craftShortfall, decodeSkyOcean, leafShortfall, simulateSkyOcean, type SkyOceanElement } from "../../test/skyOceanImport";
import type { InventoryCalculationResult, InventoryRecipeTree, RecipeTree } from "../../types/types";
import { skyOceanInventoryTreeString, skyOceanTreeString } from "./treeExport";

/**
 * The SkyOcean export of inventory results, checked the way the player sees it: each export is pasted
 * into a port of SkyOcean's own import and craft helper (src/test/skyOceanImport.ts), with the
 * player's inventory as their Hunting Box, and what SkyOcean then asks for has to be exactly the
 * site's plan: the same shards to farm or buy and the same fusions. Trees come from the real calculator.
 */

const PARAMS = makeParams({ hunterFortune: 300, crocodileLevel: 10 });
const inv = InvCalculationService.getInstance();

const lower = (map: Map<string, number>) => new Map([...map].map(([shard, n]) => [shard.toLowerCase(), n]));

/** The site's fusions per shard: every recipe part's output. */
const siteCrafts = (tree: InventoryRecipeTree) => {
  const totals = new Map<string, number>();
  const visit = (node: InventoryRecipeTree) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.method !== "recipe") return;
    totals.set(node.shard.toLowerCase(), (totals.get(node.shard.toLowerCase()) ?? 0) + node.quantity);
    node.inputs.forEach(visit);
  };
  visit(tree);
  return totals;
};

/** What SkyOcean asks for after pasting the export with `inventory` in the Hunting Box, next to the site's plan. */
const compare = (result: InventoryCalculationResult, inventory: Map<string, number>) => {
  const lines = simulateSkyOcean(skyOceanInventoryTreeString(result.tree!), inventory);
  return {
    skyOcean: { toGet: Object.fromEntries(leafShortfall(lines)), toFuse: Object.fromEntries(craftShortfall(lines)) },
    site: { toGet: Object.fromEntries(lower(result.totalQuantities)), toFuse: Object.fromEntries(siteCrafts(result.tree!)) },
  };
};

const expectSameAsSite = (result: InventoryCalculationResult, inventory: Map<string, number>) => {
  const { skyOcean, site } = compare(result, inventory);
  expect(skyOcean).toEqual(site);
};

const findNodes = (root: SkyOceanElement, shard: string) => {
  const found: SkyOceanElement[] = [];
  const walk = (node: SkyOceanElement) => {
    if (node.shard === shard) found.push(node);
    node.inputs?.forEach(walk);
  };
  walk(root);
  return found;
};

describe("SkyOcean export of inventory results", () => {
  it.each([
    ["C67", 40],
    ["R94", 5],
    ["U57", 12],
  ])("exports a tree without inventory exactly like the plain export — %s", async (target, quantity) => {
    const tree = (await inv.calculateOptimalPath(target, quantity, PARAMS, new Map())).tree as RecipeTree;
    expect(skyOceanInventoryTreeString(tree)).toBe(skyOceanTreeString(tree));
  });

  it("asks for nothing to fuse below an intermediate that is owned in full", async () => {
    const plain = (await inv.calculateOptimalPath("C67", 40, PARAMS, new Map())).tree as RecipeTree;
    const intermediate = plain.method === "recipe" ? plain.inputs.find((input) => input.method === "recipe") : undefined;
    expect(intermediate, "C67 has a fused input").toBeDefined();
    const inventory = new Map([[intermediate!.shard, intermediate!.quantity]]);

    const result = await inv.calculateOptimalPath("C67", 40, PARAMS, new Map(inventory));
    expect(findNodes(decodeSkyOcean(skyOceanInventoryTreeString(result.tree!)), intermediate!.shard)).toEqual([
      { shard: intermediate!.shard, method: "direct", quantity: intermediate!.quantity },
    ]);
    expectSameAsSite(result, inventory);
  });

  it("scales a partly owned intermediate's inputs so SkyOcean asks for exactly what is left to fuse", async () => {
    const plain = await inv.calculateOptimalPath("C67", 40, PARAMS, new Map());
    const inventory = new Map([...plain.totalQuantities].map(([shard, n]) => [shard, Math.floor(n / 2)]));
    // Part of the fused intermediate too, which is where SkyOcean credits the inputs for what is owned.
    const tree = plain.tree as RecipeTree;
    const intermediate = tree.method === "recipe" ? tree.inputs.find((input) => input.method === "recipe")! : tree;
    inventory.set(intermediate.shard, Math.floor(intermediate.quantity / 3));

    expectSameAsSite(await inv.calculateOptimalPath("C67", 40, PARAMS, new Map(inventory)), inventory);
  });

  it("counts a partly owned target the same way", async () => {
    const inventory = new Map([["C67", 13]]);
    expectSameAsSite(await inv.calculateOptimalPath("C67", 40, PARAMS, new Map(inventory)), inventory);
  });

  it("merges the recipes of a shard split between alternatives into one node", async () => {
    // Bramble (U1): owned Field Mouse makes Field Mouse + Glacite Walker cheaper for part of the 1000; the
    // rest stays on Rat + Glacite Walker. Field Mouse is maxed so it isn't held back as an exclusive input.
    const inventory = new Map([
      ["R6", 10000],
      ["U91", 50],
      ["U10", 2000],
    ]);
    const result = await inv.calculateOptimalPath("U1", 1000, PARAMS, new Map(inventory), [], new Map([["U10", 64]]));
    const root = decodeSkyOcean(skyOceanInventoryTreeString(result.tree!));
    expect(root).toMatchObject({ shard: "U1", method: "recipe", quantity: 1000 });
    expect(new Set(root.inputs!.map((input) => input.shard)).size, "one node per input shard").toBe(root.inputs!.length);
    expectSameAsSite(result, inventory);
  });

  it("merges a recipe that takes the same shard twice once part of it is owned", async () => {
    // Ant = C34 + C34: one input is covered by the inventory, the other partly; SkyOcean hands out the
    // Hunting Box in its own order, so two C34 nodes could swap which one is fused.
    const data = await CalculationService.getInstance().parseData(PARAMS);
    const ant = Object.keys(data.shards).find((id) => data.shards[id].name === "Ant")!;
    // Pinned with recipe overrides, so the tree doesn't depend on which way the rates currently favour.
    const overrides = [
      { shardId: ant, recipe: data.recipes[ant].find((recipe) => recipe.inputs[0] === "C34" && recipe.inputs[1] === "C34")! },
      { shardId: "C34", recipe: data.recipes.C34.find((recipe) => recipe.inputs[0] === "U28" && recipe.inputs[1] === "U28")! },
    ];
    expect(overrides.every((override) => override.recipe)).toBe(true);
    const inventory = new Map([
      ["C34", 278],
      ["U28", 123],
    ]);
    const result = await inv.calculateOptimalPath(ant, 30, PARAMS, new Map(inventory), overrides);
    // One C34 input is covered by the inventory, the other partly and the rest fused.
    expect(JSON.stringify(result.tree)).toContain('"shard":"C34","method":"recipe"');
    expect(findNodes(decodeSkyOcean(skyOceanInventoryTreeString(result.tree!)), "C34")).toHaveLength(1);
    expectSameAsSite(result, inventory);
  });

  it("matches the site's plan in SkyOcean for random inventories", async () => {
    const data = await CalculationService.getInstance().parseData(PARAMS);
    const targets = Object.keys(data.shards)
      .filter((id) => data.recipes[id]?.length)
      .sort();
    let seed = 20261209;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    const mismatches: string[] = [];
    for (let i = 0; i < 60; i++) {
      const target = targets[Math.floor(random() * targets.length)];
      const quantity = 1 + Math.floor(random() * 60);
      const plain = await inv.calculateOptimalPath(target, quantity, PARAMS, new Map());
      // Some of the tree's own shards (target and intermediates included) and some others, so owned
      // shards also make alternative recipes cheaper.
      const inventory = new Map<string, number>();
      const walk = (node: RecipeTree) => {
        if (random() < 0.35) inventory.set(node.shard, (inventory.get(node.shard) ?? 0) + Math.max(1, Math.floor(node.quantity * random() * 1.3)));
        if (node.method === "recipe") node.inputs.forEach(walk);
      };
      walk(plain.tree as RecipeTree);
      for (const id of Object.keys(data.shards)) if (random() < 0.08) inventory.set(id, (inventory.get(id) ?? 0) + 1 + Math.floor(random() * 400));

      const { skyOcean, site } = compare(await inv.calculateOptimalPath(target, quantity, PARAMS, new Map(inventory)), inventory);
      if (!isDeepEqual(skyOcean, site)) mismatches.push(`${target} x${quantity}`);
    }
    expect(mismatches).toEqual([]);
  }, 60_000);
});

const isDeepEqual = (a: unknown, b: unknown) => {
  try {
    expect(a).toEqual(b);
    return true;
  } catch {
    return false;
  }
};
