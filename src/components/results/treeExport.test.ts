import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CalculationService } from "../../services/calculationService";
import { InvCalculationService } from "../../services/invCalculationService";
import { makeParams } from "../../test/fixtures";
import type { Data, InventoryRecipeTree, RecipeTree } from "../../types/types";
import { noFrillsTreeString, noFrillsTreesString, skyHanniMaterialsString, skyHanniTreeString, skyHanniTreesString } from "./treeExport";

/**
 * The Copy Tree exports, decoded back to JSON. Trees come from the real calculator
 * (see src/test/setup.ts), so the tests follow the shipped recipes rather than a
 * hand-built tree. How each mod then reads them is in trackerExport.test.ts.
 */

type Entry = { name: string; needed: number; source?: string };

const decode = (exported: string): Entry[] => {
  const payload = exported.slice(exported.indexOf("):") + 2);
  return JSON.parse(gunzipSync(Buffer.from(payload, "base64")).toString("utf8")) as Entry[];
};

/** name (plus NoFrills source) -> amount, so a test doesn't depend on entry order. */
const amounts = (exported: string): Record<string, number> =>
  Object.fromEntries(decode(exported).map((entry) => [entry.source ? `${entry.name}|${entry.source}` : entry.name, entry.needed]));

const PARAMS = makeParams({ hunterFortune: 300 });
const inv = InvCalculationService.getInstance();

const loadData = (): Promise<Data> => CalculationService.getInstance().parseData(PARAMS);

/** A tree with no inventory, and the same demand with half of every raw material owned. */
const withHalfOwned = async (target: string, quantity: number) => {
  const plain = await inv.calculateOptimalPath(target, quantity, PARAMS, new Map());
  const owned = new Map([...plain.totalQuantities].map(([shardId, needed]) => [shardId, Math.floor(needed / 2)]));
  const withInventory = await inv.calculateOptimalPath(target, quantity, PARAMS, owned);
  return { plain: plain.tree as InventoryRecipeTree, withInventory: withInventory.tree as InventoryRecipeTree, owned };
};

const sum = (values: Record<string, number>) => Object.values(values).reduce((total, value) => total + value, 0);

describe("inventory tree export", () => {
  it("gives SkyHanni the whole amounts, owned shards included", async () => {
    const data = await loadData();
    const { plain, withInventory, owned } = await withHalfOwned("C67", 40);
    expect(owned.size).toBeGreaterThan(0);
    expect(amounts(skyHanniTreeString(withInventory, data))).toEqual(amounts(skyHanniTreeString(plain, data)));
  });

  it("leaves owned shards out for NoFrills unless it reads the Hunting Box", async () => {
    const data = await loadData();
    const { plain, withInventory } = await withHalfOwned("C67", 40);
    expect(sum(amounts(noFrillsTreeString(withInventory, data)))).toBeLessThan(sum(amounts(noFrillsTreeString(plain, data))));
    expect(amounts(noFrillsTreeString(withInventory, data, { noFrillsReadsBox: true }))).toEqual(amounts(noFrillsTreeString(plain, data)));
  });

  it("exports whole shard amounts only", async () => {
    const data = await loadData();
    const { withInventory } = await withHalfOwned("R94", 5);
    for (const exported of [
      skyHanniTreeString(withInventory, data),
      noFrillsTreeString(withInventory, data),
      noFrillsTreeString(withInventory, data, { noFrillsReadsBox: true }),
    ]) {
      for (const entry of decode(exported)) expect(Number.isInteger(entry.needed), `${entry.name} ${entry.needed}`).toBe(true);
    }
  });

  it("lists only the direct shards for SkyHanni", async () => {
    const data = await loadData();
    const { plain } = await withHalfOwned("C67", 40);
    const direct = Object.fromEntries(
      Object.entries(amounts(noFrillsTreeString(plain, data)))
        .filter(([key]) => key.endsWith("|Direct"))
        .map(([key, needed]) => [key.slice(0, key.lastIndexOf("|")), needed]),
    );
    expect(Object.keys(direct).length).toBeGreaterThan(0);
    expect(amounts(skyHanniTreeString(plain, data))).toEqual(direct);
  });
});

describe("multi-tree export", () => {
  it("gives SkyHanni the same list for the trees as for the materials", async () => {
    const data = await loadData();
    const first = await inv.calculateOptimalPath("C67", 10, PARAMS, new Map());
    const second = await inv.calculateOptimalPath("U57", 6, PARAMS, new Map());
    const trees = [first.tree, second.tree] as RecipeTree[];

    const totals = new Map<string, number>();
    for (const quantities of [first.totalQuantities, second.totalQuantities]) {
      for (const [shardId, needed] of quantities) totals.set(shardId, (totals.get(shardId) || 0) + needed);
    }

    expect(amounts(skyHanniTreesString(trees, data))).toEqual(amounts(skyHanniMaterialsString(totals, data)));
  });

  it("keeps each shard's source in the NoFrills export", async () => {
    const data = await loadData();
    const tree = (await inv.calculateOptimalPath("C67", 10, PARAMS, new Map())).tree as RecipeTree;
    // The same tree twice: every amount doubles, nothing gets merged across sources.
    const single = amounts(noFrillsTreeString(tree, data));
    const doubled = amounts(noFrillsTreesString([tree, tree], data));
    expect(doubled).toEqual(Object.fromEntries(Object.entries(single).map(([key, needed]) => [key, needed * 2])));
  });
});

describe("SkyHanni shard names", () => {
  it("spell a shard whose Bazaar id doesn't follow its name from the id", async () => {
    const data = await loadData();
    const id = (name: string) => Object.keys(data.shards).find((shardId) => data.shards[shardId].name === name)!;
    expect(data.shards[id("Packrat")].internal_id).toBe("SHARD_PACKRAT_SKULL");
    const exported = skyHanniMaterialsString(
      new Map([
        [id("Packrat"), 3],
        [id("Glacite Walker"), 5],
      ]),
      data,
    );
    expect(amounts(exported)).toEqual({ "Packrat Skull": 3, "Glacite Walker": 5 });
  });
});
