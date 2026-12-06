import loadHighs from "highs";
import { calculateMultipliers, getDirectCost, getEffectiveOutputQuantity } from "../services/fusionMath";
import type { PlanContext, ShardId, Target } from "../engine/plan";
import type { Recipe } from "../types/types";

/**
 * The optimality oracle for inventory plans (calculator-audit §2.6 Stage C), tests only.
 *
 * The planning problem as a linear program over the whole recipe graph:
 *   x_r ≥ 0 crafts of recipe r, f_s ≥ 0 farmed/bought, 0 ≤ u_s ≤ owned_s taken from the inventory
 *   for every shard s:  u_s + f_s + Σ_{r makes s} out_r·x_r − Σ_{r uses s} fuse_s·x_r ≥ demand_s
 *   minimise            Σ cost_s·f_s + penalty·Σ x_r + Σ λ_s·u_s
 * Any whole-number solution is a real plan (surplus allowed), and a plan's objective is
 * the same sum, so the LP optimum is a lower bound on every plan and the integer optimum
 * the best plan there is.
 *
 * Column generation keeps the LP small: start from the standard choices (plus whatever
 * the plan under test used), solve, price all ~131k recipes against the row duals (the
 * shard values y: reduced cost = penalty + Σ fuse·y_in − out·y_out) and add the negative
 * ones, until none is left. The integer solve then runs on the generated columns: a
 * whole-number plan at least as good as any plan using only those recipes (the plan
 * under test included, when its recipes are seeded).
 */

type Highs = Awaited<ReturnType<typeof loadHighs>>;
let highsPromise: Promise<Highs> | null = null;
const highs = () => (highsPromise ??= loadHighs());

export interface OracleResult {
  /** LP optimum: a lower bound on any plan's objective. */
  lp: number;
  /** Integer optimum over the generated recipes: an achievable plan. */
  integer: number;
  /** Column-generation rounds and recipes in the final LP. */
  rounds: number;
  columns: number;
}

export interface OracleInput {
  ctx: PlanContext;
  targets: readonly Target[];
  inventory: ReadonlyMap<ShardId, number>;
  /** λ per shard, as the plan prices it (owned copies of a target at 0). */
  keepValue: (shard: ShardId) => number;
  /** Recipes to start with besides the standard choices (e.g. the plan's own segments). */
  seedRecipes?: Iterable<Recipe>;
}

const fmt = (value: number) => (Number.isInteger(value) ? String(value) : value.toPrecision(15));

export const solvePlanOracle = async ({ ctx, targets, inventory, keepValue, seedRecipes = [] }: OracleInput): Promise<OracleResult> => {
  if (ctx.overrides.length > 0) throw new Error("oracle: recipe overrides are not modelled");
  const solver = await highs();
  const { data, params } = ctx;
  const { crocodileMultiplier, craftPenalty } = calculateMultipliers(params);
  const shards = Object.keys(data.shards).sort();
  const demand = new Map<ShardId, number>();
  for (const { shard, quantity } of targets) if (data.shards[shard] && quantity > 0) demand.set(shard, (demand.get(shard) ?? 0) + quantity);
  const farmCost = new Map(shards.map((shard) => [shard, getDirectCost(data.shards[shard], params.rateAsCoinValue)]));
  const owned = (shard: ShardId) => inventory.get(shard) ?? 0;

  /** All recipes with their net coefficient per shard. */
  const allRecipes: { recipe: Recipe; output: ShardId; terms: Map<ShardId, number> }[] = [];
  const indexOf = new Map<Recipe, number>();
  for (const output of Object.keys(data.recipes).sort()) {
    for (const recipe of data.recipes[output]) {
      const terms = new Map<ShardId, number>([[output, getEffectiveOutputQuantity(recipe, crocodileMultiplier)]]);
      for (const input of recipe.inputs) terms.set(input, (terms.get(input) ?? 0) - data.shards[input].fuse_amount);
      indexOf.set(recipe, allRecipes.length);
      allRecipes.push({ recipe, output, terms });
    }
  }

  const columns = new Set<number>();
  for (const shard of shards) {
    const recipe = ctx.choices.get(shard)?.recipe;
    if (recipe) columns.add(indexOf.get(recipe)!);
  }
  for (const recipe of seedRecipes) {
    const index = indexOf.get(recipe);
    if (index !== undefined) columns.add(index);
  }

  const buildModel = (integer: boolean): { text: string; rows: ShardId[] } => {
    const rowTerms = new Map<ShardId, string[]>();
    const addTerm = (shard: ShardId, coefficient: number, variable: string) => {
      if (coefficient === 0) return;
      let terms = rowTerms.get(shard);
      if (!terms) rowTerms.set(shard, (terms = []));
      terms.push(`${coefficient < 0 ? "-" : "+"} ${fmt(Math.abs(coefficient))} ${variable}`);
    };
    const objective: string[] = [];
    const bounds: string[] = [];
    const generals: string[] = [];
    for (const shard of shards) {
      const cost = farmCost.get(shard)!;
      if (Number.isFinite(cost)) {
        objective.push(`+ ${fmt(cost)} f_${shard}`);
        addTerm(shard, 1, `f_${shard}`);
        generals.push(`f_${shard}`);
      }
      if (owned(shard) > 0) {
        objective.push(`+ ${fmt(keepValue(shard))} u_${shard}`);
        addTerm(shard, 1, `u_${shard}`);
        bounds.push(` 0 <= u_${shard} <= ${owned(shard)}`);
        generals.push(`u_${shard}`);
      }
    }
    for (const r of [...columns].sort((a, b) => a - b)) {
      objective.push(`+ ${fmt(craftPenalty)} x_${r}`);
      for (const [shard, coefficient] of allRecipes[r].terms) addTerm(shard, coefficient, `x_${r}`);
      generals.push(`x_${r}`);
    }
    const rows = shards.filter((shard) => rowTerms.has(shard));
    const constraints = rows.map((shard) => ` r_${shard}: ${rowTerms.get(shard)!.join(" ")} >= ${fmt(demand.get(shard) ?? 0)}`);
    const text = [
      "Minimize",
      ` obj: ${objective.join(" ") || "0 f_none"}`,
      "Subject To",
      ...constraints,
      "Bounds",
      ...bounds,
      ...(integer ? ["General", ` ${generals.join(" ")}`] : []),
      "End",
    ].join("\n");
    return { text, rows };
  };

  let rounds = 0;
  let lp = Infinity;
  for (; rounds < 50; rounds++) {
    // The solver blocks the thread; let the test runner breathe between solves.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { text, rows } = buildModel(false);
    const result = solver.solve(text, { output_flag: false });
    if (result.Status !== "Optimal") throw new Error(`oracle LP: ${result.Status}`);
    lp = result.ObjectiveValue;
    const value = new Map<ShardId, number>();
    rows.forEach((shard, i) => value.set(shard, Math.abs((result.Rows[i] as { Dual: number }).Dual)));
    // Price every recipe against the shard values; shards without a row can't be had at all.
    const candidates: { r: number; reduced: number }[] = [];
    allRecipes.forEach(({ terms }, r) => {
      if (columns.has(r)) return;
      let reduced = craftPenalty;
      for (const [shard, coefficient] of terms) {
        const y = value.get(shard);
        if (y === undefined) {
          if (coefficient < 0) return;
          continue;
        }
        reduced -= coefficient * y;
      }
      if (reduced < -1e-9 * Math.max(1, Math.abs(lp))) candidates.push({ r, reduced });
    });
    if (candidates.length === 0) break;
    candidates.sort((a, b) => a.reduced - b.reduced || a.r - b.r);
    for (const { r } of candidates.slice(0, 1000)) columns.add(r);
  }

  await new Promise((resolve) => setTimeout(resolve, 0));
  const mip = solver.solve(buildModel(true).text, { output_flag: false, mip_rel_gap: 1e-6 });
  if (mip.Status !== "Optimal") throw new Error(`oracle MIP: ${mip.Status}`);
  return { lp, integer: mip.ObjectiveValue, rounds, columns: columns.size };
};
