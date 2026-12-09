import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { InvCalculationService } from "../../services/invCalculationService";
import { makeParams } from "../../test/fixtures";
import type { InventoryRecipeTree, RecipeTree } from "../../types/types";
import { skyOceanInventoryTreeString, skyOceanTreeString } from "./treeExport";

/**
 * The SkyOcean export of inventory results. SkyOcean counts the player's Hunting Box against each
 * node's quantity itself, so owned shards become plain direct nodes and a shard split between the
 * inventory and crafting becomes one node for the whole amount. Trees come from the real calculator.
 */

type SkyOceanNode = { shard: string; method: "direct" | "recipe" | "cycle"; quantity: number; craftsExpected?: number; inputs?: SkyOceanNode[] };

const decode = (exported: string): SkyOceanNode => {
  expect(exported.startsWith("<SkyOceanRecipe>(V2):")).toBe(true);
  return JSON.parse(gunzipSync(Buffer.from(exported.slice(exported.indexOf("):") + 2), "base64")).toString("utf8")) as SkyOceanNode;
};

const walk = (node: SkyOceanNode, visit: (node: SkyOceanNode) => void) => {
  visit(node);
  node.inputs?.forEach((input) => walk(input, visit));
};

const findNodes = (root: SkyOceanNode, shard: string) => {
  const found: SkyOceanNode[] = [];
  walk(root, (node) => node.shard === shard && found.push(node));
  return found;
};

const flatten = (tree: InventoryRecipeTree): Exclude<InventoryRecipeTree, InventoryRecipeTree[]>[] => (Array.isArray(tree) ? tree.flatMap(flatten) : [tree]);

const PARAMS = makeParams({ hunterFortune: 300 });
const inv = InvCalculationService.getInstance();

const plainTree = async (target: string, quantity: number) => (await inv.calculateOptimalPath(target, quantity, PARAMS, new Map())).tree as RecipeTree;

describe("SkyOcean export of inventory results", () => {
  it.each([
    ["C67", 40],
    ["R94", 5],
    ["U57", 12],
  ])("exports a tree without inventory exactly like the plain export — %s", async (target, quantity) => {
    const tree = await plainTree(target, quantity);
    expect(skyOceanInventoryTreeString(tree)).toBe(skyOceanTreeString(tree));
  });

  it("turns an owned intermediate into a direct node for its whole amount", async () => {
    const plain = await plainTree("C67", 40);
    // C67 fuses a fused intermediate: own all of it.
    const intermediate = plain.method === "recipe" ? plain.inputs.find((input) => input.method === "recipe") : undefined;
    expect(intermediate, "C67 has a fused input").toBeDefined();
    const owned = new Map([[intermediate!.shard, intermediate!.quantity]]);

    const result = await inv.calculateOptimalPath("C67", 40, PARAMS, owned);
    const nodes = findNodes(decode(skyOceanInventoryTreeString(result.tree!)), intermediate!.shard);

    expect(nodes).toEqual([{ shard: intermediate!.shard, method: "direct", quantity: intermediate!.quantity }]);
  });

  it("keeps one node per shard with the whole amount when part of it is owned", async () => {
    const plain = await plainTree("C67", 40);
    const plainRoot = decode(skyOceanTreeString(plain));
    const result = await inv.calculateOptimalPath(
      "C67",
      40,
      PARAMS,
      new Map([...(await inv.calculateOptimalPath("C67", 40, PARAMS, new Map())).totalQuantities].map(([id, q]) => [id, Math.floor(q / 2)])),
    );
    const root = decode(skyOceanInventoryTreeString(result.tree!));

    expect(root.quantity).toBe(40);
    walk(root, (node) => expect(node.method, node.shard).not.toBe("inventory"));
    // Same shards, same amounts as without inventory: SkyOcean subtracts what the player owns itself.
    const amounts = (node: SkyOceanNode) => {
      const totals: Record<string, number> = {};
      walk(node, (n) => (totals[n.shard] = (totals[n.shard] ?? 0) + n.quantity));
      return totals;
    };
    expect(amounts(root)).toEqual(amounts(plainRoot));
  });

  it("merges the recipes of a shard split between alternatives into one node", async () => {
    // Bramble (U1): 2000 owned Field Mouse make an alternative (Field Mouse + Glacite Walker) cheaper for
    // part of the 1000; the rest stays on the default (Rat + Glacite Walker). Field Mouse is maxed so it
    // isn't held back as an exclusive input.
    const inventory = new Map([
      ["R6", 10000], // Glacite Walker
      ["U91", 50], // Rat
      ["U10", 2000], // Field Mouse
    ]);
    const result = await inv.calculateOptimalPath("U1", 1000, PARAMS, new Map(inventory), [], new Map([["U10", 64]]));
    const parts = flatten(result.tree!);
    const recipes = parts.filter((part) => part.method === "recipe");
    expect(new Set(recipes.map((part) => (part.method === "recipe" ? part.recipe.inputs.join("+") : ""))).size, "two recipes for Bramble").toBe(2);

    const root = decode(skyOceanInventoryTreeString(result.tree!));
    expect(root).toMatchObject({ shard: "U1", method: "recipe", quantity: 1000 });
    expect(root.craftsExpected).toBe(recipes.reduce((sum, part) => sum + (part.method === "recipe" ? part.craftsNeeded : 0), 0));

    // One input per shard, each the sum of what every recipe part needs of it.
    const needed: Record<string, number> = {};
    for (const part of recipes)
      if (part.method === "recipe") for (const input of part.inputs.flatMap(flatten)) needed[input.shard] = (needed[input.shard] ?? 0) + input.quantity;
    expect(Object.fromEntries(root.inputs!.map((input) => [input.shard, input.quantity]))).toEqual(needed);
    expect(root.inputs!.every((input) => input.method === "direct")).toBe(true);
  });
});
