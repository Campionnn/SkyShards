import { describe, expect, it } from "vitest";
import { calculateMultipliers, getDirectCost } from "../services/fusionMath";
import { loadDefaultRates, loadFusionJson, makeParams } from "../test/fixtures";
import { createEngineData } from "./data/engineData";
import { Engine } from "./engine";
import { keepValues } from "./plan";
import { PLAN_DELTA_OPTIONS, recipeOptions } from "./recipeOptions";

const MAXED = makeParams({
  hunterFortune: 300,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 10,
  leviathanLevel: 10,
  crocodileLevel: 10,
  craftPenalty: 0.8,
});
const engine = new Engine(createEngineData(loadFusionJson(), loadDefaultRates()));
const context = () => engine.context(MAXED, []).context;

describe("recipeOptions", () => {
  it("lists every recipe and farming, cheapest first, with the current one at its min cost and delta 0", () => {
    const ctx = context();
    const shardId = "R94";
    const current = ctx.choices.get(shardId)!.recipe;
    const options = recipeOptions(ctx, { shardId, currentRecipe: current });

    expect(options).toHaveLength(ctx.data.recipes[shardId].length + 1);
    expect(options.filter((option) => option.recipe === null)).toHaveLength(1);
    const marked = options.filter((option) => option.isCurrent);
    expect(marked).toHaveLength(1);
    expect(marked[0].unitCost).toBeCloseTo(ctx.minCosts.get(shardId)!, 12);
    expect(marked[0].delta).toBe(0);
    // Nothing owned: both prices agree, and nothing is cheaper than the solver's choice.
    for (const option of options) {
      expect(option.unitCostWithInventory).toBe(option.unitCost);
      expect(option.delta).toBeGreaterThanOrEqual(-1e-12);
      expect(option.planDelta).toBeUndefined();
    }
    for (let i = 1; i < options.length; i++) expect(options[i].unitCostWithInventory).toBeGreaterThanOrEqual(options[i - 1].unitCostWithInventory);
  });

  it("prices owned inputs at their keep value: owning Grove and Phanflare makes Hideonleaf cheapest to fuse (B2)", () => {
    const ctx = context();
    const inventory = new Map([
      ["C1", 10_000],
      ["C7", 10_000],
    ]);
    const options = recipeOptions(ctx, { shardId: "C10", currentRecipe: null, targets: [{ shard: "C10", quantity: 10 }], inventory, keepValue: () => 0 });

    const [best] = options;
    expect(best.recipe?.inputs).toEqual(["C1", "C7"]);
    // Inputs worth nothing kept: the fusion alone.
    expect(best.unitCostWithInventory).toBeCloseTo(calculateMultipliers(MAXED).craftPenalty, 12);
    expect(best.unitCost).toBeGreaterThan(best.unitCostWithInventory);
    const farmed = options.find((option) => option.isCurrent)!;
    expect(farmed.recipe).toBeNull();
    expect(farmed.unitCost).toBeCloseTo(getDirectCost(ctx.data.shards.C10, false), 12);
    expect(best.delta).toBeLessThan(0);

    // Re-planned with each of the cheapest options pinned: the plan already fuses it from the owned
    // shards (Stage B), so pinning that changes nothing and pinning farming costs more.
    expect(best.planDelta).toBeCloseTo(0, 12);
    expect(farmed.planDelta).toBeGreaterThan(0);
    const withDelta = options.filter((option) => option.planDelta !== undefined);
    expect(withDelta.length).toBeLessThanOrEqual(PLAN_DELTA_OPTIONS + 1);
    expect(withDelta).toContain(farmed);
  });

  it("charges keep values: an owned input worth keeping makes its recipe dearer than with nothing owned's price", () => {
    const ctx = context();
    const value = keepValues({ minCosts: ctx.minCosts, freelyUsable: new Set(), share: 0.25, coinMode: false });
    const options = recipeOptions(ctx, { shardId: "C10", currentRecipe: null, inventory: new Map([["C1", 10_000]]), keepValue: value });
    const grove = options.find((option) => option.recipe?.inputs[0] === "C1" && option.recipe.inputs[1] === "C7")!;
    // Grove at a quarter of its cost, Phanflare at its full cost.
    expect(grove.unitCostWithInventory).toBeLessThan(grove.unitCost);
    expect(grove.unitCostWithInventory).toBeGreaterThan(calculateMultipliers(MAXED).craftPenalty);
  });

  it("gives no whole-plan delta when the plan can't be made (a target with no way at all): never −Infinity or NaN (S8)", () => {
    // Bitbug is farmed only; at a custom rate of 0 it has no way, so a plan with it costs Infinity.
    const params = makeParams({ ...MAXED, customRates: { R25: 0 } });
    const ctx = engine.context(params, []).context;
    const caiman = "E30";
    const targets = [
      { shard: "L6", quantity: 1 },
      { shard: "R25", quantity: 1 },
    ];
    const options = recipeOptions(ctx, { shardId: caiman, currentRecipe: ctx.choices.get(caiman)!.recipe, targets, planScope: "groups" });
    expect(options.length).toBeGreaterThan(1);
    expect(options.every((option) => option.planDelta === undefined)).toBe(true);
    // Without Bitbug the same request has its deltas, all finite.
    const made = recipeOptions(ctx, { shardId: caiman, currentRecipe: ctx.choices.get(caiman)!.recipe, targets: [targets[0]], planScope: "groups" });
    const deltas = made.flatMap((option) => (option.planDelta === undefined ? [] : [option.planDelta]));
    expect(deltas.length).toBeGreaterThan(0);
    expect(deltas.every(Number.isFinite)).toBe(true);
  });

  it("knows nothing about a shard that doesn't exist", () => {
    expect(recipeOptions(context(), { shardId: "not-a-shard", currentRecipe: null })).toEqual([]);
  });
});
