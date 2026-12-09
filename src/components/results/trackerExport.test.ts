import { describe, expect, it } from "vitest";
import { CalculationService } from "../../services/calculationService";
import { InvCalculationService } from "../../services/invCalculationService";
import { makeParams } from "../../test/fixtures";
import { decodeList, noFrillsStillNeeded, skyHanniLookup, skyHanniStillNeeded } from "../../test/trackerImports";
import type { Data, InventoryCalculationResult, InventoryRecipeTree, RecipeTree } from "../../types/types";
import { noFrillsTreeString, skyHanniMaterialsString, skyHanniTreeString } from "./treeExport";

/**
 * The SkyHanni and NoFrills exports, checked the way players see them: each export goes through a port
 * of that mod's import and Shard Tracker (src/test/trackerImports.ts), with the player's inventory as the
 * Hunting Box, and what the tracker then asks for has to be the site's plan.
 */

const PARAMS = makeParams({ hunterFortune: 300, crocodileLevel: 10 });
const inv = InvCalculationService.getInstance();
const loadData = (): Promise<Data> => CalculationService.getInstance().parseData(PARAMS);

/** SkyHanni's own renames, as of 2026-12 (SkyHanni-REPO constants/Items.json shard_name_overrides). */
const SKYHANNI_RENAMES: Record<string, string> = {
  STRIDERSURFER: "STRIDER_SURFER",
  ABYSSAL_LANTERNFISH: "ABYSSAL_LANTERN",
  CINDERBAT: "CINDER_BAT",
  END_STONE_PROTECTOR: "ENDSTONE_PROTECTOR",
  LOCH_EMPEROR: "SEA_EMPEROR",
  BOGGED: "SEA_ARCHER",
  INFERNO_DEMONLORD: "BURNINGSOUL",
  FLIPFLOPPER: "FLIP_FLOPPER",
  INKLING: "NIGHT_SQUID",
  LOTUSFISH: "LOTUS_FISH",
  SEASHINE: "SEA_SHINE",
  WITHER_SPECTRE: "WITHER_SPECTER",
  FIELD_MOUSE: "PEST",
  EARTHWORM: "TERMITE",
  ZEALOT_BRUISER: "BRUISER",
  BEETLE: "CROPEETLE",
};

/**
 * Shards SkyHanni can't find by name, so it skips them on import: Packrat's Bazaar id is
 * SHARD_PACKRAT_SKULL and SkyHanni's renames don't cover it (an issue for SkyHanni, not the export).
 */
const SKYHANNI_MISSES = ["Packrat"];

const skyHanniLookupFor = (data: Data) =>
  skyHanniLookup(
    Object.values(data.shards).map((shard) => shard.internal_id),
    SKYHANNI_RENAMES,
  );

/** The site's plan: what to farm or buy (by shard id), and what to fuse (by shard id). */
const sitePlan = (result: InventoryCalculationResult) => {
  const toFuse = new Map<string, number>();
  const visit = (node: InventoryRecipeTree) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.method !== "recipe") return;
    toFuse.set(node.shard, (toFuse.get(node.shard) ?? 0) + node.quantity);
    node.inputs.forEach(visit);
  };
  visit(result.tree!);
  return { toGet: result.totalQuantities, toFuse };
};

const positive = (map: Map<string, number>) => Object.fromEntries([...map].filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)));

/** What each tracker asks for, next to the site's plan, in comparable form. */
const compare = (data: Data, result: InventoryCalculationResult, inventory: Map<string, number>) => {
  const lookup = skyHanniLookupFor(data);
  const byBazaarId = new Map([...inventory].map(([id, n]) => [data.shards[id].internal_id, n]));
  const byName = new Map([...inventory].map(([id, n]) => [data.shards[id].name.toLowerCase(), n]));
  const { toGet, toFuse } = sitePlan(result);
  const tree = result.tree!;

  const noFrills = (exported: string, applyFromBox: boolean) => {
    const still = noFrillsStillNeeded(exported, byName, { applyFromBox });
    const bySource = (source: string) => new Map([...still].filter(([key]) => key.endsWith(`|${source}`)).map(([key, n]) => [key.split("|")[0], n]));
    return { toGet: positive(bySource("Direct")), toFuse: positive(bySource("Fuse")) };
  };
  const named = (map: Map<string, number>) => new Map([...map].map(([id, n]) => [data.shards[id].name.toLowerCase(), n]));

  return {
    site: {
      // Less the shards SkyHanni can't find (SKYHANNI_MISSES).
      skyHanni: positive(new Map([...toGet].filter(([id]) => lookup(data.shards[id].name)).map(([id, n]) => [data.shards[id].internal_id, n]))),
      noFrills: { toGet: positive(named(toGet)), toFuse: positive(named(toFuse)) },
    },
    skyHanni: positive(skyHanniStillNeeded(skyHanniTreeString(tree, data), byBazaarId, lookup)),
    // NoFrills' default: it counts shards from the import on.
    noFrills: noFrills(noFrillsTreeString(tree, data), false),
    // NoFrills with "Apply From Box", and the dialog switch that says so.
    noFrillsFromBox: noFrills(noFrillsTreeString(tree, data, { noFrillsReadsBox: true }), true),
  };
};

const expectSameAsSite = (data: Data, result: InventoryCalculationResult, inventory: Map<string, number>) => {
  const { site, skyHanni, noFrills, noFrillsFromBox } = compare(data, result, inventory);
  expect(skyHanni, "SkyHanni").toEqual(site.skyHanni);
  expect(noFrills, "NoFrills").toEqual(site.noFrills);
  expect(noFrillsFromBox, "NoFrills reading the Hunting Box").toEqual(site.noFrills);
};

describe("SkyHanni finds the shards", () => {
  it("by the name in the export, all but the ones it is known to miss", async () => {
    const data = await loadData();
    const lookup = skyHanniLookupFor(data);
    const shards = Object.values(data.shards);
    const names = decodeList(skyHanniMaterialsString(new Map(Object.keys(data.shards).map((id) => [id, 1])), data)).map((entry) => entry.name);
    expect(names.filter((name, i) => lookup(name) !== shards[i].internal_id)).toEqual(SKYHANNI_MISSES);
  });
});

describe("SkyHanni and NoFrills trackers after importing an inventory result", () => {
  it("ask for exactly the site's plan when half of the materials are owned", async () => {
    const data = await loadData();
    const plain = await inv.calculateOptimalPath("C67", 40, PARAMS, new Map());
    const inventory = new Map([...plain.totalQuantities].map(([id, n]) => [id, Math.floor(n / 2)]));
    expectSameAsSite(data, await inv.calculateOptimalPath("C67", 40, PARAMS, new Map(inventory)), inventory);
  });

  it("ask for exactly the site's plan for random inventories", async () => {
    const data = await loadData();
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
      // Some of the tree's own shards (target and intermediates too) and some others, which can make
      // alternative recipes cheaper; more than the tree needs of some.
      const inventory = new Map<string, number>();
      const walk = (node: RecipeTree) => {
        if (random() < 0.35) inventory.set(node.shard, (inventory.get(node.shard) ?? 0) + Math.max(1, Math.floor(node.quantity * random() * 1.3)));
        if (node.method === "recipe") node.inputs.forEach(walk);
      };
      walk(plain.tree as RecipeTree);
      for (const id of Object.keys(data.shards)) if (random() < 0.08) inventory.set(id, (inventory.get(id) ?? 0) + 1 + Math.floor(random() * 400));

      const { site, skyHanni, noFrills, noFrillsFromBox } = compare(
        data,
        await inv.calculateOptimalPath(target, quantity, PARAMS, new Map(inventory)),
        inventory,
      );
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      if (!same(skyHanni, site.skyHanni)) mismatches.push(`SkyHanni ${target} x${quantity}`);
      if (!same(noFrills, site.noFrills)) mismatches.push(`NoFrills ${target} x${quantity}`);
      if (!same(noFrillsFromBox, site.noFrills)) mismatches.push(`NoFrills (Apply From Box) ${target} x${quantity}`);
    }
    expect(mismatches).toEqual([]);
  }, 60_000);
});
