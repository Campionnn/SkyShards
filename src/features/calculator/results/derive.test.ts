import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calculateInventory, calculateStandard, type CalculationOutcome, type RunCallbacks } from "../../../pages/calculator/calculations";
import { DataService } from "../../../services/dataService";
import { FakeStorage, coinValueRates, installInProcessEngineWorker, loadFusionJson, makeForm } from "../../../test/fixtures";
import type { CalculationFormData } from "../../../schemas";
import { inventoryUsedByOutcome, outcomeTargetsOf } from "../outcome";
import type { Target } from "../targets";
import { shardSource } from "../../../services/rateModel";
import { costText } from "../format";
import {
  coinParts,
  coinsSavedOf,
  craftingParts,
  cutGroups,
  forestEssenceOf,
  heroText,
  inventoryUsedRows,
  kpiOf,
  materialGroups,
  materialPhrases,
  materialTargets,
  materialsOf,
  materialsTotal,
  methodText,
  neededShards,
  producedText,
  shownRowCount,
  showAllText,
  sortMaterials,
  statusText,
  shownUsedGroups,
  suggestionOf,
  usedGroups,
  usedSummary,
  type MaterialRow,
  type SuggestionInputs,
} from "./derive";

// The results column's numbers on real outcomes: the page's own calculateStandard / calculateInventory through
// engineClient and the engine worker in-process (as services/characterization.test.ts, which pins today's numbers).

const fusionJson = loadFusionJson();
const name = (id: string) => fusionJson.shards[id].name;
const run = (): RunCallbacks => ({ signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });

const IRONMAN = makeForm();
const NORMAL = makeForm({ ironManView: false, craftPenalty: 1000 });
const single = (form: CalculationFormData, id: string, quantity: number): CalculationFormData => ({ ...form, shard: name(id), quantity });
const multi = (form: CalculationFormData, targets: Target[]): CalculationFormData => ({
  ...form,
  materialsOnly: true,
  selectedShardKeys: targets.map((t) => t.shard),
  shardQuantities: targets.map((t) => ({ shard: { id: t.shard }, quantity: t.quantity })),
});

const THREE: Target[] = [
  { shard: "L6", quantity: 24 },
  { shard: "E13", quantity: 8 },
  { shard: "L23", quantity: 5 },
];
const INVENTORY = new Map([
  ["R6", 100],
  ["R42", 30],
  ["E6", 6],
  ["C11", 200],
  ["E33", 12],
  ["U8", 7],
]);
const INVENTORY_INPUTS = { inventory: INVENTORY, disabledShards: new Set(["E33"]), ownedAttributes: new Map([["L6", 7]]) };

const standard = async (form: CalculationFormData, inventory?: typeof INVENTORY_INPUTS) => (await calculateStandard(form, {}, [], run(), inventory))!;
const targetsOf = (outcome: CalculationOutcome, form: CalculationFormData) => outcomeTargetsOf(outcome, form);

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

describe("KPI strip", () => {
  it("one target (Ironman): the result's own figures, no coins saved", async () => {
    const form = single(IRONMAN, "L6", 24);
    const outcome = await standard(form);
    const { result } = outcome;
    const kpi = kpiOf(outcome, targetsOf(outcome, form), true)!;
    expect(kpi).toEqual({
      targets: 1,
      perShard: result.timePerShard,
      total: result.totalTime,
      produced: result.totalShardsProduced,
      fusions: result.craftsNeeded,
      craftTime: result.craftTime,
    });
    expect(heroText(kpi, true)).toMatch(/ per shard$/);
  });

  it("one target (Normal): coins saved = produced × the target's price − the cost; — without a price", async () => {
    // C4 is farmed, so the Bazaar fixture prices it.
    const priced = single(NORMAL, "C4", 40);
    const outcome = await standard(priced);
    const { result, data } = outcome;
    expect(kpiOf(outcome, targetsOf(outcome, priced), false)!.coinsSaved).toBe(result.totalShardsProduced * data.shards.C4.rate - result.totalTime);
    // L6 is crafted: the fixture has no price for it (today printed Infinity).
    const unpriced = single(NORMAL, "L6", 24);
    const other = await standard(unpriced);
    expect(Number.isFinite(other.data.shards.L6.rate)).toBe(false);
    expect(kpiOf(other, targetsOf(other, unpriced), false)!.coinsSaved).toBeNull();
  });

  it("2+ targets (Normal): Σ each target's produced × its own price − the total (CalculationResults' sum)", async () => {
    const prices: Record<string, number> = { ...coinValueRates(), R13: 400_000, R8: 30_000, L6: 1_500_000 };
    vi.mocked(DataService.getInstance().loadShardCosts).mockImplementationOnce(async () => prices);
    const targets = [
      { shard: "R13", quantity: 10 },
      { shard: "R8", quantity: 20 },
      { shard: "L6", quantity: 5 },
    ];
    const form = multi(NORMAL, targets);
    const outcome = (await standard(form)) as Extract<CalculationOutcome, { mode: "standard" }>;
    let value = 0;
    for (const [id, r] of outcome.perShardResults) value += r.totalShardsProduced * prices[id];
    const kpi = kpiOf(outcome, targetsOf(outcome, form), false)!;
    expect(kpi.targets).toBe(3);
    expect(kpi.coinsSaved).toBeCloseTo(value - outcome.result.totalTime, 6);
    expect(heroText(kpi, false)).toMatch(/ coins total$/);
    // One target without a price: "—".
    const unpriced = multi(NORMAL, targets);
    const other = await standard(unpriced);
    expect(coinsSavedOf(other, targetsOf(other, unpriced))).toBeNull();
  });

  it("status line: the hero once a result is up, busy words only when slow", () => {
    const kpi = { targets: 1, perShard: 49 / 3600, total: 0.33, produced: 24, fusions: 10, craftTime: 0.002 };
    expect(statusText("result", false, kpi, true)).toBe("Updated · 49 sec per shard");
    expect(statusText("result", false, { ...kpi, targets: 3, total: 0.4 }, true)).toBe("Updated · 24 min total");
    expect(statusText("result", false, { ...kpi, perShard: 1210 }, false)).toBe("Updated · 1,210 coins per shard");
    expect(statusText("recalc", false, kpi, true)).toBe("");
    expect(statusText("recalc", true, kpi, true)).toBe("Recalculating…");
    expect(statusText("loading", true, null, true)).toBe("Calculating…");
    expect(statusText("error", false, null, true)).toBe("");
    expect(statusText("empty", false, null, true)).toBe("");
  });

  it("formats: produced keeps reptile fractions, coins split into value + unit", () => {
    expect(producedText(31.2)).toBe("31.2");
    expect(producedText(1234)).toBe("1,234");
    expect(producedText(7.123)).toBe("7.12");
    expect(coinParts(29_020)).toEqual({ value: "29.02K", unit: "coins" });
    expect(coinParts(1000)).toEqual({ value: "1,000", unit: "coins" });
    expect(coinParts(-1_500_000)).toEqual({ value: "−1.50M", unit: "coins" });
    // Not a number: the placeholder alone (never "Infinity" / "NaN").
    expect(coinParts(Infinity)).toEqual({ value: "—" });
    expect(coinParts(NaN)).toEqual({ value: "—" });
  });

  it("a target with no way at all (Chameleon with Exclude Chameleon): '—' for its time, the status line says 'Updated' (S8)", async () => {
    const form = { ...single(IRONMAN, "L4", 1), excludeChameleon: true };
    const outcome = await standard(form);
    const targets = targetsOf(outcome, form);
    const kpi = kpiOf(outcome, targets, true)!;
    // The engine's honest answer: no way to get it.
    expect(kpi.perShard).toBe(Infinity);
    expect(heroText(kpi, true)).toBeNull();
    expect(statusText("result", false, kpi, true)).toBe("Updated");
    expect(statusText("result", false, { ...kpi, targets: 2 }, true)).toBe("Updated");
    const rows = materialsOf(outcome, targets, true);
    expect(rows.map((row) => [row.shard, costText(row.cost, true)])).toEqual([["L4", "—"]]);
    expect(costText(materialsTotal(rows), true)).toBe("—");
    expect(costText(materialsTotal(rows), false)).toBe("—");
  });

  it("a farm pin on a shard without a rate (Caiman, fusion-only) doesn't reach the engine: the same outcome as no pin (S8)", async () => {
    const form = single(IRONMAN, "E30", 4);
    const plain = await standard(form);
    const pinned = (await calculateStandard(form, {}, [{ shardId: "E30", recipe: null }], run()))!;
    expect(Number.isFinite(pinned.result.totalTime)).toBe(true);
    expect(pinned.result.totalTime).toBe(plain.result.totalTime);
    expect([...pinned.result.totalQuantities]).toEqual([...plain.result.totalQuantities]);
    expect(pinned.result.tree).toEqual(plain.result.tree);
  });
});

describe("Materials Needed", () => {
  it("one target: totalQuantities most first, cost per profile, no split", async () => {
    for (const [form, ironMan] of [
      [single(IRONMAN, "L6", 24), true],
      [single(NORMAL, "L6", 24), false],
    ] as const) {
      const outcome = await standard(form);
      const rows = materialsOf(outcome, targetsOf(outcome, form), ironMan);
      expect(rows.map((r) => r.shard).sort()).toEqual([...outcome.result.totalQuantities.keys()].sort());
      expect(rows.map((r) => r.quantity)).toEqual([...rows.map((r) => r.quantity)].sort((a, b) => b - a));
      for (const row of rows) {
        const rate = outcome.data.shards[row.shard].rate;
        expect(row.cost).toBe(ironMan ? row.quantity / rate : row.quantity * rate);
        expect(row.byTarget).toEqual([]);
        expect(row.fromInventory).toBe(0);
      }
      // The materials plus the craft penalty are the whole cost.
      expect(materialsTotal(rows) + outcome.result.craftTime).toBeCloseTo(outcome.result.totalTime, 6);
    }
  });

  it("2+ targets: each row's split adds up to it, in target order", async () => {
    const form = multi(IRONMAN, THREE);
    const outcome = await standard(form);
    const targets = targetsOf(outcome, form);
    expect(targets).toEqual(THREE);
    const rows = materialsOf(outcome, targets, true);
    expect(rows.length).toBeGreaterThan(0);
    const order = THREE.map((t) => t.shard);
    for (const row of rows) {
      expect(row.byTarget.reduce((sum, t) => sum + t.quantity, 0)).toBe(row.quantity);
      const at = row.byTarget.map((t) => order.indexOf(t.shard));
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
    // Shinyfish (L23) is fished with Wooden Bait: about 1,000 Forest Essence or so, none with Exclude Wooden Bait.
    const essence = forestEssenceOf(outcome.result.totalQuantities, outcome.data, outcome.params);
    expect(essence).toBeGreaterThan(0);
    expect(forestEssenceOf(outcome.result.totalQuantities, outcome.data, { ...outcome.params, noWoodenBait: true })).toBeNull();
  });

  it("Time | Amount | Method: biggest time first, today's amount order, sections by how the shards are obtained", async () => {
    const form = multi(IRONMAN, THREE);
    const outcome = await standard(form);
    const rows = materialsOf(outcome, targetsOf(outcome, form), true);
    for (const row of rows) expect(row.method).toBe(shardSource(outcome.data.shards[row.shard].internal_id)?.rateMethod ?? null);
    const time = sortMaterials(rows, "time");
    expect(time.map((r) => r.cost)).toEqual([...rows.map((r) => r.cost)].sort((a, b) => b - a));
    expect(sortMaterials(rows, "amount")).toEqual(rows);
    const groups = materialGroups(rows);
    expect(groups.flatMap((g) => g.rows).length).toBe(rows.length);
    for (const group of groups) {
      expect(group.label).toBe(methodText(group.method));
      expect(group.count).toBe(group.rows.length);
      expect(group.cost).toBeCloseTo(materialsTotal(group.rows), 9);
      expect(group.rows.every((r) => r.method === group.method)).toBe(true);
    }
    const known = groups.filter((g) => g.method !== null).map((g) => g.cost);
    expect(known).toEqual([...known].sort((a, b) => b - a));
    expect(methodText("black_hole")).toBe("Pocket Black Hole");
    expect(methodText(null)).toBe("Other");
  });

  it("sections: Other last; long lists cut across sections with whole-section headers", () => {
    const row = (shard: string, cost: number, method: MaterialRow["method"]): MaterialRow => ({
      shard,
      quantity: 1,
      rate: 1,
      cost,
      fromInventory: 0,
      byTarget: [],
      method,
    });
    const groups = materialGroups([row("A", 1, "lasso"), row("B", 9, null), row("C", 5, "black_hole"), row("D", 2, "lasso"), row("E", 4, "black_hole")]);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.shard), g.cost])).toEqual([
      ["Pocket Black Hole", ["C", "E"], 9],
      ["Lasso", ["D", "A"], 3],
      ["Other", ["B"], 9],
    ]);
    expect(cutGroups(groups, 3).map((g) => [g.rows.map((r) => r.shard), g.count, g.cost])).toEqual([
      [["C", "E"], 2, 9],
      [["D"], 2, 3],
    ]);
    expect(shownRowCount(12, false)).toBe(12);
    expect(shownRowCount(38, false)).toBe(10);
    expect(shownRowCount(38, true)).toBe(38);
    expect(showAllText(12, false, "shard")).toBeNull();
    expect(showAllText(38, false, "shard")).toBe("Show all 38 shards");
    expect(showAllText(38, true, "shard")).toBe("Show fewer");
  });

  it("row meta: how it is obtained, what the inventory does (corrections #12)", () => {
    const row: MaterialRow = { shard: "R42", quantity: 70, rate: 100, cost: 0.7, fromInventory: 0, byTarget: [], method: "black_hole" };
    expect(materialPhrases(row, { method: true, owned: 0 })).toEqual(["Pocket Black Hole"]);
    expect(materialPhrases(row, { method: false, owned: 404 })).toEqual(["you own 404"]);
    expect(materialPhrases({ ...row, fromInventory: 100 }, { method: true, owned: 0 })).toEqual(["Pocket Black Hole", "170 needed", "100 from inventory"]);
    expect(materialPhrases({ ...row, method: null }, { method: true, owned: 0 })).toEqual([]);
  });

  it("which targets need a material: icons, biggest share first, up to 5 (6 when only one more), then +N", () => {
    const row = (shard: string, byTarget: Target[]): MaterialRow => ({ shard, quantity: 1, rate: 1, cost: 1, fromInventory: 0, byTarget, method: null });
    const t = (n: number) => Array.from({ length: n }, (_, i) => ({ shard: `T${i + 1}`, quantity: i + 1 }));
    expect(materialTargets(row("C11", []))).toBeNull();
    // A target farmed directly needs only itself: no icon (as no "for …" before).
    expect(materialTargets(row("U4", [{ shard: "U4", quantity: 63 }]))).toBeNull();
    expect(materialTargets(row("C11", [{ shard: "L6", quantity: 720 }]))).toEqual({ shown: [{ shard: "L6", quantity: 720 }], more: [] });
    // Itself and another target: both (the split lists both).
    expect(
      materialTargets(
        row("U4", [
          { shard: "U4", quantity: 63 },
          { shard: "L6", quantity: 70 },
        ]),
      )?.shown.map((x) => x.shard),
    ).toEqual(["L6", "U4"]);
    expect(materialTargets(row("C11", t(6)))).toMatchObject({ shown: { length: 6 }, more: [] });
    const many = materialTargets(row("C11", t(20)))!;
    expect(many.shown.map((x) => x.shard)).toEqual(["T20", "T19", "T18", "T17", "T16"]);
    expect(many.more).toHaveLength(15);
  });

  it("the last line: + crafting = the KPI's total, in the KPI's own numbers", async () => {
    for (const [form, ironMan] of [
      [single(IRONMAN, "L6", 24), true],
      [single(NORMAL, "L6", 24), false],
    ] as const) {
      const outcome = await standard(form);
      const kpi = kpiOf(outcome, targetsOf(outcome, form), ironMan)!;
      expect(kpi.craftTime).toBeGreaterThan(0);
      expect(craftingParts(kpi, ironMan)).toEqual({ craft: costText(kpi.craftTime, ironMan), total: costText(kpi.total, ironMan) });
    }
    const kpi = { targets: 44, perShard: 0, total: 79 + 11 / 60, produced: 2230, fusions: 2089, craftTime: 28 / 60 };
    expect(craftingParts(kpi, true)).toEqual({ craft: "28 min", total: "3 d 7 hr 11 min" });
    expect(craftingParts({ ...kpi, total: 2_040_000, craftTime: 63_000 }, false)).toEqual({ craft: "63K coins", total: "2.04M coins" });
    expect(craftingParts({ ...kpi, craftTime: 0 }, true)).toBeNull();
    expect(craftingParts(null, true)).toBeNull();
  });

  it("no fished materials: no Forest Essence", async () => {
    const form = single(IRONMAN, "C4", 40);
    const outcome = await standard(form);
    expect(forestEssenceOf(outcome.result.totalQuantities, outcome.data, outcome.params)).toBeNull();
  });
});

describe("Use Inventory", () => {
  it("one target: the trees' inventory leaves are the ledger (owned − left); rows say what the inventory covers", async () => {
    const form = single(IRONMAN, "L6", 24);
    const outcome = (await calculateInventory(form, {}, [], INVENTORY_INPUTS, run()))!;
    const targets = targetsOf(outcome, form);
    const used = inventoryUsedByOutcome(outcome, targets);
    const remaining = outcome.result.remainingInventory!;
    for (const [id, owned] of INVENTORY) {
      if (INVENTORY_INPUTS.disabledShards.has(id)) expect(used.has(id)).toBe(false);
      else expect(used.get(id) ?? 0, id).toBe(owned - (remaining.get(id) ?? 0));
    }
    expect(used.size).toBeGreaterThan(0);
    const rows = materialsOf(outcome, targets, true, used);
    for (const row of rows) expect(row.fromInventory).toBe(used.get(row.shard) ?? 0);

    const usedRows = inventoryUsedRows(INVENTORY, used, INVENTORY_INPUTS.disabledShards, []);
    expect(usedRows.map((r) => r.used)).toEqual([...used.values()].sort((a, b) => b - a));
    expect(usedSummary(usedRows)).toEqual({ shards: [...used.values()].reduce((a, b) => a + b, 0), types: used.size });
  });

  it("2+ targets: one shared inventory, the per-target trees add up to the ledger", async () => {
    const form = multi(IRONMAN, THREE);
    const outcome = (await standard(form, INVENTORY_INPUTS)) as Extract<CalculationOutcome, { mode: "standard" }>;
    const used = inventoryUsedByOutcome(outcome, targetsOf(outcome, form));
    for (const [id, owned] of INVENTORY) {
      if (!INVENTORY_INPUTS.disabledShards.has(id)) expect(used.get(id) ?? 0, id).toBe(owned - (outcome.remainingInventory!.get(id) ?? 0));
    }
  });

  it("nothing left to farm: no materials (the card hides, F65)", async () => {
    // Owned copies of the target are used first: 40 of the 500 owned C4.
    const form = single(IRONMAN, "C4", 40);
    const outcome = (await calculateInventory(form, {}, [], { ...INVENTORY_INPUTS, inventory: new Map([["C4", 500]]) }, run()))!;
    expect(materialsOf(outcome, targetsOf(outcome, form), true)).toEqual([]);
  });

  it("Inventory Shards Used: shards turned off here stay listed, dimmed, after the used ones (F66, B14)", () => {
    const owned = new Map([
      ["A", 10],
      ["B", 5],
      ["C", 8],
      ["D", 3],
    ]);
    const used = new Map([
      ["A", 2],
      ["B", 5],
      ["C", 1],
    ]);
    // C turned off from the card (the stale plan still uses it), D turned off then on again, Z no longer owned.
    const rows = inventoryUsedRows(owned, used, new Set(["C", "Z"]), ["D", "C", "Z", "C"]);
    expect(rows).toEqual([
      { shard: "B", used: 5, owned: 5, off: false },
      { shard: "A", used: 2, owned: 10, off: false },
      { shard: "C", used: 0, owned: 8, off: true },
    ]);
    expect(usedSummary(rows)).toEqual({ shards: 7, types: 2 });
  });

  it("Inventory Shards Used sections: Used up / Some left / Not used; long lists cut, turned-off rows always shown", () => {
    const row = (shard: string, used: number, owned: number, off = false) => ({ shard, used, owned, off });
    const groups = usedGroups([row("A", 5, 5), row("B", 4, 10), row("C", 3, 3), row("D", 0, 8, true)]);
    expect(groups.map((g) => [g.kind, g.label, g.rows.map((r) => r.shard)])).toEqual([
      ["used-up", "Used up (2)", ["A", "C"]],
      ["some-left", "Some left (1)", ["B"]],
      ["not-used", "Not used (1)", ["D"]],
    ]);
    expect(usedGroups([row("A", 1, 2)]).map((g) => g.label)).toEqual(["Some left (1)"]);
    const many = usedGroups([
      ...Array.from({ length: 22 }, (_, i) => row(`U${i}`, 9, 9)),
      ...Array.from({ length: 5 }, (_, i) => row(`S${i}`, 1, 9)),
      row("X", 0, 4, true),
    ]);
    const cut = shownUsedGroups(many, false);
    expect(cut.map((g) => [g.label, g.rows.length])).toEqual([
      ["Used up (22)", 10],
      ["Not used (1)", 1],
    ]);
    expect(shownUsedGroups(many, true).map((g) => g.rows.length)).toEqual([22, 5, 1]);
    expect(showAllText(27, false, "shard")).toBe("Show all 27 shards");
  });
});

describe("suggestions", () => {
  it("Use Inventory off: counts the usable owned shards the result needs", async () => {
    const form = single(IRONMAN, "L6", 24);
    const outcome = await standard(form);
    const targets = targetsOf(outcome, form);
    const needed = neededShards(outcome, targets);
    expect(needed.has("L6")).toBe(true);
    const ownedNeeded = [...INVENTORY.keys()].filter((id) => needed.has(id));
    expect(ownedNeeded.length).toBeGreaterThan(1);
    const base: SuggestionInputs = {
      outcome,
      targets,
      useInventory: false,
      usedInventory: false,
      owned: INVENTORY,
      disabled: new Set(),
      used: new Map(),
      canOptimize: true,
      unfinished: 3,
    };
    expect(suggestionOf(base)).toEqual({ kind: "use-inventory", owned: ownedNeeded.length });
    // A disabled shard doesn't count; nothing owned, nothing to say; mid-switch (the other mode's result), nothing either.
    expect(suggestionOf({ ...base, disabled: new Set([ownedNeeded[0]]) })).toEqual({ kind: "use-inventory", owned: ownedNeeded.length - 1 });
    expect(suggestionOf({ ...base, owned: new Map() })).toBeNull();
    expect(suggestionOf({ ...base, useInventory: true })).toBeNull();
    expect(suggestionOf({ ...base, owned: new Map([["NOT_NEEDED", 3]]) })).toBeNull();
  });

  it("Use Inventory on: Optimize Inventory while spare shards and unfinished attributes exist", async () => {
    const form = single(IRONMAN, "L6", 24);
    const outcome = (await calculateInventory(form, {}, [], INVENTORY_INPUTS, run()))!;
    const targets = targetsOf(outcome, form);
    const used = inventoryUsedByOutcome(outcome, targets);
    const base: SuggestionInputs = {
      outcome,
      targets,
      useInventory: true,
      usedInventory: true,
      owned: INVENTORY,
      disabled: INVENTORY_INPUTS.disabledShards,
      used,
      canOptimize: true,
      unfinished: 3,
    };
    expect(suggestionOf(base)).toEqual({ kind: "optimize" });
    expect(suggestionOf({ ...base, unfinished: 0 })).toBeNull();
    expect(suggestionOf({ ...base, canOptimize: false })).toBeNull();
    // Everything owned is used up: no spare shards.
    expect(suggestionOf({ ...base, owned: new Map([...used].filter(([, n]) => n > 0)) })).toBeNull();
  });
});
