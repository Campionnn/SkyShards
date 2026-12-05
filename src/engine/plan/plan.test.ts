import { describe, expect, it } from "vitest";
import { CalculationService } from "../../services/calculationService";
import { InvCalculationService } from "../../services/invCalculationService";
import { computeMinCosts, findCycleNodesIfNeeded } from "../../services/minCostSolver";
import { calculatePath, collectTreeStats } from "../../services/recipeTree";
import { makeParams, serializeTree } from "../../test/fixtures";
import { nonZeroEntries, randomCases, sumMaps } from "../../test/inventoryProfiles";
import type { CalculationParams, InventoryRecipeTree, RecipeOverride } from "../../types/types";
import { LedgerBuilder, largestRemainder, planTargets, projectTree, type Plan, type PlanContext, type Target } from "./index";

/*
 * Unit tests for the Stage A planner. The acceptance properties (parity on every shard,
 * never worse, conservation, multi-target, monotonicity, determinism) live in
 * src/services/inventoryProperties.test.ts, which runs against this planner.
 */

const MAXED = makeParams({
  hunterFortune: 300,
  frogBonus: true,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 10,
  leviathanLevel: 10,
  crocodileLevel: 10,
  craftPenalty: 0.8,
});
const CYCLE_PARAMS = makeParams({ crocodileLevel: 10 });

const contexts = new Map<string, Promise<PlanContext>>();
/** Stand-in for the engine context: the same solve the standard path runs. */
const contextFor = (params: CalculationParams, overrides: RecipeOverride[] = []): Promise<PlanContext> => {
  const key = JSON.stringify([params, overrides]);
  let ctx = contexts.get(key);
  if (!ctx) {
    ctx = (async () => {
      const data = await CalculationService.getInstance().parseData(params);
      const { choices } = computeMinCosts(data, params, overrides);
      return { data, params, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, overrides) };
    })();
    contexts.set(key, ctx);
  }
  return ctx;
};

const standard = (ctx: PlanContext, { shard, quantity }: Target) => calculatePath(ctx.data, shard, quantity, ctx.choices, ctx.cycleNodes, ctx.params);

/** Loop overrides from invCalculationService.test.ts: C1 = C4 + U8, C4 = C1 + `secondInput`. */
const cycleOverrides = async (secondInput: string): Promise<RecipeOverride[]> => {
  const data = await CalculationService.getInstance().parseData(CYCLE_PARAMS);
  return [
    { shardId: "C1", recipe: data.recipes.C1.find((r) => r.inputs[0] === "C4" && r.inputs[1] === "U8")! },
    { shardId: "C4", recipe: data.recipes.C4.find((r) => r.inputs[0] === "C1" && r.inputs[1] === secondInput)! },
  ];
};

const inventoryLeaves = (tree: InventoryRecipeTree, used = new Map<string, number>()): Map<string, number> => {
  if (Array.isArray(tree)) tree.forEach((branch) => inventoryLeaves(branch, used));
  else if (tree.method === "inventory") used.set(tree.shard, (used.get(tree.shard) ?? 0) + tree.quantity);
  else if (tree.method === "recipe") tree.inputs.forEach((input) => inventoryLeaves(input, used));
  else if (tree.method === "cycle") [tree.inputRecipe, ...tree.cycleInputs].forEach((input) => inventoryLeaves(input, used));
  return used;
};

/** Every target's projected tree adds up to that target's totals: crafts, materials and inventory leaves. */
const expectTreesMatchTotals = (label: string, plan: Plan, ctx: PlanContext) => {
  plan.targets.forEach((_, t) => {
    const tree = projectTree(plan, ctx, t);
    const stats = collectTreeStats(tree, ctx.params);
    expect(stats.craftsNeeded, `${label} #${t}: crafts`).toBe(plan.perTarget[t].crafts);
    expect(nonZeroEntries(stats.totalQuantities), `${label} #${t}: materials`).toEqual(nonZeroEntries(plan.perTarget[t].farmed));
    expect(nonZeroEntries(inventoryLeaves(tree)), `${label} #${t}: inventory`).toEqual(nonZeroEntries(plan.perTarget[t].usedFromInventory));
  });
};

describe("largestRemainder", () => {
  it.each([
    [10, [1, 1, 1], [4, 3, 3]],
    [7, [5, 2], [5, 2]],
    [1, [1, 1], [1, 0]],
    [5, [0, 3, 0], [0, 5, 0]],
    [3, [0, 0], [2, 1]],
    [0, [4, 9], [0, 0]],
    [6, [1, 2, 3], [1, 2, 3]],
    [100, [1, 1, 1], [34, 33, 33]],
  ])("splits %i by %j into %j", (total, weights, expected) => {
    const shares = largestRemainder(total, weights);
    expect(shares).toEqual(expected);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBe(total);
  });
});

describe("LedgerBuilder", () => {
  it("takes from what is owned, never from disabled shards, and reports the rest", () => {
    const ledger = new LedgerBuilder(
      new Map([
        ["B", 5],
        ["A", 3],
        ["D", 2],
        ["Z", 0],
      ]),
      new Set(["D"]),
    );
    expect(ledger.available("A")).toBe(3);
    expect(ledger.available("D")).toBe(0);
    expect(ledger.available("C")).toBe(0);
    ledger.take("A", 2);
    ledger.take("B", 5);
    expect(() => ledger.take("A", 2)).toThrow();
    expect([...ledger.leftover()]).toEqual([
      ["A", 1],
      ["B", 0],
      ["D", 2],
    ]);
  });
});

describe("planTargets", () => {
  it.each(["C4", "R94", "C67", "U57"])("is the standard tree with nothing owned, node for node — %s", async (shard) => {
    const ctx = await contextFor(MAXED);
    for (const quantity of [1, 7, 10, 250]) {
      const target = { shard, quantity };
      const plan = planTargets(ctx, [target], new Map());
      const plain = standard(ctx, target);
      expect(serializeTree(projectTree(plan, ctx, 0)), `${shard} x${quantity}`).toEqual(serializeTree(plain.tree!));
      expect(plan.totals.crafts).toBe(plain.craftsNeeded);
      expect(nonZeroEntries(plan.totals.farmed)).toEqual(nonZeroEntries(plain.totalQuantities));
      expect(plan.totals.cost).toBeCloseTo(plain.totalTime, 9);
      expect(plan.totals.produced).toBe(plain.totalShardsProduced);
    }
  });

  it.each([
    ["net-positive", "C2"],
    ["net-negative", "C1"],
  ])("plans recipe loops like the standard tree — %s", async (_, secondInput) => {
    const overrides = await cycleOverrides(secondInput);
    const ctx = await contextFor(CYCLE_PARAMS, overrides);
    for (const quantity of [1, 100, 1001]) {
      const target = { shard: "C1", quantity };
      const plan = planTargets(ctx, [target], new Map());
      expect(serializeTree(projectTree(plan, ctx, 0)), `C1 x${quantity}`).toEqual(serializeTree(standard(ctx, target).tree!));
      expect(plan.nodes.get("C1")!.method).toBe("cycle");
    }

    // With half the materials owned, everything still adds up.
    const target = { shard: "C1", quantity: 100 };
    const half = new Map([...standard(ctx, target).totalQuantities].map(([shard, quantity]): [string, number] => [shard, Math.floor(quantity / 2)]));
    const plan = planTargets(ctx, [target], half);
    expect(plan.totals.cost).toBeLessThan(standard(ctx, target).totalTime);
    expectTreesMatchTotals("C1 x100, half owned", plan, ctx);
  });

  /**
   * Where today's inventory planner uses no alternative recipe (the substitution-only
   * goldens in invCalculationService.test.ts: half the materials owned), Stage A gives the
   * same tree, split arrays included.
   */
  it("projects today's inventory trees for the substitution-only goldens", async () => {
    const golden = makeParams({
      hunterFortune: 300,
      frogBonus: true,
      newtLevel: 10,
      salamanderLevel: 10,
      lizardKingLevel: 10,
      leviathanLevel: 10,
      crocodileLevel: 10,
    });
    const cases: [CalculationParams, RecipeOverride[], Target][] = [
      [golden, [], { shard: "R94", quantity: 5 }],
      [golden, [], { shard: "C67", quantity: 40 }],
      [golden, [], { shard: "U57", quantity: 12 }],
      [CYCLE_PARAMS, await cycleOverrides("C2"), { shard: "C1", quantity: 100 }],
      [CYCLE_PARAMS, await cycleOverrides("C1"), { shard: "C1", quantity: 100 }],
    ];
    for (const [params, overrides, target] of cases) {
      const ctx = await contextFor(params, overrides);
      const half = new Map(
        [...standard(ctx, target).totalQuantities]
          .filter(([, quantity]) => quantity > 1)
          .map(([shard, quantity]): [string, number] => [shard, Math.floor(quantity / 2)]),
      );
      const today = await InvCalculationService.getInstance().calculateOptimalPath(target.shard, target.quantity, params, new Map(half), overrides);
      const plan = planTargets(ctx, [target], half);
      expect(serializeTree(projectTree(plan, ctx, 0)), target.shard).toEqual(serializeTree(today.tree!));
      expect(plan.totals.cost).toBeCloseTo(today.totalTime, 9);
      expect([...plan.totals.leftover].filter(([, left]) => left > 0)).toEqual(
        [...today.remainingInventory!].filter(([, left]) => left > 0).sort(([a], [b]) => (a < b ? -1 : 1)),
      );
    }
  });

  it("shares one inventory between targets and splits the totals into whole per-target shares", async () => {
    const ctx = await contextFor(MAXED);
    const targets = [
      { shard: "L18", quantity: 24 },
      { shard: "L42", quantity: 24 },
    ];
    const materials = sumMaps(targets.map((target) => standard(ctx, target).totalQuantities));
    const inventory = new Map([...materials].map(([shard, quantity]): [string, number] => [shard, Math.floor(quantity * 0.4)]));
    const plan = planTargets(ctx, targets, inventory);

    for (const [shard, owned] of inventory) {
      const used = plan.totals.usedFromInventory.get(shard) ?? 0;
      expect(used, shard).toBeLessThanOrEqual(owned);
      expect(used + plan.totals.leftover.get(shard)!, shard).toBe(owned);
    }
    expect(nonZeroEntries(sumMaps(plan.perTarget.map((t) => t.usedFromInventory)))).toEqual(nonZeroEntries(plan.totals.usedFromInventory));
    expect(nonZeroEntries(sumMaps(plan.perTarget.map((t) => t.farmed)))).toEqual(nonZeroEntries(plan.totals.farmed));
    expect(plan.perTarget.reduce((sum, t) => sum + t.crafts, 0)).toBe(plan.totals.crafts);
    expect(plan.perTarget.reduce((sum, t) => sum + t.cost, 0)).toBeCloseTo(plan.totals.cost, 9);
    expectTreesMatchTotals("L18 + L42", plan, ctx);
  });

  it("projects trees that add up to each target's totals on seeded profiles, one target and three", async () => {
    const ctx = await contextFor(MAXED);
    const fused = Object.keys(ctx.data.shards)
      .sort()
      .filter((shard) => ctx.choices.get(shard)?.recipe);
    const cases = randomCases(ctx.data, fused, 24, 4242);
    cases.forEach((c, k) => {
      const one = [{ shard: c.target, quantity: c.quantity }];
      expectTreesMatchTotals(`seed ${c.seed}`, planTargets(ctx, one, c.profile.inventory), ctx);
      const three = [...one, ...cases.slice(k + 1, k + 3).map((other) => ({ shard: other.target, quantity: other.quantity }))];
      expectTreesMatchTotals(`seed ${c.seed}, ${three.length} targets`, planTargets(ctx, three, c.profile.inventory), ctx);
    });
  });

  it("doesn't take owned shards that would save no craft", async () => {
    const ctx = await contextFor(MAXED);
    // A shard crafted 2 at a time: 2 needed is one craft whether or not 1 is owned.
    const shard = Object.keys(ctx.data.shards)
      .sort()
      .find((id) => {
        const recipe = ctx.choices.get(id)?.recipe;
        return recipe && !recipe.isReptile && recipe.outputQuantity === 2;
      })!;
    const one = planTargets(ctx, [{ shard, quantity: 2 }], new Map([[shard, 1]]));
    expect(one.totals.usedFromInventory.get(shard) ?? 0, shard).toBe(0);
    expect(one.totals.leftover.get(shard)).toBe(1);
    expect(one.totals.crafts).toBe(planTargets(ctx, [{ shard, quantity: 2 }], new Map()).totals.crafts);

    const two = planTargets(ctx, [{ shard, quantity: 2 }], new Map([[shard, 2]]));
    expect(two.totals.usedFromInventory.get(shard)).toBe(2);
    expect(two.totals.cost).toBe(0);
  });

  it("leaves owned copies of a target alone when they don't count, and disabled shards always", async () => {
    const ctx = await contextFor(MAXED);
    const target = { shard: "R94", quantity: 5 };
    const owned = new Map([["R94", 5]]);
    expect(planTargets(ctx, [target], owned).totals.cost).toBe(0);
    const notCounted = planTargets(ctx, [target], owned, { countOwnedTargets: false });
    expect(notCounted.totals.usedFromInventory.size).toBe(0);
    expect(notCounted.totals.cost).toBeCloseTo(standard(ctx, target).totalTime, 9);
    const disabled = planTargets(ctx, [target], owned, { disabled: new Set(["R94"]) });
    expect(disabled.totals.usedFromInventory.size).toBe(0);
    expect(disabled.totals.leftover.get("R94")).toBe(5);
  });

  it("plans nothing for an unknown shard or a zero quantity", async () => {
    const ctx = await contextFor(MAXED);
    const plan = planTargets(
      ctx,
      [
        { shard: "not-a-shard", quantity: 3 },
        { shard: "R94", quantity: 0 },
      ],
      new Map([["C1", 4]]),
    );
    expect(plan.nodes.size).toBe(0);
    expect(plan.totals.cost).toBe(0);
    expect([...plan.totals.leftover]).toEqual([["C1", 4]]);
    expect(projectTree(plan, ctx, 0)).toEqual({ shard: "not-a-shard", method: "direct", quantity: 0 });
  });

  it("gives byte-identical plans for the same input", async () => {
    const ctx = await contextFor(MAXED);
    const [c] = randomCases(ctx.data, ["L18", "L42", "R94"], 1, 99);
    const targets = [
      { shard: "L42", quantity: 24 },
      { shard: c.target, quantity: c.quantity },
    ];
    const json = (plan: Plan) => JSON.stringify(plan, (_, value: unknown) => (value instanceof Map ? [...value] : value instanceof Set ? [...value] : value));
    const first = json(planTargets(ctx, targets, c.profile.inventory));
    planTargets(ctx, [{ shard: "C67", quantity: 40 }], new Map([["C1", 10]]));
    expect(json(planTargets(ctx, targets, c.profile.inventory))).toBe(first);
    const fresh = await (async () => {
      const { choices } = computeMinCosts(ctx.data, ctx.params);
      return { data: ctx.data, params: ctx.params, choices, cycleNodes: findCycleNodesIfNeeded(choices, ctx.params, []) };
    })();
    expect(json(planTargets(fresh, targets, c.profile.inventory))).toBe(first);
  });
});
