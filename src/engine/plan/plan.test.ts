import { describe, expect, it } from "vitest";
import { CalculationService } from "../../services/calculationService";
import { InvCalculationService } from "../../services/invCalculationService";
import { computeMinCosts, findCycleNodesIfNeeded } from "../../services/minCostSolver";
import { calculatePath, collectTreeStats } from "../../services/recipeTree";
import { makeParams, serializeTree } from "../../test/fixtures";
import { maxedAttributes, nonZeroEntries, randomCases, sumMaps } from "../../test/inventoryProfiles";
import { computeFreelyUsableShards } from "../../utilities";
import type { CalculationParams, InventoryRecipeTree, RecipeOverride } from "../../types/types";
import { BAZAAR_SALE_TAX, LedgerBuilder, keepValues, largestRemainder, planTargets, projectTree, type Plan, type PlanContext, type Target } from "./index";
import { repriceContext } from "./reprice";

/*
 * Unit tests for the planner (Stage A and Stage B). The acceptance properties (parity on every shard,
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
      const { minCosts, choices } = computeMinCosts(data, params, overrides);
      return { data, params, overrides, minCosts, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, overrides) };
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
      expect(plan.nodes.get("C1")!.segments[0].method).toBe("cycle");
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
      const { minCosts, choices } = computeMinCosts(ctx.data, ctx.params);
      return { data: ctx.data, params: ctx.params, overrides: [], minCosts, choices, cycleNodes: findCycleNodesIfNeeded(choices, ctx.params, []) };
    })();
    expect(json(planTargets(fresh, targets, c.profile.inventory))).toBe(first);
  });
});

/** Every node of every projected tree is a whole, positive quantity (or an empty "nothing needed" leaf). */
const fractionalNodes = (tree: InventoryRecipeTree): string[] => {
  if (Array.isArray(tree)) return tree.flatMap(fractionalNodes);
  const bad = Number.isInteger(tree.quantity) ? [] : [`${tree.shard} ${tree.method} ${tree.quantity}`];
  if (tree.method === "recipe") return [...bad, ...tree.inputs.flatMap(fractionalNodes)];
  if (tree.method === "cycle") return [...bad, ...[tree.inputRecipe, ...tree.cycleInputs].flatMap(fractionalNodes)];
  return bad;
};

describe("keepValues", () => {
  const minCosts = new Map([
    ["A", 2],
    ["B", 8],
    ["C", Infinity],
  ]);
  it("values a spare shard at a share of its min cost in time mode, nothing once its line is maxed", () => {
    const value = keepValues({ minCosts, freelyUsable: new Set(["B"]), share: 0.25, coinMode: false });
    expect([value("A"), value("B"), value("C")]).toEqual([0.5, 0, 0]);
  });
  it("values it at its instant-sell price after tax in coin mode, the share of its min cost if the Bazaar doesn't list it", () => {
    const value = keepValues({ minCosts, freelyUsable: new Set(), share: 0.25, coinMode: true, sellPrices: { A: 1000 } });
    expect(value("A")).toBeCloseTo(1000 * (1 - BAZAAR_SALE_TAX), 9);
    expect(value("B")).toBe(2);
  });
});

describe("repriceContext", () => {
  it("reaches the same min costs as a full solve with the owned shards priced at their value", async () => {
    const ctx = await contextFor(MAXED);
    const ids = Object.keys(ctx.data.shards).sort();
    for (const priced of [
      new Map([
        ["C1", 0],
        ["C7", 0],
      ]),
      new Map(ids.filter((_, i) => i % 3 === 0).map((shard): [string, number] => [shard, 0.25 * ctx.minCosts.get(shard)!])),
    ]) {
      const fast = repriceContext(ctx, priced);
      const shards = { ...ctx.data.shards };
      for (const [shard, value] of priced) if (value < ctx.minCosts.get(shard)!) shards[shard] = { ...shards[shard], rate: value > 0 ? 1 / value : Infinity };
      const full = computeMinCosts({ recipes: ctx.data.recipes, shards }, ctx.params);
      for (const shard of ids) {
        const expected = full.minCosts.get(shard)!;
        expect(Math.abs(fast.minCosts.get(shard)! - expected), shard).toBeLessThanOrEqual(1e-9 * Math.max(1, expected));
      }
    }
  });
});

describe("planTargets — Stage B (owned shards have a keep value)", () => {
  const nothingKept = () => 0;

  it("crafts a farmed shard from owned inputs when that is cheaper (B2)", async () => {
    const ctx = await contextFor(MAXED);
    const target = { shard: "C10", quantity: 10 };
    const plan = planTargets(
      ctx,
      [target],
      new Map([
        ["C1", 10_000],
        ["C7", 10_000],
      ]),
      { keepValue: nothingKept },
    );
    expect(plan.stage).toBe("repriced");
    expect(plan.totals.farmed.size).toBe(0);
    expect(plan.totals.crafts).toBe(10);
    expect(serializeTree(projectTree(plan, ctx, 0))[0]).toMatch(/^C10 recipe qty=10 crafts=10 \[C1\+C7 x1\]/);
  });

  it("splits a node when the owned inputs run out: owned-input recipe first, the standard one for the rest", async () => {
    // Bramble (U1) = Rat (U91) + Glacite Walker (R6) by default, or Field Mouse (U10) + Glacite Walker.
    const golden = makeParams({
      hunterFortune: 300,
      frogBonus: true,
      newtLevel: 10,
      salamanderLevel: 10,
      lizardKingLevel: 10,
      leviathanLevel: 10,
      crocodileLevel: 10,
    });
    const ctx = await contextFor(golden);
    const inventory = new Map([
      ["R6", 10_000],
      ["U91", 50],
      ["U10", 2_000],
    ]);
    const plan = planTargets(ctx, [{ shard: "U1", quantity: 1000 }], inventory, { keepValue: nothingKept });
    const node = plan.nodes.get("U1")!;
    expect(node.segments.map(({ recipe, crafts, reason }) => `${recipe!.inputs.join("+")} ${crafts} ${reason}`)).toEqual([
      "U10+R6 400 inventory",
      "U91+R6 100 default",
    ]);
    expect([...plan.totals.usedFromInventory]).toEqual([
      ["R6", 2500],
      ["U10", 2000],
      ["U91", 50],
    ]);
    expect([...plan.totals.farmed]).toEqual([["U91", 450]]);
    const tree = projectTree(plan, ctx, 0);
    expect(fractionalNodes(tree)).toEqual([]);
    expect(serializeTree(tree)[0]).toBe("split:");
    expectTreesMatchTotals("Bramble", plan, ctx);
  });

  it("doesn't spend an owned shard worth more kept than it saves (B1)", async () => {
    const ctx = await contextFor(MAXED);
    const value = keepValues({ minCosts: ctx.minCosts, freelyUsable: new Set(), share: 0.25, coinMode: false });
    const plan = planTargets(ctx, [{ shard: "R91", quantity: 48 }], new Map([["L35", 80]]), { keepValue: value });
    expect(plan.totals.usedFromInventory.size).toBe(0);
    expect(plan.totals.objective).toBeCloseTo(planTargets(ctx, [{ shard: "R91", quantity: 48 }], new Map()).totals.cost, 9);
  });

  it("chooses by cost + keep value, never above ignoring the inventory, with trees that add up", async () => {
    const ctx = await contextFor(MAXED);
    const rates = CalculationService.getInstance().getDefaultRates();
    const fused = Object.keys(ctx.data.shards)
      .sort()
      .filter((shard) => ctx.choices.get(shard)?.recipe);
    const cases = randomCases(ctx.data, fused, 16, 8080);
    cases.forEach((c, k) => {
      const freelyUsable = computeFreelyUsableShards(
        ctx.data,
        c.profile.attributes,
        (id) => (rates[id] ?? 0) > 0,
        (id) => ctx.minCosts.get(id) ?? Infinity,
      );
      const value = keepValues({ minCosts: ctx.minCosts, freelyUsable, share: 0.25, coinMode: false });
      const targets = [
        { shard: c.target, quantity: c.quantity },
        ...cases.slice(k + 1, k + 2).map((other) => ({ shard: other.target, quantity: other.quantity })),
      ];
      const plan = planTargets(ctx, targets, c.profile.inventory, { keepValue: value });
      const label = `seed ${c.seed}`;
      // The objective is the cost plus what the inventory used was worth (targets' own copies at 0).
      const own = new Set(targets.map((target) => target.shard));
      const worth = [...plan.totals.usedFromInventory].reduce((sum, [shard, used]) => sum + (own.has(shard) ? 0 : value(shard)) * used, 0);
      expect(plan.totals.objective, label).toBeCloseTo(plan.totals.cost + worth, 6);
      const ignoring = planTargets(ctx, targets, new Map());
      expect(plan.totals.objective, label).toBeLessThanOrEqual(ignoring.totals.cost * (1 + 1e-9));
      const stageA = planTargets(ctx, targets, c.profile.inventory, { keepValue: value, allowRecipeChanges: false });
      expect(plan.totals.objective, label).toBeLessThanOrEqual(stageA.totals.objective * (1 + 1e-9));
      expectTreesMatchTotals(label, plan, ctx);
      plan.targets.forEach((_, t) => expect(fractionalNodes(projectTree(plan, ctx, t)), `${label} #${t}`).toEqual([]));
    });
  });

  it("gives byte-identical plans for the same input", async () => {
    const ctx = await contextFor(MAXED);
    const [c] = randomCases(ctx.data, ["L18", "L42", "R94"], 1, 4321);
    const value = keepValues({
      minCosts: ctx.minCosts,
      freelyUsable: maxedAttributes(ctx.data).size > 0 ? new Set(["C1", "C7"]) : new Set(),
      share: 0.25,
      coinMode: false,
    });
    const targets = [
      { shard: "L42", quantity: 24 },
      { shard: c.target, quantity: c.quantity },
    ];
    const json = (plan: Plan) => JSON.stringify(plan, (_, v: unknown) => (v instanceof Map ? [...v] : v));
    const first = json(planTargets(ctx, targets, c.profile.inventory, { keepValue: value }));
    expect(json(planTargets(ctx, targets, c.profile.inventory, { keepValue: value }))).toBe(first);
  });
});
