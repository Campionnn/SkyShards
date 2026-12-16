import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { calculateInventory, calculateStandard, type CalculationOutcome, type RunCallbacks } from "../../../pages/calculator/calculations";
import { CalculationService } from "../../../services/calculationService";
import { DataService } from "../../../services/dataService";
import { engineClient } from "../../../services/engineClient";
import { FakeStorage, coinValueRates, installInProcessEngineWorker, loadFusionJson, makeForm, makeParams } from "../../../test/fixtures";
import type { CalculationFormData } from "../../../schemas";
import type { Data, InventoryRecipeTree, Recipe, RecipeOverride } from "../../../types/types";
import { costText, deltaText, rateText } from "../format";
import { inventoryUsedBy, ownResults, outcomeTargetsOf } from "../outcome";
import { collapseAllOf, collapsedIn, crocodileProcs, firstRowOf, flattenTree, pricedShards, usageOf, visibleRows, type TreeRow } from "./rows";
import { isPinnedRow, rowFacts, rowLabel, stepLabel } from "./rowText";
import { buildSteps, farmCost } from "./steps";
import { chipOf, chipWords, filterWays, optionDelta, pctText, showsChip, totalText, viewWays } from "./ways";

// The Fusion Tree's pure model on real trees: the page's own runs (calculateStandard / calculateInventory) on the engine
// worker in-process (like services/characterization.test.ts), then flattenTree / visibleRows / buildSteps / the ways rules.

const fusionJson = loadFusionJson();
const name = (id: string) => fusionJson.shards[id].name;
const runCallbacks = (): RunCallbacks => ({ signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });

/** The mockup's scenario stats (Ironman, HF 153, levels; research/calculator-revamp/mockup-spec.md §4). */
const SCENARIO = makeForm({
  hunterFortune: 153,
  safariFortune: 24,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 8,
  leviathanLevel: 6,
  pythonLevel: 7,
  kingCobraLevel: 5,
  seaSerpentLevel: 9,
  tiamatLevel: 3,
  crocodileLevel: 10,
  kuudraTier: "t5",
});

const single = async (form: CalculationFormData, overrides: RecipeOverride[] = []) => {
  const outcome = await calculateStandard(form, {}, overrides, runCallbacks());
  if (!outcome?.result.tree) throw new Error("no tree");
  return outcome;
};

const rowsOf = (outcome: CalculationOutcome, form: CalculationFormData, tab: string | null = null) => {
  const targets = outcomeTargetsOf(outcome, form);
  const own = ownResults(outcome, targets);
  const shard = tab ?? targets[0].shard;
  const result = own.get(shard)!;
  const produced = Math.floor(result.totalShardsProduced);
  return { result, produced, rows: flattenTree(result.tree!, produced, outcome.data), steps: buildSteps(result.tree!, produced) };
};

/** Parent id of a row (null at the root). */
const parentOf = (row: TreeRow) => row.ancestors[row.ancestors.length - 1] ?? null;

/** Every invariant a flattened tree keeps, whatever its shape. */
const expectWellFormed = (rows: TreeRow[]) => {
  const ids = new Set(rows.map((r) => r.id));
  expect(ids.size, "unique ids").toBe(rows.length);
  expect(rows[0].id).toBe("r");
  expect(rows[0].depth).toBe(0);
  rows.forEach((row, index) => {
    const parent = parentOf(row);
    if (parent) {
      // Depth first: a row comes after its parent, which is one or two levels up (loops add their step / fodder rows).
      const at = rows.findIndex((r) => r.id === parent);
      expect(at, `${row.id} after its parent`).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(index);
      expect(rows[at].hasChildren, `${parent} has children`).toBe(true);
      expect(row.depth).toBe(rows[at].depth + 1);
    }
  });
  // A recipe row's equation is exactly its children's quantities (a split child counts all its parts).
  for (const row of rows.filter((r) => r.kind === "recipe")) {
    const children = rows.filter((r) => parentOf(r) === row.id && !r.id.slice(row.id.length + 1).includes("~"));
    const byInput = row.inputs.map((_, i) => rows.filter((r) => r.id === `${row.id}-${i}` || r.id.startsWith(`${row.id}-${i}~`)));
    expect(children.length, `${row.id} has its two inputs`).toBe(2);
    byInput.forEach((parts, i) => {
      expect(parts[0]?.shard, `${row.id} input ${i}`).toBe(row.inputs[i].shard);
      expect(parts.reduce((sum, r) => sum + r.quantity, 0)).toBeCloseTo(row.inputs[i].quantity, 6);
    });
  }
};

/** What the rows farm (or buy), per shard: Materials Needed for one target. */
const farmed = (rows: TreeRow[]) => {
  const out = new Map<string, number>();
  for (const row of rows) {
    const quantity = row.kind === "direct" ? (row.crafted ?? row.quantity) : 0;
    if (quantity > 0) out.set(row.shard, (out.get(row.shard) ?? 0) + quantity);
  }
  return out;
};

const nonZero = (map: ReadonlyMap<string, number>) => new Map([...map].filter(([, quantity]) => quantity > 0));

const expectStepsOrdered = (steps: ReturnType<typeof buildSteps>) => {
  steps.forEach((step, index) => {
    for (const input of step.inputs) {
      const made = steps.findIndex((s) => s.shard === input.shard);
      if (made >= 0) expect(made, `${input.shard} is made before ${step.shard}`).toBeLessThan(index);
    }
  });
};

beforeAll(async () => {
  FakeStorage.install();
  await installInProcessEngineWorker(() => import("../../../workers/engine.worker"));
  const bazaar = coinValueRates();
  vi.spyOn(DataService.getInstance(), "loadShardCosts").mockImplementation(async () => bazaar);
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a standard tree (Tiamat ×24, the mockup's scenario)", () => {
  const form = { ...SCENARIO, shard: name("L6"), quantity: 24 };
  let outcome: CalculationOutcome;
  let model: ReturnType<typeof rowsOf>;
  beforeAll(async () => {
    outcome = await single(form);
    model = rowsOf(outcome, form);
  });

  it("flattens to well-formed rows that add up to the result", () => {
    const { rows, result, produced } = model;
    expectWellFormed(rows);
    expect(rows[0]).toMatchObject({ shard: "L6", quantity: produced, kind: "recipe", hasChildren: true });
    expect(produced).toBeGreaterThanOrEqual(24);
    // Fusions and farmed shards are exactly the result's (Total Fusions, Materials Needed).
    expect(rows.reduce((sum, r) => sum + (r.kind === "recipe" ? r.crafts : 0), 0)).toBe(result.craftsNeeded);
    expect(farmed(rows)).toEqual(nonZero(result.totalQuantities));
    expect(rows.every((r) => r.kind === "recipe" || r.kind === "direct")).toBe(true);
    expect(rows.filter((r) => r.kind === "direct").every((r) => !r.hasChildren && r.crafts === 0)).toBe(true);
  });

  it("shows Pure Reptile only when it procs", () => {
    const procs = model.rows.filter((r) => r.reptileProcs !== undefined);
    expect(procs.length).toBeGreaterThan(0);
    expect(procs.every((r) => r.reptileProcs! > 0 && r.kind === "recipe")).toBe(true);
  });

  it("collapses and expands", () => {
    const { rows } = model;
    const branch = rows.find((r) => r.depth === 1 && r.hasChildren)!;
    const collapsed = collapsedIn(rows, new Map([[branch.id, branch.shard]]));
    const visible = visibleRows(rows, collapsed);
    expect(visible.some((r) => r.id === branch.id)).toBe(true);
    expect(visible.some((r) => r.ancestors.includes(branch.id))).toBe(false);
    expect(visible.length).toBe(rows.length - rows.filter((r) => r.ancestors.includes(branch.id)).length);
    // A collapse remembered for another shard in that place no longer applies.
    expect(collapsedIn(rows, new Map([[branch.id, "not-this-shard"]])).size).toBe(0);
    // Collapse All keeps the target open: its inputs show, nothing deeper.
    const all = visibleRows(rows, collapsedIn(rows, collapseAllOf(rows)));
    expect(all.every((r) => r.depth <= 1)).toBe(true);
    expect(all.filter((r) => r.depth === 1).length).toBe(2);
  });

  it("prices each made shard once, by what makes it now", () => {
    const priced = pricedShards(model.rows);
    expect(new Set(priced.map((p) => p.shard)).size).toBe(priced.length);
    expect(priced[0]).toEqual({ shard: "L6", recipe: model.rows[0].recipe });
    for (const { shard, recipe } of priced) {
      const row = firstRowOf(model.rows, shard)!;
      expect(recipe).toBe(row.kind === "direct" ? null : row.recipe);
    }
  });

  it("orders the steps leaves → target, one per fusion", () => {
    const { steps, rows, result, produced } = model;
    expectStepsOrdered(steps);
    expect(steps.at(-1)).toMatchObject({ shard: "L6", quantity: produced, kind: "fuse" });
    expect(steps.reduce((sum, s) => sum + s.crafts, 0)).toBe(result.craftsNeeded);
    // Every fusion row is in exactly one step (same shard + recipe merged).
    const made = new Set(rows.filter((r) => r.kind === "recipe").map((r) => `${r.shard}:${r.recipe!.inputs.join("+")}`));
    expect(new Set(steps.map((s) => s.key))).toEqual(made);
  });

  it("prices Step 1 as the materials", () => {
    const { result } = model;
    const cost = farmCost(result.totalQuantities, outcome.data, true)!;
    const expected = [...result.totalQuantities].reduce((sum, [id, q]) => sum + q / outcome.data.shards[id].rate, 0);
    expect(cost).toBeCloseTo(expected, 9);
    expect(farmCost(new Map(), outcome.data, true)).toBeNull();
  });

  it("reads the engine's other ways: the current one, the rest cheapest first, plan deltas", async () => {
    const { rows } = model;
    const target = rows[0];
    const answer = await engineClient.request({
      kind: "recipeOptions",
      params: outcome.params,
      overrides: [],
      shardId: target.shard,
      currentRecipe: target.recipe,
      targets: [{ shard: "L6", quantity: 24 }],
    });
    const w = viewWays(answer.options)!;
    expect(w.current?.recipe).toEqual(target.recipe);
    expect(w.others.length).toBe(w.options.length - 1);
    expect(w.recipes).toBe(w.options.filter((o) => o.recipe).length);
    // The engine re-plans the cheapest few in full: the best of them is the chip's number.
    expect(Number.isFinite(w.planDelta)).toBe(true);
    const chip = chipOf(answer.options, false, true)!;
    expect(chip.count).toBe(w.others.length);
    expect(chip.delta?.text).toMatch(/^[+−±].* total$/);
    expect(chipWords(chip)).toBe(`${chip.count.toLocaleString("en-US")} other ways, ${chip.delta!.text}`);
  });
});

describe("a recipe loop through overrides (C1 ×100, engine.test's cycle)", () => {
  const form = makeForm({ shard: name("C1"), quantity: 100, crocodileLevel: 10 });
  let model: ReturnType<typeof rowsOf>;
  beforeAll(async () => {
    const data = await CalculationService.getInstance().parseData(makeParams({ crocodileLevel: 10 }));
    const recipe = (shard: string, a: string, b: string): Recipe => data.recipes[shard].find((r) => r.inputs[0] === a && r.inputs[1] === b)!;
    const overrides = [
      { shardId: "C1", recipe: recipe("C1", "C4", "U8") },
      { shardId: "C4", recipe: recipe("C4", "C1", "C2") },
    ];
    model = rowsOf(await single(form, overrides), form);
  });

  it("flattens the loop: head, steps last first, the entry under step 1, then Cycle Fodder", () => {
    const { rows } = model;
    const head = rows.find((r) => r.kind === "cycle")!;
    expect(head).toBeDefined();
    const steps = rows.filter((r) => r.kind === "cycleStep" && r.ancestors.at(-1) === head.id);
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps.map((s) => s.step)).toEqual([...steps.map((s) => s.step!)].sort((a, b) => b - a));
    expect(steps.map((s) => s.id)).toEqual(steps.map((s) => `${head.id}-s${s.step}`));
    // Only step 1 folds (it holds the entry input); the others show one fusion's amounts.
    for (const step of steps) {
      expect(step.hasChildren).toBe(step.step === 1);
      expect(step.crafts).toBe(head.crafts);
      expect(step.inputs.map((i) => i.quantity)).toEqual(step.recipe!.inputs.map((id) => fusionJson.shards[id].fuse_amount));
    }
    expect(rows.some((r) => r.ancestors.includes(`${head.id}-s1`) && r.id.startsWith(`${head.id}-in`))).toBe(true);
    const fodder = rows.find((r) => r.kind === "fodder");
    if (fodder) {
      expect(fodder.id).toBe(`${head.id}-f`);
      expect(rows.some((r) => parentOf(r) === fodder.id)).toBe(true);
    }
    expect(head.recipe?.inputs).toContain(head.shard === "C1" ? "C4" : "C1");
  });

  it("keeps steps and pricing sane with a loop", () => {
    const { rows, steps } = model;
    expectWellFormed(rows);
    expect(steps.some((s) => s.kind === "cycle")).toBe(true);
    expectStepsOrdered(steps);
    // Loop steps and the fodder heading aren't priced; the loop's head is, by the recipe that makes it inside the loop.
    const priced = pricedShards(rows);
    const head = rows.find((r) => r.kind === "cycle")!;
    expect(priced.find((p) => p.shard === head.shard)?.recipe).toBe(head.recipe);
  });
});

describe("an inventory tree (Use Inventory, the mockup's inventory)", () => {
  const INVENTORY = new Map(Object.entries({ R6: 100, R42: 30, E6: 6, C11: 200, E33: 12 }));
  const form = { ...SCENARIO, shard: name("L6"), quantity: 24 };
  let outcome: CalculationOutcome;
  let model: ReturnType<typeof rowsOf>;
  beforeAll(async () => {
    outcome = (await calculateInventory(form, {}, [], { inventory: INVENTORY, disabledShards: new Set(), ownedAttributes: new Map() }, runCallbacks()))!;
    model = rowsOf(outcome, form);
  });

  it("shows what comes from the inventory, split rows included", () => {
    const { rows, result } = model;
    expectWellFormed(rows);
    const used = inventoryUsedBy(result.tree!);
    expect(used.size).toBeGreaterThan(0);
    // Every owned shard used shows on the rows (an inventory row, or a split row's "N from inventory").
    const shown = new Map<string, number>();
    for (const r of rows) if (r.fromInventory) shown.set(r.shard, (shown.get(r.shard) ?? 0) + r.fromInventory);
    expect(shown).toEqual(used);
    const split = rows.filter((r) => r.kind !== "inventory" && r.fromInventory);
    expect(split.length).toBeGreaterThan(0);
    for (const r of split) expect(r.fromInventory! + r.crafted!).toBe(r.quantity);
    expect(rows.filter((r) => r.kind === "inventory").every((r) => r.fromInventory === r.quantity && !r.hasChildren)).toBe(true);
    // The farmed parts are the result's materials.
    expect(farmed(rows)).toEqual(nonZero(result.totalQuantities));
    expect(pricedShards(rows).every(({ shard }) => rows.some((r) => r.shard === shard && r.kind !== "inventory"))).toBe(true);
  });

  it("sums a shard's use for the inspector header", () => {
    const { rows } = model;
    const split = rows.find((r) => r.kind !== "inventory" && r.fromInventory)!;
    const use = usageOf(rows, split.shard);
    expect(use.fromInventory).toBeGreaterThanOrEqual(split.fromInventory!);
    expect(use.quantity).toBeGreaterThanOrEqual(split.quantity);
  });

  it("orders steps without fusing what the inventory covers", () => {
    const { steps, rows } = model;
    expectStepsOrdered(steps);
    expect(steps.reduce((sum, s) => sum + s.crafts, 0)).toBe(rows.reduce((sum, r) => sum + (r.kind === "recipe" ? r.crafts : 0), 0));
  });
});

describe("several targets", () => {
  const form = {
    ...SCENARIO,
    materialsOnly: true,
    selectedShardKeys: ["L6", "E13", "L23"],
    shardQuantities: [
      { shard: { id: "L6" }, quantity: 24 },
      { shard: { id: "E13" }, quantity: 8 },
      { shard: { id: "L23" }, quantity: 5 },
    ],
  };

  it("flattens each target's own tree", async () => {
    const outcome = await calculateStandard(form, {}, [], runCallbacks());
    for (const id of ["L6", "E13", "L23"]) {
      const { rows, result, produced } = rowsOf(outcome!, form, id);
      expectWellFormed(rows);
      expect(rows[0]).toMatchObject({ shard: id, quantity: produced });
      expect(farmed(rows)).toEqual(nonZero(result.totalQuantities));
    }
  });
});

describe("rows in words", () => {
  const nameOf = (id: string) => fusionJson.shards[id]?.name ?? id;
  const recipe: Recipe = { inputs: ["E6", "E33"], outputQuantity: 2, isReptile: true };
  const base: Pick<TreeRow, "depth" | "ancestors" | "hasChildren" | "inputs" | "crafts" | "recipe"> = {
    depth: 1,
    ancestors: ["r"],
    hasChildren: true,
    inputs: [],
    crafts: 0,
    recipe: null,
  };
  const caiman: TreeRow = {
    ...base,
    id: "r-0",
    shard: "E30",
    quantity: 20,
    kind: "recipe",
    recipe,
    inputs: [
      { shard: "E6", quantity: 20 },
      { shard: "E33", quantity: 50 },
    ],
    crafts: 10,
    reptileProcs: 2,
  };
  const ghost: TreeRow = { ...base, id: "r-1", shard: "E33", quantity: 60, kind: "direct", hasChildren: false, fromInventory: 12, crafted: 48 };

  it("names a row and a step", () => {
    expect(rowLabel(caiman, nameOf)).toBe("20x Caiman = 20x Alligator + 50x Ghost");
    expect(rowLabel(ghost, nameOf)).toBe("60x Ghost");
    expect(rowLabel({ ...caiman, kind: "cycleStep", step: 2 }, nameOf)).toBe("Step 2: 20x Caiman = 20x Alligator + 50x Ghost");
    expect(rowLabel({ ...caiman, kind: "fodder" }, nameOf)).toBe("Cycle Fodder");
    const step = { key: "E30:E6+E33", kind: "fuse" as const, shard: "E30", quantity: 20, crafts: 10, inputs: caiman.inputs, recipe, height: 1, order: 0 };
    expect(stepLabel(step, 3, nameOf)).toBe("Step 3: fuse 20x Caiman = 20x Alligator + 50x Ghost");
  });

  it("describes a row's facts in the order they show", () => {
    expect(rowFacts(caiman, { ironManView: true, rate: 0, pinned: true, chip: "68 other ways, +7 sec total" })).toBe(
      "10 fusions, Pure Reptile ×2, pinned, 68 other ways, +7 sec total",
    );
    expect(rowFacts(ghost, { ironManView: true, rate: 3248, pinned: false, chip: null })).toBe("Direct, 3,248/hr, 12 from inventory, 48 farmed");
    expect(rowFacts(ghost, { ironManView: false, rate: 1000, pinned: false, chip: null })).toBe(
      "Bazaar, 48K coins, 1,000 coins each, 12 from inventory, 48 bought",
    );
  });

  it("marks the rows a pin made", () => {
    expect(isPinnedRow(caiman, [{ shardId: "E30", recipe: { ...recipe, inputs: ["E33", "E6"] } }])).toBe(true);
    expect(isPinnedRow(caiman, [{ shardId: "E30", recipe: null }])).toBe(false);
    expect(isPinnedRow(ghost, [{ shardId: "E33", recipe: null }])).toBe(true);
  });
});

describe("Pure Reptile procs", () => {
  const data = { shards: fusionJson.shards, recipes: {} } as unknown as Data;
  const caiman = (alligator: InventoryRecipeTree): Parameters<typeof crocodileProcs>[0] => ({
    shard: "E30",
    method: "recipe",
    quantity: 24,
    recipe: { inputs: ["E6", "E33"], outputQuantity: 2, isReptile: true },
    inputs: [alligator, { shard: "E33", method: "direct", quantity: 60 }],
    craftsNeeded: 12,
  });

  it("counts a split reptile input in full (part owned, part made)", () => {
    const whole = crocodileProcs(caiman({ shard: "E6", method: "direct", quantity: 24 }), data);
    const split = crocodileProcs(
      caiman([
        { shard: "E6", method: "inventory", quantity: 6 },
        { shard: "E6", method: "direct", quantity: 18 },
      ]),
      data,
    );
    expect(whole).toBe(0);
    expect(split).toBe(whole);
    expect(crocodileProcs(caiman({ shard: "E6", method: "direct", quantity: 12 }), data)).toBe(6);
  });
});

describe("the ways rules", () => {
  const option = (recipe: Recipe | null, cost: number, extra: Partial<RecipeOptionCost> = {}): RecipeOptionCost => ({
    recipe,
    unitCost: cost,
    unitCostWithInventory: cost,
    delta: 0,
    isCurrent: false,
    ...extra,
  });
  const r = (a: string, b: string): Recipe => ({ inputs: [a, b], outputQuantity: 2, isReptile: false });
  /** Hours: 1 sec = 1 / 3600. */
  const sec = (n: number) => n / 3600;

  it("counts the other ways and picks the best whole-plan delta", () => {
    const options = [
      option(null, sec(10), { isCurrent: true, planDelta: 0 }),
      option(r("A", "B"), sec(12), { delta: sec(2), planDelta: sec(30) }),
      option(r("C", "D"), sec(15), { delta: sec(5), planDelta: sec(7) }),
      option(r("E", "F"), Infinity),
    ];
    const w = viewWays(options)!;
    expect(w.others.length).toBe(2);
    expect(w.impossible).toBe(1);
    expect(w.recipes).toBe(2);
    expect(w.best?.recipe).toEqual(r("C", "D"));
    expect(w.planDelta).toBeCloseTo(sec(7));
    expect(chipOf(options, false, true)).toEqual({ count: 2, delta: { text: "+7 sec total", cheaper: false } });
    expect(optionDelta(options[1], w, true)).toEqual({ text: "+30 sec", cheaper: false, plan: true });
    expect(optionDelta(options[0], w, true)).toBeNull();
  });

  it("shows a gain when another way makes the plan cheaper", () => {
    const options = [option(r("A", "B"), sec(80), { isCurrent: true }), option(r("C", "D"), sec(60), { delta: -sec(20), planDelta: -sec(120) })];
    expect(chipOf(options, false, true)?.delta).toEqual({ text: "−2 min total", cheaper: true });
    expect(totalText(sec(2400), true)).toBe("+40 min total");
    expect(totalText(-1200, false)).toBe("−1,200 coins total");
  });

  it("never prints a number that isn't finite: '—' (S8)", () => {
    for (const value of [Infinity, -Infinity, NaN]) {
      expect(costText(value, true)).toBe("—");
      expect(costText(value, false)).toBe("—");
      expect(deltaText(value, true)).toBe("—");
      expect(deltaText(value, false)).toBe("—");
      expect(rateText(value, false)).toBe("—");
    }
    expect(rateText(0, true)).toBe("0/hr");
  });

  it("falls back to the per-shard share without plan deltas", () => {
    const options = [option(r("A", "B"), 100, { isCurrent: true }), option(r("C", "D"), 104, { delta: 4 })];
    const w = viewWays(options)!;
    expect(w.planDelta).toBeNull();
    expect(chipOf(options, false, false)?.delta).toEqual({ text: "+4% each", cheaper: false });
    expect(optionDelta(options[1], w, false)).toEqual({ text: "+4%", cheaper: false, plan: false });
    expect(pctText(0.3)).toBe("+<1%");
    expect(pctText(-2.4)).toBe("−2%");
    expect(pctText(1700)).toBe("×18");
  });

  it("hides the chip on a Direct / Bazaar row whose other ways cost twice as much", () => {
    const direct = option(null, 10, { isCurrent: true });
    const dear = [direct, option(r("A", "B"), 20, { delta: 10 })];
    const close = [direct, option(r("A", "B"), 19, { delta: 9 })];
    expect(showsChip(viewWays(dear)!, true)).toBe(false);
    expect(chipOf(dear, true, false)).toBeNull();
    expect(showsChip(viewWays(close)!, true)).toBe(true);
    // A fused row keeps its chip whatever the ratio; no other way, no chip; not priced yet: undefined (a placeholder).
    expect(showsChip(viewWays(dear)!, false)).toBe(true);
    expect(chipOf([direct], false, false)).toBeNull();
    expect(chipOf(undefined, false, false)).toBeUndefined();
  });

  it("filters All N recipes by an input's name", () => {
    const options = [option(null, 1), option(r("R6", "E6"), 2), option(r("C11", "E33"), 3)];
    const names: Record<string, string> = { R6: "Glacite Walker", E6: "Alligator", C11: "Verdant", E33: "Ghost" };
    expect(filterWays(options, "gho", (id) => names[id])).toEqual([options[2]]);
    expect(filterWays(options, "bazaar", (id) => names[id])).toEqual([options[0]]);
    expect(filterWays(options, "  ", (id) => names[id])).toEqual(options);
  });
});
