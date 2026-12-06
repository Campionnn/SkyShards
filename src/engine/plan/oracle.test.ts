import { describe, expect, it } from "vitest";
import { CalculationService } from "../../services/calculationService";
import { computeMinCosts, findCycleNodesIfNeeded } from "../../services/minCostSolver";
import { computeFreelyUsableShards } from "../../utilities";
import { coinValueRates, makeParams } from "../../test/fixtures";
import { randomCases } from "../../test/inventoryProfiles";
import { solvePlanOracle } from "../../test/planOracle";
import type { CalculationParams, Recipe } from "../../types/types";
import { keepValues, planTargets, type Plan, type PlanContext } from "./index";

/*
 * The plan against the LP/MIP oracle (calculator-audit §2.6 Stage C, src/test/planOracle.ts):
 * the LP optimum is a lower bound on every plan's objective, and the MIP over the generated
 * recipes is the best whole-number plan the oracle finds. Each solve takes 1–4 s, so the
 * suite runs a few seeded cases; `ORACLE_CASES=25 pnpm exec vitest run src/engine/plan/oracle.test.ts`
 * measures the gap distribution on more (it prints p50/p95/max and the worst cases).
 *
 * Stage B is a heuristic. Measured on 25 seeded cases per mode (2026-12-05): the gap to the
 * best whole-number plan is 0 % at the median in both modes, but the tail is long (time p95
 * 97 %, coin p95 44 %). Two shapes: a shard made from "a common input + any of many owned
 * shards" (E28 = C34/C58/U34/… + E-shards, C39 = C36 + C3/C5/C13/…), where the optimum
 * spreads over dozens of recipes while Stage B uses one owned-input recipe per node and the
 * standard way for the rest; and deep chains of owned-input recipes (L35 via U79 via C40).
 * An experiment offering each node up to 8 / 32 more owned-input recipes cut time p95 to
 * 35 % / 11 % but slowed planning ~2× and moved goldens; the audit's target (p95 < 1 %)
 * needs Stage C. Until then the suite asserts the oracle's soundness and that most plans
 * are optimal (median gap ≤ 1 %).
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
const COIN = makeParams({ rateAsCoinValue: true, customRates: coinValueRates(), craftPenalty: 1000 });

/** Seeded cases per mode; ORACLE_CASES overrides it for a measurement run. */
const CASES = Number(process.env.ORACLE_CASES ?? 4);

const contextFor = async (params: CalculationParams): Promise<PlanContext> => {
  const data = await CalculationService.getInstance().parseData(params);
  const { minCosts, choices } = computeMinCosts(data, params);
  return { data, params, overrides: [], minCosts, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, []) };
};

const planRecipes = (plan: Plan): Recipe[] =>
  [...plan.nodes.values()].flatMap((node) => node.segments.flatMap((segment) => (segment.recipe ? [segment.recipe] : [])));

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
};

const pct = (value: number) => `${(value * 100).toFixed(2)} %`;

describe("plan vs the LP/MIP oracle", () => {
  it("prices a target at its min cost with nothing owned", { timeout: 30_000 }, async () => {
    const ctx = await contextFor(MAXED);
    const target = { shard: "L42", quantity: 24 };
    const plan = planTargets(ctx, [target], new Map());
    const oracle = await solvePlanOracle({ ctx, targets: [target], inventory: new Map(), keepValue: () => 0 });
    // The LP crafts fractionally, at exactly the min cost per shard; whole crafts cost a little more.
    expect(oracle.lp).toBeCloseTo(24 * ctx.minCosts.get("L42")!, 6);
    expect(oracle.lp).toBeLessThanOrEqual(plan.totals.objective);
    expect(oracle.integer).toBeLessThanOrEqual(plan.totals.objective * (1 + 1e-9));
  });

  for (const [mode, params] of [
    ["time", MAXED],
    ["coin", COIN],
  ] as const) {
    it(`stays within the oracle's bounds on seeded profiles — ${mode}`, { timeout: 30_000 + CASES * 6_000 }, async () => {
      const ctx = await contextFor(params);
      const rates = CalculationService.getInstance().getDefaultRates();
      const fused = Object.keys(ctx.data.shards)
        .sort()
        .filter((shard) => ctx.choices.get(shard)?.recipe);
      const gaps: { label: string; vsInteger: number; vsLp: number }[] = [];
      for (const c of randomCases(ctx.data, fused, CASES, 2468)) {
        const freelyUsable = computeFreelyUsableShards(
          ctx.data,
          c.profile.attributes,
          (id) => (rates[id] ?? 0) > 0,
          (id) => ctx.minCosts.get(id) ?? Infinity,
        );
        const value = keepValues({ minCosts: ctx.minCosts, freelyUsable, share: 0.25, coinMode: params.rateAsCoinValue, sellPrices: params.customRates });
        const targets = [{ shard: c.target, quantity: c.quantity }];
        const plan = planTargets(ctx, targets, c.profile.inventory, { keepValue: value });
        // As the plan prices it: owned copies of the target are worth nothing kept.
        const keepValue = (shard: string) => (shard === c.target ? 0 : value(shard));
        const oracle = await solvePlanOracle({ ctx, targets, inventory: c.profile.inventory, keepValue, seedRecipes: planRecipes(plan) });
        const label = `seed ${c.seed}: ${c.target} x${c.quantity}`;
        const objective = plan.totals.objective;
        // Soundness: the LP bounds every plan; the oracle's whole-number plan, seeded with this plan's recipes, is at least as good.
        expect(oracle.lp, label).toBeLessThanOrEqual(objective * (1 + 1e-9) + 1e-9);
        expect(oracle.integer, label).toBeLessThanOrEqual(objective * (1 + 1e-6) + 1e-9);
        const gap = (bound: number) => (objective > 1e-12 ? Math.max(0, objective - bound) / objective : 0);
        gaps.push({ label, vsInteger: gap(oracle.integer), vsLp: gap(oracle.lp) });
      }
      const vsInteger = gaps.map((gap) => gap.vsInteger);
      console.log(
        `  ${mode}, ${gaps.length} cases: gap to the best whole-number plan p50 ${pct(percentile(vsInteger, 0.5))} p95 ${pct(percentile(vsInteger, 0.95))} max ${pct(Math.max(...vsInteger))}\n` +
          gaps
            .sort((a, b) => b.vsInteger - a.vsInteger)
            .slice(0, 4)
            .map((gap) => `    ${gap.label}: ${pct(gap.vsInteger)} (LP bound ${pct(gap.vsLp)})`)
            .join("\n"),
      );
      expect(percentile(vsInteger, 0.5), "median gap").toBeLessThanOrEqual(0.01);
    });
  }
});
