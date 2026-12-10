import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calculateStandard, type CalculationOutcome, type RunCallbacks } from "../../../pages/calculator/calculations";
import { DataService } from "../../../services/dataService";
import { FakeStorage, coinValueRates, installInProcessEngineWorker, loadFusionJson, makeForm } from "../../../test/fixtures";
import type { CalculationFormData } from "../../../schemas";
import { ownResults, outcomeTargetsOf } from "../outcome";
import { buildSteps, buildStepsOf, type FuseStep } from "./steps";
import { targetEntries, targetListOf, type TargetEntry } from "./targetPickerModel";

// "All targets" in the Steps view: one fusion order over every target's tree (the page's own multi and plan runs on the
// engine worker in-process). A shard made by the same recipe in several trees is one step; inputs always come first.

const fusionJson = loadFusionJson();
const runCallbacks = (): RunCallbacks => ({ signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });
const TARGETS = ["L6", "E13", "L23", "R6", "E6", "E33", "R42", "L1", "C1", "C2"];
const form: CalculationFormData = makeForm({
  hunterFortune: 153,
  crocodileLevel: 10,
  materialsOnly: true,
  selectedShardKeys: TARGETS,
  shardQuantities: TARGETS.map((id, index) => ({ shard: { id }, quantity: 4 + index * 3 })),
});
// Owned shards several of those trees use, so the plan splits some demands (part owned, part made).
const INVENTORY = new Map(Object.entries({ R6: 40, R42: 30, E6: 6, C11: 200, E33: 12, C35: 60, U8: 20 }));

const entriesOf = (outcome: CalculationOutcome): TargetEntry[] => {
  const targets = outcomeTargetsOf(outcome, form);
  return targetEntries(ownResults(outcome, targets), targets, (id) => fusionJson.shards[id]);
};
const rootsOf = (entries: readonly TargetEntry[]) => entries.filter((e) => e.tree).map((e) => ({ tree: e.tree!, rootQuantity: e.produced }));

/** Every step that makes one of a step's inputs comes before it. */
const expectInputsFirst = (steps: readonly FuseStep[]) =>
  steps.forEach((step, index) => {
    for (const input of step.inputs)
      steps.forEach((maker, at) => {
        if (maker.shard === input.shard && maker.key !== step.key) expect(at, `${maker.key} before ${step.key}`).toBeLessThan(index);
      });
  });

const expectMerged = (entries: readonly TargetEntry[]) => {
  const merged = buildStepsOf(rootsOf(entries));
  const own = entries.filter((e) => e.tree).map((e) => buildSteps(e.tree!, e.produced));
  expectInputsFirst(merged);
  // One step per shard + recipe, its fusions and quantity the sum of every tree's.
  expect(new Set(merged.map((s) => s.key)).size).toBe(merged.length);
  const byKey = new Map<string, { crafts: number; quantity: number }>();
  for (const s of own.flat()) {
    const sum = byKey.get(s.key) ?? { crafts: 0, quantity: 0 };
    byKey.set(s.key, { crafts: sum.crafts + s.crafts, quantity: sum.quantity + s.quantity });
  }
  expect(new Map(merged.map((s) => [s.key, { crafts: s.crafts, quantity: s.quantity }]))).toEqual(byKey);
  // Total Fusions: every target's own.
  expect(merged.reduce((sum, s) => sum + s.crafts, 0)).toBe(entries.reduce((sum, e) => sum + e.crafts, 0));
  // Shared intermediates are counted once.
  expect(merged.length).toBeLessThan(own.reduce((sum, s) => sum + s.length, 0));
  return merged;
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

describe("All targets' fusion order", () => {
  it("merges every target's steps, inputs first (standard trees)", async () => {
    const outcome = (await calculateStandard(form, {}, [], runCallbacks()))!;
    const entries = entriesOf(outcome);
    const merged = expectMerged(entries);
    // In the picker's order the farmed-directly targets add nothing; the order doesn't change what is fused.
    const list = targetListOf(entries, "name");
    expect(new Set(buildStepsOf(rootsOf([...list.fused, ...list.direct])).map((s) => s.key))).toEqual(new Set(merged.map((s) => s.key)));
  });

  it("merges plan trees too (Use Inventory: split demands, owned shards not fused)", async () => {
    const outcome = (await calculateStandard(form, {}, [], runCallbacks(), { inventory: INVENTORY, disabledShards: new Set(), ownedAttributes: new Map() }))!;
    expect(outcome.mode === "standard" && outcome.remainingInventory).toBeTruthy();
    expectMerged(entriesOf(outcome));
  });
});
