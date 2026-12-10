import { describe, expect, it } from "vitest";
import { loadDefaultRates, loadFusionJson, makeParams } from "../test/fixtures";
import { createEngineData } from "./data/engineData";
import { Engine } from "./engine";
import { groupRecipeOptions } from "./recipeGroups";
import { recipeOptions } from "./recipeOptions";

const PARAMS = makeParams({ hunterFortune: 153, crocodileLevel: 10, craftPenalty: 0.8 });
const engine = new Engine(createEngineData(loadFusionJson(), loadDefaultRates()));
const context = () => engine.context(PARAMS, []).context;
const optionsFor = (shardId: string, planScope?: "cheapest" | "groups" | "current", targets = [{ shard: shardId, quantity: 24 }]) => {
  const ctx = context();
  return recipeOptions(ctx, { shardId, currentRecipe: ctx.choices.get(shardId)?.recipe ?? null, targets, planScope });
};

describe("groupRecipeOptions (the old Alternative Recipes grouping)", () => {
  it("groups every recipe under its most common input, cheapest group first, farming apart", () => {
    const options = optionsFor("L6");
    const { direct, groups } = groupRecipeOptions(options);
    expect(direct?.recipe).toBeNull();
    // Tiamat: 42 ways in 2 groups (owner's measured example, critique 2026-12-09).
    expect(groups.length).toBeLessThanOrEqual(4);
    expect(groups.reduce((n, g) => n + g.options.length, 0)).toBeLessThanOrEqual(options.length - 1);
    for (const group of groups) {
      expect(group.options.every((o) => o.recipe!.inputs.includes(group.key))).toBe(true);
      for (let i = 1; i < group.options.length; i++)
        expect(group.options[i].unitCostWithInventory).toBeGreaterThanOrEqual(group.options[i - 1].unitCostWithInventory);
    }
    for (let i = 1; i < groups.length; i++)
      expect(groups[i].options[0].unitCostWithInventory).toBeGreaterThanOrEqual(groups[i - 1].options[0].unitCostWithInventory);
  });

  it("keeps a shard with thousands of recipes to a few dozen groups, and never loses the current recipe", () => {
    const options = optionsFor("C1", "cheapest", []);
    const { groups } = groupRecipeOptions(options);
    expect(options.length).toBeGreaterThan(1000);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.length).toBeLessThan(60);
    const current = options.find((o) => o.isCurrent)!;
    if (current.recipe) expect(groups.some((g) => g.options.includes(current))).toBe(true);
  });
});

describe('recipeOptions planScope "groups"', () => {
  it("re-plans the best way of every group, farming and the current one; the default scope is unchanged", () => {
    const grouped = optionsFor("E30", "groups");
    const { direct, groups } = groupRecipeOptions(grouped);
    // Every group's best way other than the current one (in the current one's group: its runner-up) has a plan delta.
    for (const group of groups) {
      const best = group.options.find((o) => !o.isCurrent);
      if (best) expect(best.planDelta, group.key).toBeDefined();
    }
    if (direct && Number.isFinite(direct.unitCost)) expect(direct.planDelta).toBeDefined();
    expect(grouped.find((o) => o.isCurrent)!.planDelta).toBeDefined();
    // Same prices either way; only which options carry a plan delta differs.
    const cheapest = optionsFor("E30");
    expect(cheapest.map((o) => o.unitCostWithInventory)).toEqual(grouped.map((o) => o.unitCostWithInventory));
    for (const option of grouped) {
      const twin = cheapest.find((o) => o.recipe === option.recipe || (o.recipe && option.recipe && o.recipe.inputs.join() === option.recipe.inputs.join()));
      if (twin?.planDelta !== undefined && option.planDelta !== undefined) expect(option.planDelta).toBeCloseTo(twin.planDelta, 9);
    }
  });
});

describe('recipeOptions planScope "current"', () => {
  it("re-plans only the current way (a partner picked in a group)", () => {
    const options = optionsFor("E30", "current");
    expect(options.filter((o) => o.planDelta !== undefined)).toEqual([options.find((o) => o.isCurrent)]);
  });
});

describe("recipeOptions plan deltas and loops", () => {
  it("gives no plan delta for a way that closes a loop through the shard (the plan can't price it)", () => {
    const base = context();
    // Phanpyre pinned to a recipe that uses Grove: making Grove from Phanpyre would loop.
    const fromGrove = base.data.recipes.C4.find((recipe) => recipe.inputs.includes("C1"))!;
    const ctx = engine.context(PARAMS, [{ shardId: "C4", recipe: fromGrove }]).context;
    const options = recipeOptions(ctx, {
      shardId: "C1",
      currentRecipe: ctx.choices.get("C1")?.recipe ?? null,
      targets: [{ shard: "C1", quantity: 94 }],
      planScope: "groups",
    });
    const looping = options.filter((option) => option.recipe?.inputs.includes("C4"));
    expect(looping.length).toBeGreaterThan(0);
    for (const option of looping) expect(option.planDelta).toBeUndefined();
    // Ways that don't loop keep theirs.
    expect(options.some((option) => !option.isCurrent && option.planDelta !== undefined)).toBe(true);
  });
});
