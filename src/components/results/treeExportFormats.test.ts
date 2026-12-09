import { gunzipSync } from "node:zlib";
import pako from "pako";
import { describe, expect, it } from "vitest";
import { DEFAULT_TREE_EXPORT_OPTIONS } from "../../constants";
import { CalculationService } from "../../services/calculationService";
import { InvCalculationService } from "../../services/invCalculationService";
import { computeMinCosts, findCycleNodesIfNeeded } from "../../services/minCostSolver";
import { calculatePath } from "../../services/recipeTree";
import { makeParams } from "../../test/fixtures";
import type { CalculationParams, Data, InventoryRecipeTree, RecipeOverride, RecipeTree, TreeExportOptions } from "../../types/types";
import { gzipBase64 } from "../../utilities/gzipBase64";
import * as treeExport from "./treeExport";

/**
 * Byte-level goldens for the Copy Tree exports. Players paste these strings into SkyOcean,
 * NoFrills and SkyHanni, so the prefix, the JSON keys and their order, the numbers and the
 * gzip+base64 wrapping all have to stay exactly as they are. Each golden pins the full
 * string and, below it, the decoded JSON for review.
 *
 * Trees come from the real engine on the shipped data, built the way the app builds them
 * (the worker's single-target path, the multi-shard path, InvCalculationService), so a
 * fusion-data update legitimately changes these snapshots; a code change must not.
 */

const svc = CalculationService.getInstance();
const inv = InvCalculationService.getInstance();

const PREFIX = {
  skyOcean: "<SkyOceanRecipe>(V2):",
  noFrills: "<NoFrillsRecipe>(V1):",
  skyHanni: "<SkyHanniRecipe>(V1):",
} as const;
type Format = keyof typeof PREFIX;

/** Everything maxed, so reptile recipes (crocodile multiplier) show up in the trees. */
const MAXED = makeParams({
  hunterFortune: 300,
  frogBonus: true,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 10,
  leviathanLevel: 10,
  pythonLevel: 10,
  kingCobraLevel: 10,
  seaSerpentLevel: 10,
  tiamatLevel: 10,
  crocodileLevel: 10,
});

/** Cycles only exist through recipe overrides; this pair is the net-positive loop from calculationService.test.ts. */
const CYCLE_PARAMS = makeParams({ crocodileLevel: 10 });
const cycleOverrides = (data: Data): RecipeOverride[] => [
  { shardId: "C1", recipe: data.recipes.C1.find((r) => r.inputs[0] === "C4" && r.inputs[1] === "U8")! },
  { shardId: "C4", recipe: data.recipes.C4.find((r) => r.inputs[0] === "C1" && r.inputs[1] === "C2")! },
];

/**
 * Owned shards for the C67 inventory tree: part of a raw material (C61), more than the tree
 * needs of another (R6, fully covered), part of a fused intermediate (C64), and one the tree
 * doesn't use (L6).
 */
const INVENTORY = new Map([
  ["C61", 100],
  ["R6", 300],
  ["U59", 5],
  ["C64", 10],
  ["L6", 3],
]);
/** Owned shards for the cycle tree: some of the target itself, a fused cycle input and a raw material. */
const CYCLE_INVENTORY = new Map([
  ["C11", 600],
  ["U8", 40],
  ["C1", 10],
]);

const MULTI_TARGETS = [
  { shard: "C67", quantity: 10 },
  { shard: "U57", quantity: 6 },
  { shard: "U8", quantity: 4 },
];

/** calculationWorker's single-target path: one solve, then calculatePath. */
const standardTree = async (params: CalculationParams, target: string, quantity: number, overrides: RecipeOverride[] = []): Promise<RecipeTree> => {
  const data = await svc.parseData(params);
  const { choices } = computeMinCosts(data, params, overrides);
  const { tree } = calculatePath(data, target, quantity, choices, findCycleNodesIfNeeded(choices, params, overrides), params);
  if (!tree) throw new Error(`no tree for ${target}`);
  return tree;
};

/**
 * Multi-shard mode: choices solved once for every target (calculateMultipleShardsParallel),
 * trees in target order, materials summed in that order (combineResults in calculations.ts).
 */
const multiShard = async (params: CalculationParams, targets: typeof MULTI_TARGETS) => {
  const data = await svc.parseData(params);
  const { choices } = computeMinCosts(data, params, []);
  const cycleNodes = findCycleNodesIfNeeded(choices, params, []);
  const results = targets.map(({ shard, quantity }) => calculatePath(data, shard, quantity, choices, cycleNodes, params));
  const totals = new Map<string, number>();
  for (const result of results) result.totalQuantities.forEach((quantity, shardId) => totals.set(shardId, (totals.get(shardId) || 0) + quantity));
  return { trees: results.map((result) => result.tree!), totals };
};

const buildFixtures = async () => {
  const data = await svc.parseData(MAXED);
  const cycleData = await svc.parseData(CYCLE_PARAMS);
  const overrides = cycleOverrides(cycleData);
  return {
    data,
    cycleData,
    single: await standardTree(MAXED, "C67", 10),
    direct: await standardTree(MAXED, "U57", 6),
    cycle: await standardTree(CYCLE_PARAMS, "C1", 100, overrides),
    inventory: (await inv.calculateOptimalPath("C67", 10, MAXED, INVENTORY)).tree!,
    inventoryCycle: (await inv.calculateOptimalPath("C1", 100, CYCLE_PARAMS, CYCLE_INVENTORY, overrides)).tree!,
    multi: await multiShard(MAXED, MULTI_TARGETS),
  };
};
type Fixtures = Awaited<ReturnType<typeof buildFixtures>>;

let fixturesPromise: Promise<Fixtures> | undefined;
const fixtures = () => (fixturesPromise ??= buildFixtures());

/** Options as the Copy Tree dialog passes them: everything off unless the case turns it on. */
const opts = (overrides: Partial<TreeExportOptions> = {}): TreeExportOptions => ({ countOwned: false, includeFused: false, allTrees: false, ...overrides });

/**
 * Prefix, then canonical base64 of a gzip stream whose content is exactly JSON.stringify of
 * the payload. Decoded with pako (what the app encodes with) and checked against Node's zlib,
 * since the mods unzip with their own (Java) implementation.
 */
const decode = (exported: string, format: Format): unknown => {
  const prefix = PREFIX[format];
  expect(exported.startsWith(prefix), `prefix of ${exported.slice(0, 40)}`).toBe(true);
  const payload = exported.slice(prefix.length);
  expect(payload).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);

  const bytes = Buffer.from(payload, "base64");
  expect(bytes.toString("base64")).toBe(payload);
  expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]);

  const text = pako.ungzip(bytes, { to: "string" });
  expect(gunzipSync(bytes).toString("utf8")).toBe(text);
  const json: unknown = JSON.parse(text);
  expect(JSON.stringify(json)).toBe(text);
  // The encoding is deterministic (pako writes a zero mtime), so the string itself is a stable golden.
  expect(prefix + gzipBase64(text)).toBe(exported);
  return json;
};

/** The exact string, then the decoded JSON: one entry per line for the lists, indented for SkyOcean's tree. */
const golden = (exported: string, format: Format): string => {
  const json = decode(exported, format);
  const body =
    format === "skyOcean" || !Array.isArray(json) ? JSON.stringify(json, null, 2) : `[\n${json.map((entry) => `  ${JSON.stringify(entry)}`).join(",\n")}\n]`;
  return `${exported}\n\n${body}`;
};

interface Case {
  fn: keyof typeof treeExport;
  format: Format;
  name: string;
  run: (f: Fixtures) => string;
}

const {
  noFrillsMaterialsString,
  noFrillsTreeString,
  noFrillsTreesString,
  skyHanniMaterialsString,
  skyHanniTreeString,
  skyHanniTreesString,
  skyOceanInventoryTreeString,
  skyOceanTreeString,
} = treeExport;

const CASES: Case[] = [
  // SkyOcean: one tree (the dialog hides it for multi-shard materials lists and "all trees").
  { fn: "skyOceanTreeString", format: "skyOcean", name: "single tree, C67 x10 maxed", run: (f) => skyOceanTreeString(f.single) },
  { fn: "skyOceanTreeString", format: "skyOcean", name: "direct root, U57 x6 maxed", run: (f) => skyOceanTreeString(f.direct) },
  // NOTE (possible bug, unverified against SkyOcean): a cycle's outputQuantity/pureReptile come
  // from steps[0], here the C4 step (x1), not the step that makes the target (C1, x2 reptile).
  // That has been the V2 format since 8756ae5 (2025-09-16), so it is pinned as is.
  { fn: "skyOceanTreeString", format: "skyOcean", name: "cycle tree, C1 x100 with overrides", run: (f) => skyOceanTreeString(f.cycle) },
  // Inventory results: SkyOcean counts the Hunting Box itself, so owned shards are plain direct nodes
  // and split nodes are one node for the whole amount (9c0d8bc).
  { fn: "skyOceanInventoryTreeString", format: "skyOcean", name: "inventory tree, C67 x10 maxed", run: (f) => skyOceanInventoryTreeString(f.inventory) },
  { fn: "skyOceanInventoryTreeString", format: "skyOcean", name: "inventory cycle tree", run: (f) => skyOceanInventoryTreeString(f.inventoryCycle) },

  // NoFrills, one tree. includeFused never applies (NoFrills always lists fused shards).
  { fn: "noFrillsTreeString", format: "noFrills", name: "single tree", run: (f) => noFrillsTreeString(f.single, f.data, opts()) },
  { fn: "noFrillsTreeString", format: "noFrills", name: "cycle tree", run: (f) => noFrillsTreeString(f.cycle, f.cycleData, opts()) },
  { fn: "noFrillsTreeString", format: "noFrills", name: "inventory tree, countOwned off", run: (f) => noFrillsTreeString(f.inventory, f.data, opts()) },
  {
    fn: "noFrillsTreeString",
    format: "noFrills",
    name: "inventory tree, countOwned on",
    run: (f) => noFrillsTreeString(f.inventory, f.data, opts({ countOwned: true })),
  },
  {
    fn: "noFrillsTreeString",
    format: "noFrills",
    name: "inventory cycle tree, countOwned off",
    run: (f) => noFrillsTreeString(f.inventoryCycle, f.cycleData, opts()),
  },
  {
    fn: "noFrillsTreeString",
    format: "noFrills",
    name: "inventory cycle tree, countOwned on",
    run: (f) => noFrillsTreeString(f.inventoryCycle, f.cycleData, opts({ countOwned: true })),
  },

  // SkyHanni, one tree.
  { fn: "skyHanniTreeString", format: "skyHanni", name: "single tree, includeFused off", run: (f) => skyHanniTreeString(f.single, f.data, opts()) },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "single tree, includeFused on",
    run: (f) => skyHanniTreeString(f.single, f.data, opts({ includeFused: true })),
  },
  { fn: "skyHanniTreeString", format: "skyHanni", name: "cycle tree, includeFused off", run: (f) => skyHanniTreeString(f.cycle, f.cycleData, opts()) },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "cycle tree, includeFused on",
    run: (f) => skyHanniTreeString(f.cycle, f.cycleData, opts({ includeFused: true })),
  },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "inventory tree, countOwned off, includeFused off",
    run: (f) => skyHanniTreeString(f.inventory, f.data, opts()),
  },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "inventory tree, countOwned on, includeFused off",
    run: (f) => skyHanniTreeString(f.inventory, f.data, opts({ countOwned: true })),
  },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "inventory tree, countOwned off, includeFused on",
    run: (f) => skyHanniTreeString(f.inventory, f.data, opts({ includeFused: true })),
  },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "inventory tree, countOwned on, includeFused on",
    run: (f) => skyHanniTreeString(f.inventory, f.data, opts({ countOwned: true, includeFused: true })),
  },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "inventory cycle tree, countOwned off, includeFused off",
    run: (f) => skyHanniTreeString(f.inventoryCycle, f.cycleData, opts()),
  },
  {
    fn: "skyHanniTreeString",
    format: "skyHanni",
    name: "inventory cycle tree, countOwned on, includeFused on",
    run: (f) => skyHanniTreeString(f.inventoryCycle, f.cycleData, opts({ countOwned: true, includeFused: true })),
  },

  // Multi-shard mode: every selected tree as one export ("Export all selected fusion trees")...
  {
    fn: "noFrillsTreesString",
    format: "noFrills",
    name: "all trees, C67 x10 + U57 x6 + U8 x4",
    run: (f) => noFrillsTreesString(f.multi.trees, f.data, opts({ allTrees: true })),
  },
  {
    fn: "skyHanniTreesString",
    format: "skyHanni",
    name: "all trees, includeFused off",
    run: (f) => skyHanniTreesString(f.multi.trees, f.data, opts({ allTrees: true })),
  },
  {
    fn: "skyHanniTreesString",
    format: "skyHanni",
    name: "all trees, includeFused on",
    run: (f) => skyHanniTreesString(f.multi.trees, f.data, opts({ allTrees: true, includeFused: true })),
  },

  // ...or the combined materials list.
  { fn: "noFrillsMaterialsString", format: "noFrills", name: "multi materials", run: (f) => noFrillsMaterialsString(f.multi.totals, f.data) },
  { fn: "skyHanniMaterialsString", format: "skyHanni", name: "multi materials", run: (f) => skyHanniMaterialsString(f.multi.totals, f.data) },
];

/** Walks every node of a tree, split (array) nodes included. */
const nodes = (tree: InventoryRecipeTree): InventoryRecipeTree[] => {
  if (Array.isArray(tree)) return [tree, ...tree.flatMap(nodes)];
  if (tree.method === "recipe") return [tree, ...tree.inputs.flatMap(nodes)];
  if (tree.method === "cycle") return [tree, ...nodes(tree.inputRecipe), ...tree.cycleInputs.flatMap(nodes)];
  return [tree];
};
const methods = (tree: InventoryRecipeTree) => new Set(nodes(tree).map((node) => (Array.isArray(node) ? "split" : node.method)));

describe("export goldens", () => {
  it("cover every function treeExport.ts exports", () => {
    const exported = Object.keys(treeExport).sort();
    expect(exported).toEqual([...new Set(CASES.map((c) => c.fn))].sort());
    for (const name of exported) expect(typeof treeExport[name as keyof typeof treeExport], name).toBe("function");
  });

  it("are built on trees of the intended shapes", async () => {
    const f = await fixtures();
    expect(f.single.method).toBe("recipe");
    expect(f.direct.method).toBe("direct");
    expect(f.cycle.method).toBe("cycle");
    expect([...methods(f.inventory)].sort()).toEqual(["direct", "inventory", "recipe", "split"]);
    expect(methods(f.inventoryCycle)).toEqual(new Set(["split", "inventory", "cycle", "recipe", "direct"]));
    expect(f.multi.trees.map((tree) => tree.shard)).toEqual(MULTI_TARGETS.map((target) => target.shard));
  });

  for (const c of CASES) {
    it(`${c.fn}: ${c.name}`, async () => {
      expect(golden(c.run(await fixtures()), c.format)).toMatchSnapshot();
    });
  }
});

describe("export options", () => {
  it("default to DEFAULT_TREE_EXPORT_OPTIONS when left out", async () => {
    const f = await fixtures();
    expect(DEFAULT_TREE_EXPORT_OPTIONS).toEqual({ countOwned: true, includeFused: false, allTrees: false });
    expect(noFrillsTreeString(f.inventory, f.data)).toBe(noFrillsTreeString(f.inventory, f.data, DEFAULT_TREE_EXPORT_OPTIONS));
    expect(skyHanniTreeString(f.inventory, f.data)).toBe(skyHanniTreeString(f.inventory, f.data, DEFAULT_TREE_EXPORT_OPTIONS));
    expect(noFrillsTreesString(f.multi.trees, f.data)).toBe(noFrillsTreesString(f.multi.trees, f.data, DEFAULT_TREE_EXPORT_OPTIONS));
    expect(skyHanniTreesString(f.multi.trees, f.data)).toBe(skyHanniTreesString(f.multi.trees, f.data, DEFAULT_TREE_EXPORT_OPTIONS));
  });

  it("only change the output where they apply", async () => {
    const f = await fixtures();
    for (const tree of [f.single, f.inventory]) {
      // NoFrills always lists fused shards; allTrees only picks which function the dialog calls.
      expect(noFrillsTreeString(tree, f.data, opts({ includeFused: true, allTrees: true }))).toBe(noFrillsTreeString(tree, f.data, opts()));
      expect(skyHanniTreeString(tree, f.data, opts({ allTrees: true }))).toBe(skyHanniTreeString(tree, f.data, opts()));
    }
    // countOwned is a no-op on a tree without inventory leaves.
    expect(noFrillsTreeString(f.single, f.data, opts({ countOwned: true }))).toBe(noFrillsTreeString(f.single, f.data, opts()));
    expect(skyHanniTreeString(f.single, f.data, opts({ countOwned: true }))).toBe(skyHanniTreeString(f.single, f.data, opts()));
  });

  it("export a tree without inventory parts the same for SkyOcean either way", async () => {
    const f = await fixtures();
    for (const tree of [f.single, f.direct, f.cycle]) expect(skyOceanInventoryTreeString(tree)).toBe(skyOceanTreeString(tree));
  });

  it("export a one-tree list exactly like that tree", async () => {
    const f = await fixtures();
    for (const includeFused of [false, true]) {
      expect(noFrillsTreesString([f.single], f.data, opts({ includeFused }))).toBe(noFrillsTreeString(f.single, f.data, opts({ includeFused })));
      expect(skyHanniTreesString([f.single], f.data, opts({ includeFused }))).toBe(skyHanniTreeString(f.single, f.data, opts({ includeFused })));
    }
  });
});
