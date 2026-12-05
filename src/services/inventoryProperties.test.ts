import { describe, expect, it } from "vitest";
import { DEFAULT_KEEP_VALUE_SHARE, keepValues, planTargets, projectTree, type PlanTotals as EngineTotals } from "../engine/plan";
import { CalculationService } from "./calculationService";
import { calculateMultipliers, craftsForQuantity, getEffectiveOutputQuantity } from "./fusionMath";
import { computeMinCosts, findCycleNodesIfNeeded } from "./minCostSolver";
import { calculatePath } from "./recipeTree";
import { computeFreelyUsableShards } from "../utilities";
import { coinValueRates, makeParams, serializeTree } from "../test/fixtures";
import {
  addTo,
  attributeCap,
  maxedAttributes,
  nonZeroEntries,
  randomCases,
  seededRandom,
  sumMaps,
  sumValues,
  type InventoryCase,
} from "../test/inventoryProfiles";
import type { CalculationParams, CalculationResult, Data, RecipeChoice, RecipeOverride, RecipeTree } from "../types/types";

/**
 * Inventory property suite (PLAN P1.5; research/revamp-audit/calculator-audit.md §2.6,
 * "Validation"): what any inventory planner must guarantee, for one target or many.
 *
 * Everything goes through the adapter below. It was written (P1.5) against today's
 * InventoryPlanner and now runs engine v2's planner (P3.2 Stage A, P3.5 Stage B); a later stage only
 * replaces the adapter's body and must pass this file.
 *
 * `it.fails` marks a documented bug (audit §2.5 B-ids) the current planner still has:
 * the property is right, the planner breaks it. Flip it to `it` in the change that fixes
 * the bug, never for anything else. An `it.fails` test also "passes" when it throws for an
 * unrelated reason, so each bug has a concrete anchor case whose setup a plain `it` in
 * "anchors" checks, and every it.fails was checked to fail on its own assertion.
 * Stage A fixed M2/E3 (multi-target double counting) and B7 (headline figures), and the B1
 * value guard and B5/B6 monotonicity, which today's recipe-change heuristics broke; Stage B
 * (keep values, re-solved choices) fixed B1's objective monotonicity and B2. None is left.
 *
 * Exact numbers live in the goldens (invCalculationService.test.ts and
 * calculationService.test.ts); this file only asserts relations (=, ≤, sums), so it
 * survives data updates. Random cases come from fixed seeds (src/test/inventoryProfiles.ts).
 */

/* ── Adapter: the only part a new planner replaces ────────────────────────────────── */

/** One shard to make. */
interface Target {
  shard: string;
  quantity: number;
}

/** How the inventory may be used (P3: `InventoryPolicy`). */
interface PlanPolicy {
  /** Attribute progress (shard → fused). Owned shards whose whole fusion line is maxed are "freely usable": worth nothing kept. */
  ownedAttributes?: Map<string, number>;
  /** "Don't use" shards (the inventory's eye toggle): never taken, left untouched in `leftover`. */
  disabled?: ReadonlySet<string>;
  /** false: substitution only (Stage A), no recipe changes for owned shards. */
  allowRecipeChanges?: boolean;
}

/** The figures the calculator shows for a plan, or for one target of it. */
interface PlanTotals {
  /** Farming/buying plus craft penalties, in hours (time mode) or coins. Shards taken from the inventory cost nothing here. */
  cost: number;
  crafts: number;
  /** Shards still to farm or buy ("Materials Needed"). */
  materials: ReadonlyMap<string, number>;
  /** Shards taken from the inventory, read off the plan itself (not off the ledger). */
  used: ReadonlyMap<string, number>;
  /** The "produced" headline. */
  produced: number;
  /** The per-shard headline ("time per shard" / "cost per shard"). */
  perShard: number;
}

interface PlanOutcome extends PlanTotals {
  /** The inventory after the plan, per owned shard (the ledger); disabled shards included, untouched. */
  leftover: ReadonlyMap<string, number>;
  /** What the plan is chosen by: cost + the keep value of everything taken from the inventory. */
  objective: number;
  /** One entry per target, in the order given. */
  perTarget: readonly PlanTotals[];
  /** Everything the plan decided, serialised deterministically (Map order kept), for "same input → same output". */
  fingerprint: string;
}

interface PlanContext {
  readonly data: Data;
  readonly params: CalculationParams;
  /** Cost of one shard with nothing owned (computeMinCosts). */
  minCost(shard: string): number;
  /** λ, the value of keeping one owned unit under `policy` (decision D5): 0 when its fusion line is maxed. */
  keepValue(shard: string, policy?: PlanPolicy): number;
  plan(targets: readonly Target[], inventory: ReadonlyMap<string, number>, policy?: PlanPolicy): PlanOutcome;
}

/** α in time mode (owner decision D5, default 0.25); coin mode values spare shards at their instant-sell price after tax. */
const KEEP_VALUE_SHARE = DEFAULT_KEEP_VALUE_SHARE;

const NO_ATTRIBUTES = new Map<string, number>();

/**
 * Engine v2 (src/engine/plan): every target planned at once on aggregated demand and one
 * shared inventory ledger. Owned shards keep a value λ (keepValues, decision D5: α × min
 * cost in time mode, the instant-sell price after tax in coin mode, 0 once the fusion line
 * is maxed), and the plan is the best of Stage A (substitution on the standard choices),
 * Stage B (choices re-solved with owned shards at λ) and ignoring the inventory, by
 * cost + Σ λ × used. Coin mode's sell prices here are the stand-in Bazaar prices.
 * P1.5 wrote this suite against today's InventoryPlanner (commit 6df9fc9); P3.2 swapped
 * this body to Stage A, P3.5 to Stage B.
 */
const createPlanContext = async (params: CalculationParams, overrides: RecipeOverride[] = []): Promise<PlanContext> => {
  const service = CalculationService.getInstance();
  const data = await service.parseData(params);
  const { minCosts, choices } = computeMinCosts(data, params, overrides);
  const engine = { data, params, overrides, minCosts, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, overrides) };
  const rates = service.getDefaultRates();
  const minCost = (shard: string) => minCosts.get(shard) ?? Infinity;

  const values = new WeakMap<Map<string, number>, (shard: string) => number>();
  const keepValueFor = (attributes: Map<string, number>) => {
    let value = values.get(attributes);
    if (!value) {
      const freelyUsable = computeFreelyUsableShards(data, attributes, (id) => (rates[id] ?? 0) > 0, minCost);
      value = keepValues({ minCosts, freelyUsable, share: KEEP_VALUE_SHARE, coinMode: params.rateAsCoinValue, sellPrices: params.customRates });
      values.set(attributes, value);
    }
    return value;
  };

  const figures = (totals: EngineTotals): PlanTotals => ({
    cost: totals.cost,
    crafts: totals.crafts,
    materials: totals.farmed,
    used: totals.usedFromInventory,
    produced: totals.produced,
    perShard: totals.produced > 0 ? totals.cost / totals.produced : 0,
  });

  return {
    data,
    params,
    minCost,
    keepValue: (shard, { ownedAttributes = NO_ATTRIBUTES } = {}) => keepValueFor(ownedAttributes)(shard),
    plan(targets, inventory, { ownedAttributes = NO_ATTRIBUTES, disabled = new Set<string>(), allowRecipeChanges = true } = {}) {
      const plan = planTargets(engine, targets, inventory, { disabled, keepValue: keepValueFor(ownedAttributes), allowRecipeChanges });
      const trees = targets.map((_, t) => serializeTree(projectTree(plan, engine, t)));
      const fingerprint = JSON.stringify(plan, (_, value: unknown) => (value instanceof Map ? [...value] : value)) + JSON.stringify(trees);
      return { ...figures(plan.totals), objective: plan.totals.objective, leftover: plan.totals.leftover, perTarget: plan.perTarget.map(figures), fingerprint };
    },
  };
};
const planContexts = new Map<string, Promise<PlanContext>>();

/** The context for (params, overrides), built once per run: the min-cost solve takes ~50 ms. */
const planContext = (params: CalculationParams, overrides: RecipeOverride[] = []): Promise<PlanContext> => {
  const key = JSON.stringify([params, overrides]);
  let context = planContexts.get(key);
  if (!context) planContexts.set(key, (context = createPlanContext(params, overrides)));
  return context;
};

/** One-call form of the adapter. */
const planWithInventory = async (
  params: CalculationParams,
  targets: readonly Target[],
  inventory: ReadonlyMap<string, number>,
  { overrides = [], ...policy }: PlanPolicy & { overrides?: RecipeOverride[] } = {},
): Promise<PlanOutcome> => (await planContext(params, overrides)).plan(targets, inventory, policy);

/* ── Reference: today's standard path (kept by P3, pinned by calculationService.test.ts) ── */

interface Reference {
  data: Data;
  params: CalculationParams;
  choices: Map<string, RecipeChoice>;
  cycleNodes: string[][];
}

const references = new Map<string, Promise<Reference>>();

const reference = (params: CalculationParams, overrides: RecipeOverride[] = []): Promise<Reference> => {
  const key = JSON.stringify([params, overrides]);
  let ref = references.get(key);
  if (!ref) {
    ref = (async () => {
      const data = await CalculationService.getInstance().parseData(params);
      const { choices } = computeMinCosts(data, params, overrides);
      return { data, params, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, overrides) };
    })();
    references.set(key, ref);
  }
  return ref;
};

const standardPath = (ref: Reference, { shard, quantity }: Target): CalculationResult =>
  calculatePath(ref.data, shard, quantity, ref.choices, ref.cycleNodes, ref.params);

/** Shards the standard calculator fuses rather than farms, sorted. */
const fusedShards = (ref: Reference): string[] =>
  Object.keys(ref.data.shards)
    .sort()
    .filter((shard) => ref.choices.get(shard)?.recipe);

/** How often each shard is crafted (recipe or cycle node) across standard trees. */
const craftedCounts = (trees: (RecipeTree | null)[], counts = new Map<string, number>()): Map<string, number> => {
  const walk = (tree: RecipeTree) => {
    if (tree.method === "direct") return;
    addTo(counts, tree.shard, 1);
    if (tree.method === "recipe") tree.inputs.forEach(walk);
    else [tree.inputRecipe, ...tree.cycleInputs].forEach(walk);
  };
  trees.forEach((tree) => tree && walk(tree));
  return counts;
};

/** True when some shard is crafted in more than one place: the only case where aggregating demand (P3) may save crafts. */
const craftsAnIntermediateTwice = (...trees: (RecipeTree | null)[]): boolean => [...craftedCounts(trees).values()].some((count) => count > 1);

/* ── Profiles and helpers ─────────────────────────────────────────────────────────── */

/** Ironman, no bonuses, 0.8 s per fusion. */
const IRONMAN = makeParams({ craftPenalty: 0.8 });
/** Ironman with every bonus maxed, so fortune and Crocodile (reptile output ×1.2) are in play. */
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
/** Normal profile: Bazaar prices (deterministic stand-ins), 1000 coins per fusion. */
const COIN = makeParams({ rateAsCoinValue: true, customRates: coinValueRates(), craftPenalty: 1000 });
const MODES = [
  ["time", MAXED],
  ["coin", COIN],
] as const;

/** Float slack for comparing costs: costs are sums in a different order, never rounded. */
const slack = (value: number) => 1e-9 * Math.max(1, Math.abs(value));

const caseLabel = ({ seed, target, quantity }: InventoryCase) => `seed ${seed}: ${target} x${quantity}`;

/**
 * Cost plus the keep value of everything taken from the inventory (audit §2.6: `objective`),
 * as the plan prices it: owned copies of a target count towards it and are worth nothing kept.
 * src/engine/plan/plan.test.ts checks that sum against keepValue.
 */
const objective = (outcome: PlanOutcome) => outcome.objective;

/** Consecutive seeded cases as target pairs, each with the first case's profile. */
const randomPairs = (ref: Reference, count: number, baseSeed: number) => {
  const fused = fusedShards(ref);
  const cases = randomCases(ref.data, fused, count + 1, baseSeed);
  return cases.slice(0, count).map((first, k) => {
    const second = cases[k + 1];
    const targets: Target[] = [
      { shard: first.target, quantity: first.quantity },
      { shard: second.target === first.target ? fused[0] : second.target, quantity: second.quantity },
    ];
    return { label: `seed ${first.seed}: ${targets.map((t) => `${t.shard} x${t.quantity}`).join(" + ")}`, targets, profile: first.profile };
  });
};

/** Ledger conservation (property 3): used + leftover = owned, whole and non-negative; only owned, enabled shards are used. */
const expectLedgerConserved = (label: string, inventory: ReadonlyMap<string, number>, outcome: PlanOutcome, disabled: ReadonlySet<string> = new Set()) => {
  for (const [shard, quantity] of outcome.used) {
    expect(Number.isInteger(quantity) && quantity >= 0, `${label}: used ${quantity} ${shard}`).toBe(true);
    if (quantity === 0) continue;
    expect(inventory.get(shard) ?? 0, `${label}: used ${shard}, which isn't owned`).toBeGreaterThan(0);
    expect(disabled.has(shard), `${label}: used ${shard}, which is disabled`).toBe(false);
  }
  for (const shard of outcome.leftover.keys()) expect(inventory.has(shard), `${label}: ${shard} appeared in the leftover`).toBe(true);
  for (const [shard, owned] of inventory) {
    const used = outcome.used.get(shard) ?? 0;
    const left = outcome.leftover.get(shard) ?? 0;
    expect(left, `${label}: ${shard} leftover`).toBeGreaterThanOrEqual(0);
    expect(used + left, `${label}: ${shard} used ${used} + leftover ${left} vs owned`).toBe(owned);
    if (disabled.has(shard)) expect(left, `${label}: disabled ${shard} was touched`).toBe(owned);
  }
};

/**
 * Property 1: with nothing owned, a plan is the standard calculator on materials, crafts
 * and cost. They may only drop where the standard tree crafts one intermediate in two
 * branches: P3 aggregates demand per shard and rounds once (E2: 1–2 of ~150 targets).
 */
const expectStandardParity = (label: string, plan: PlanOutcome, standard: CalculationResult) => {
  expect(plan.used.size, `${label}: used`).toBe(0);
  if (craftsAnIntermediateTwice(standard.tree)) {
    expect(plan.crafts, label).toBeLessThanOrEqual(standard.craftsNeeded);
    expect(plan.cost, label).toBeLessThanOrEqual(standard.totalTime + slack(standard.totalTime));
    for (const [material, needed] of plan.materials) expect(needed, `${label}: ${material}`).toBeLessThanOrEqual(standard.totalQuantities.get(material) ?? 0);
  } else {
    expect(plan.crafts, label).toBe(standard.craftsNeeded);
    expect(nonZeroEntries(plan.materials), label).toEqual(nonZeroEntries(standard.totalQuantities));
    expect(Math.abs(plan.cost - standard.totalTime), `${label}: cost ${plan.cost} vs ${standard.totalTime}`).toBeLessThanOrEqual(slack(standard.totalTime));
  }
};

/** Same totals, compared exactly where they are integers. */
const expectSameTotals = (label: string, a: PlanOutcome, b: PlanOutcome) => {
  expect(Math.abs(a.cost - b.cost), `${label}: cost ${a.cost} vs ${b.cost}`).toBeLessThanOrEqual(slack(a.cost));
  expect(a.crafts, `${label}: crafts`).toBe(b.crafts);
  expect(nonZeroEntries(a.materials), `${label}: materials`).toEqual(nonZeroEntries(b.materials));
  expect(nonZeroEntries(a.used), `${label}: used`).toEqual(nonZeroEntries(b.used));
  expect(nonZeroEntries(a.leftover), `${label}: leftover`).toEqual(nonZeroEntries(b.leftover));
};

/* ── Anchor cases (concrete setups the bug properties below start from) ───────────── */

/** E4b: Murkbat ×48 owning 80 Queen Snake (legendary). */
const B1_ANCHOR = { target: { shard: "R91", quantity: 48 }, inventory: new Map([["L35", 80]]) };
/** E9: Hideonleaf ×10 owning 10k of each input of its C1 + C7 recipe. */
const B2_ANCHOR = {
  target: { shard: "C10", quantity: 10 },
  inventory: new Map([
    ["C1", 10_000],
    ["C7", 10_000],
  ]),
};
/** E5: Rabbit Neighbor ×5, a reptile recipe (2 × 1.2 per craft). */
const B7_ANCHOR = { shard: "R94", quantity: 5 };
/** E3: Daemon ×24 + Molthorn ×24, which share most of their materials. */
const E3_ANCHOR = [
  { shard: "L18", quantity: 24 },
  { shard: "L42", quantity: 24 },
];

/** Ids get renumbered by game updates: if one moved, re-find its case before trusting the property that uses it. */
const ANCHOR_NAMES: Record<string, string> = {
  R91: "Murkbat",
  U59: "Tewtil",
  R88: "Pangolin",
  L35: "Queen Snake",
  C10: "Hideonleaf",
  C1: "Grove",
  C7: "Phanflare",
  R94: "Rabbit Neighbor",
  L18: "Daemon",
  L42: "Molthorn",
};

/**
 * B5 anchor, found rather than hard-coded: a shard whose default recipe fuses the same
 * farmed shard X twice, with another recipe whose two inputs (Y, Z) are neither X nor the
 * shard. Owning one short of a fuse of X plus a fuse each of Y and Z, today's planner made
 * it purely from owned shards (the alternative). Owning twice as much, X covers one input
 * but not both, yet today's planner priced the default recipe as if both were covered, so
 * the alternative lost and the second X was farmed (e.g. E36 x1, E33 + E33).
 */
const findSameInputAnchor = async () => {
  const ref = await reference(MAXED);
  const ctx = await planContext(MAXED);
  const fuse = (shard: string) => ctx.data.shards[shard].fuse_amount;
  for (const shard of fusedShards(ref)) {
    const [x, other] = ref.choices.get(shard)!.recipe!.inputs;
    if (x !== other || ref.choices.get(x)?.recipe !== null || !isFinite(ctx.minCost(x)) || fuse(x) < 2) continue;
    for (const recipe of ctx.data.recipes[shard]) {
      const [y, z] = recipe.inputs;
      if (y === z || [y, z].some((input) => input === shard || input === x || !isFinite(ctx.minCost(input)))) continue;
      const small = new Map([
        [x, fuse(x) - 1],
        [y, fuse(y)],
        [z, fuse(z)],
      ]);
      return { target: { shard, quantity: 1 }, small, maxed: maxedAttributes(ctx.data) };
    }
  }
  return null;
};

/**
 * B1 anchor for Stage A, found rather than hard-coded: a target fused from a crafted
 * intermediate X whose own recipe takes two farmed shards A and B. With every attribute
 * maxed except X's, A and B are worth nothing kept while X keeps KEEP_VALUE_SHARE of its
 * min cost, more than the fusion it saves. Owning plenty of A and B, X is crafted from them
 * at fusion cost; also owning X, a planner that counts owned shards as free takes X.
 */
const findValueAnchor = async () => {
  const ref = await reference(MAXED);
  const ctx = await planContext(MAXED);
  const { craftPenalty, crocodileMultiplier } = calculateMultipliers(MAXED);
  for (const shard of fusedShards(ref)) {
    for (const x of new Set(ref.choices.get(shard)!.recipe!.inputs)) {
      const recipe = ref.choices.get(x)?.recipe;
      if (!recipe || recipe.inputs.some((input) => input === x || ref.choices.get(input)?.recipe !== null)) continue;
      const attributes = maxedAttributes(ctx.data);
      attributes.set(x, 0);
      const policy = { ownedAttributes: attributes };
      const fusionPerUnit = craftPenalty / getEffectiveOutputQuantity(recipe, crocodileMultiplier);
      if (recipe.inputs.some((input) => ctx.keepValue(input, policy) > 0) || ctx.keepValue(x, policy) <= 2 * fusionPerUnit) continue;
      const inputs = new Map(recipe.inputs.map((input): [string, number] => [input, 100_000]));
      const target = { shard, quantity: attributeCap(ctx.data, shard) };
      return { label: `${shard} via ${x}`, target, x, attributes, inputs, withIntermediate: new Map([...inputs, [x, 10_000]]) };
    }
  }
  return null;
};

/* ── Tests ────────────────────────────────────────────────────────────────────────── */

describe("anchors", () => {
  it("the anchor ids still name the shards the audit measured", async () => {
    const { data } = await planContext(MAXED);
    for (const [shard, name] of Object.entries(ANCHOR_NAMES)) expect(data.shards[shard]?.name, shard).toBe(name);
  });

  it("B1: Murkbat's default recipe doesn't use Queen Snake, another one does, and 80 Queen Snakes are worth more than the whole plan", async () => {
    const ref = await reference(MAXED);
    const ctx = await planContext(MAXED);
    const { shard } = B1_ANCHOR.target;
    expect(ref.choices.get(shard)!.recipe!.inputs).not.toContain("L35");
    expect(ctx.data.recipes[shard].some((recipe) => recipe.inputs.includes("L35"))).toBe(true);
    const plain = ctx.plan([B1_ANCHOR.target], new Map());
    expect(80 * ctx.keepValue("L35")).toBeGreaterThan(plain.cost);
  });

  it("B2: Hideonleaf is farmed by default, and 10 crafts of C1 + C7 cost less than farming 10", async () => {
    const ref = await reference(MAXED);
    const ctx = await planContext(MAXED);
    const { shard, quantity } = B2_ANCHOR.target;
    const recipe = ctx.data.recipes[shard].find((r) => r.inputs.includes("C1") && r.inputs.includes("C7"))!;
    expect(ref.choices.get(shard)!.recipe).toBeNull();
    const crafts = craftsForQuantity(quantity, getEffectiveOutputQuantity(recipe, calculateMultipliers(MAXED).crocodileMultiplier));
    expect(crafts * calculateMultipliers(MAXED).craftPenalty).toBeLessThan(quantity * ctx.minCost(shard));
  });

  it("B1 (Stage A): some target is fused from an intermediate worth more kept than the fusion that makes it from owned inputs", async () => {
    const anchor = await findValueAnchor();
    expect(anchor).not.toBeNull();
    const ctx = await planContext(MAXED);
    // Without X owned, X is crafted from the owned inputs at fusion cost only.
    const fromInputs = ctx.plan([anchor!.target], anchor!.inputs, { ownedAttributes: anchor!.attributes });
    expect(fromInputs.used.get(anchor!.x) ?? 0).toBe(0);
    expect(fromInputs.materials.size, anchor!.label).toBeLessThan(ctx.plan([anchor!.target], new Map()).materials.size);
  });

  it("B5: some shard is fused from the same farmed shard twice and has a recipe from two other shards", async () => {
    expect(await findSameInputAnchor()).not.toBeNull();
  });

  it("B7: Rabbit Neighbor x5 is a reptile recipe that the standard calculator reports as over-produced", async () => {
    const ref = await reference(MAXED);
    expect(ref.choices.get(B7_ANCHOR.shard)!.recipe!.isReptile).toBe(true);
    expect(standardPath(ref, B7_ANCHOR).totalShardsProduced).toBeGreaterThan(B7_ANCHOR.quantity);
  });

  it("E3: Daemon and Molthorn share materials", async () => {
    const ctx = await planContext(MAXED);
    const [a, b] = E3_ANCHOR.map((target) => ctx.plan([target], new Map()).materials);
    expect([...a.keys()].some((shard) => b.has(shard))).toBe(true);
  });
});

describe("1. no-inventory parity", () => {
  // Produced and per-shard figures differ today (B7): see 8.
  it.each([
    ["ironman", IRONMAN],
    ["maxed", MAXED],
    ["coin", COIN],
  ] as const)(
    "matches calculatePath on materials, crafts and cost for every fused shard at 1, 7 and max — %s",
    async (_, params) => {
      const ctx = await planContext(params);
      const ref = await reference(params);
      for (const shard of fusedShards(ref)) {
        for (const quantity of [1, 7, attributeCap(ref.data, shard)]) {
          const target = { shard, quantity };
          expectStandardParity(`${shard} x${quantity}`, ctx.plan([target], new Map()), standardPath(ref, target));
        }
      }
    },
    30_000,
  );
});

describe("2. never worse", () => {
  it.each(MODES)(
    "using the inventory never costs more than ignoring it — %s",
    async (_, params) => {
      const ctx = await planContext(params);
      for (const c of randomCases(ctx.data, fusedShards(await reference(params)), 30, 101)) {
        const targets = [{ shard: c.target, quantity: c.quantity }];
        const policy = { ownedAttributes: c.profile.attributes };
        const without = ctx.plan(targets, new Map(), policy);
        const withInventory = ctx.plan(targets, c.profile.inventory, policy);
        expect(withInventory.cost, caseLabel(c)).toBeLessThanOrEqual(without.cost + slack(without.cost));
      }
    },
    30_000,
  );

  // Audit §2.6 Validation 2, second half: recipe changes (Stage B) never make the objective worse than substitution alone.
  it.each(MODES)(
    "the final objective is never above the substitution-only one — %s",
    async (_, params) => {
      const ctx = await planContext(params);
      for (const c of randomCases(ctx.data, fusedShards(await reference(params)), 20, 131)) {
        const targets = [{ shard: c.target, quantity: c.quantity }];
        const policy = { ownedAttributes: c.profile.attributes };
        const substitution = ctx.plan(targets, c.profile.inventory, { ...policy, allowRecipeChanges: false }).objective;
        expect(ctx.plan(targets, c.profile.inventory, policy).objective, caseLabel(c)).toBeLessThanOrEqual(substitution + slack(substitution));
      }
    },
    30_000,
  );
});

describe("3. ledger conservation", () => {
  it.each(MODES)(
    "used + leftover = owned for every shard; nothing negative, nothing used that wasn't owned, disabled shards untouched — %s",
    async (_, params) => {
      const ctx = await planContext(params);
      for (const c of randomCases(ctx.data, fusedShards(await reference(params)), 30, 202)) {
        const random = seededRandom(c.seed);
        const disabled = new Set([...c.profile.inventory.keys()].filter(() => random() < 0.2));
        const outcome = ctx.plan([{ shard: c.target, quantity: c.quantity }], c.profile.inventory, { ownedAttributes: c.profile.attributes, disabled });
        expectLedgerConserved(caseLabel(c), c.profile.inventory, outcome, disabled);
      }
    },
    30_000,
  );

  it("a disabled shard plans exactly like a shard that isn't owned", async () => {
    const ctx = await planContext(MAXED);
    for (const c of randomCases(ctx.data, fusedShards(await reference(MAXED)), 12, 303)) {
      const random = seededRandom(c.seed);
      const disabled = new Set([...c.profile.inventory.keys()].filter(() => random() < 0.5));
      const enabledOnly = new Map([...c.profile.inventory].filter(([shard]) => !disabled.has(shard)));
      const targets = [{ shard: c.target, quantity: c.quantity }];
      const withDisabled = ctx.plan(targets, c.profile.inventory, { ownedAttributes: c.profile.attributes, disabled });
      const withoutThem = ctx.plan(targets, enabledOnly, { ownedAttributes: c.profile.attributes });
      expect(Math.abs(withDisabled.cost - withoutThem.cost), caseLabel(c)).toBeLessThanOrEqual(slack(withoutThem.cost));
      expect(withDisabled.crafts, caseLabel(c)).toBe(withoutThem.crafts);
      expect(nonZeroEntries(withDisabled.materials), caseLabel(c)).toEqual(nonZeroEntries(withoutThem.materials));
      expect(nonZeroEntries(withDisabled.used), caseLabel(c)).toEqual(nonZeroEntries(withoutThem.used));
    }
  });

  /** B10: today's implicit policy (P3: `countOwnedTargets`, default on). The calculator page relies on it. */
  it.each(["C67", "R94", "U57", "L34"])("owned copies of the target are used first — %s", async (shard) => {
    const ctx = await planContext(MAXED);
    const quantity = attributeCap(ctx.data, shard);
    const all = ctx.plan([{ shard, quantity }], new Map([[shard, quantity]]));
    expect(all.cost).toBe(0);
    expect(all.crafts).toBe(0);
    expect(nonZeroEntries(all.used)).toEqual([[shard, quantity]]);

    // Up to `some`: an owned copy that would save no craft (crafts round up) may stay owned.
    const some = Math.floor(quantity / 3);
    const part = ctx.plan([{ shard, quantity }], new Map([[shard, some]]));
    expect(part.used.get(shard) ?? 0).toBeGreaterThan(0);
    expect(part.used.get(shard) ?? 0).toBeLessThanOrEqual(some);
    expect(part.cost).toBeLessThanOrEqual(ctx.plan([{ shard, quantity: quantity - some }], new Map()).cost + slack(part.cost));
  });
});

describe("4. multi-target", () => {
  describe("without inventory (today's multi-shard mode)", () => {
    it.each(MODES)(
      "plan([A, B]) costs at most plan([A]) + plan([B]), and exactly that unless they craft an intermediate twice — %s",
      async (_, params) => {
        const ctx = await planContext(params);
        const ref = await reference(params);
        for (const { label, targets } of randomPairs(ref, 15, 404)) {
          const joint = ctx.plan(targets, new Map());
          const [a, b] = targets.map((target) => ctx.plan([target], new Map()));
          const separateCost = a.cost + b.cost;
          const separateMaterials = sumMaps([a.materials, b.materials]);
          expect(joint.cost, label).toBeLessThanOrEqual(separateCost + slack(separateCost));
          expect(joint.crafts, label).toBeLessThanOrEqual(a.crafts + b.crafts);
          for (const [material, needed] of joint.materials) expect(needed, `${label}: ${material}`).toBeLessThanOrEqual(separateMaterials.get(material) ?? 0);
          if (!craftsAnIntermediateTwice(...targets.map((target) => standardPath(ref, target).tree))) {
            expect(Math.abs(joint.cost - separateCost), label).toBeLessThanOrEqual(slack(separateCost));
            expect(joint.crafts, label).toBe(a.crafts + b.crafts);
            expect(nonZeroEntries(joint.materials), label).toEqual(nonZeroEntries(separateMaterials));
          }
        }
      },
      30_000,
    );

    it.each(MODES)(
      "the order of the targets doesn't change the totals — %s",
      async (_, params) => {
        const ctx = await planContext(params);
        for (const { label, targets } of randomPairs(await reference(params), 15, 505)) {
          expectSameTotals(label, ctx.plan(targets, new Map()), ctx.plan([...targets].reverse(), new Map()));
        }
      },
      30_000,
    );
  });

  describe("with inventory", () => {
    /*
     * Today's calculator has no multi-target inventory (M1–M5); P1.5 ran these against
     * independent per-target plans, where the first two held by construction and the ledger
     * broke (M2/E3). Stage A plans every target on one ledger and splits each node's totals
     * into whole per-target shares (largest remainder, §2.6).
     */
    it.each(MODES)(
      "per-target used, materials, crafts, cost and produced add up to the totals — %s",
      async (_, params) => {
        const ctx = await planContext(params);
        for (const { label, targets, profile } of randomPairs(await reference(params), 15, 606)) {
          const outcome = ctx.plan(targets, profile.inventory, { ownedAttributes: profile.attributes });
          expect(outcome.perTarget, label).toHaveLength(targets.length);
          expect(nonZeroEntries(sumMaps(outcome.perTarget.map((t) => t.used))), `${label}: used`).toEqual(nonZeroEntries(outcome.used));
          expect(nonZeroEntries(sumMaps(outcome.perTarget.map((t) => t.materials))), `${label}: materials`).toEqual(nonZeroEntries(outcome.materials));
          for (const totals of outcome.perTarget) {
            for (const quantity of [...totals.used.values(), ...totals.materials.values(), totals.crafts]) expect(Number.isInteger(quantity), label).toBe(true);
          }
          expect(
            outcome.perTarget.reduce((sum, t) => sum + t.crafts, 0),
            `${label}: crafts`,
          ).toBe(outcome.crafts);
          const cost = outcome.perTarget.reduce((sum, t) => sum + t.cost, 0);
          expect(Math.abs(cost - outcome.cost), `${label}: cost`).toBeLessThanOrEqual(slack(outcome.cost));
          expect(
            outcome.perTarget.reduce((sum, t) => sum + t.produced, 0),
            `${label}: produced`,
          ).toBeCloseTo(outcome.produced, 9);
        }
      },
      30_000,
    );

    it.each(MODES)(
      "the order of the targets doesn't change the totals — %s",
      async (_, params) => {
        const ctx = await planContext(params);
        for (const { label, targets, profile } of randomPairs(await reference(params), 15, 707)) {
          const policy = { ownedAttributes: profile.attributes };
          expectSameTotals(label, ctx.plan(targets, profile.inventory, policy), ctx.plan([...targets].reverse(), profile.inventory, policy));
        }
      },
      30_000,
    );

    /**
     * M2 / E3, fixed by Stage A's shared ledger. Planned independently (today's batch design
     * with the inventory handed to every worker), both targets took the same owned shards
     * (E3: 10,920 owned, 18,630 consumed).
     */
    it("never consumes more than owned across targets — M2/E3", async () => {
      const ctx = await planContext(MAXED);
      const materials = sumMaps(E3_ANCHOR.map((target) => ctx.plan([target], new Map()).materials));
      const inventory = new Map([...materials].map(([shard, quantity]): [string, number] => [shard, Math.floor(quantity * 0.4)]));
      expectLedgerConserved("L18 x24 + L42 x24", inventory, ctx.plan(E3_ANCHOR, inventory));

      for (const [, params] of MODES) {
        const modeCtx = await planContext(params);
        for (const { label, targets, profile } of randomPairs(await reference(params), 15, 808)) {
          expectLedgerConserved(label, profile.inventory, modeCtx.plan(targets, profile.inventory, { ownedAttributes: profile.attributes }));
        }
      }
    }, 30_000);
  });
});

describe("5. monotonicity", () => {
  /*
   * Measured with every attribute maxed, so owned shards are worth nothing kept and cost
   * is the whole objective. With keep values cost alone may legitimately move the "wrong"
   * way (more inventory: a plan stops burning a valuable shard and crafts a little more;
   * more quantity: an owned-input recipe becomes worth its keep value), so the general
   * form is stated on the objective.
   */
  it.each(MODES)(
    "asking for more never costs less (owned shards worth nothing) — %s",
    async (_, params) => {
      const ctx = await planContext(params);
      const maxed = maxedAttributes(ctx.data);
      for (const c of randomCases(ctx.data, fusedShards(await reference(params)), 30, 909)) {
        const fewer = ctx.plan([{ shard: c.target, quantity: c.quantity }], c.profile.inventory, { ownedAttributes: maxed });
        const more = ctx.plan([{ shard: c.target, quantity: c.quantity + 5 }], c.profile.inventory, { ownedAttributes: maxed });
        expect(more.cost, caseLabel(c)).toBeGreaterThanOrEqual(fewer.cost - slack(fewer.cost));
      }
    },
    30_000,
  );

  /**
   * Today's planner broke this through two bugs in its recipe-change heuristics, which
   * Stage A doesn't have (substitution on fixed choices only ever lowers every demand):
   * - B5 (asymmetric pricing): the default recipe is priced with full coverage of each input
   *   from the whole inventory, so a recipe fusing the same shard twice looks free once one
   *   fuse of it is owned. Owning more of that shard then kills a fully owned alternative
   *   and farms the rest (the anchor; e.g. E36 x1, default E33 + E33: owning 4 E33 it is made
   *   from owned R31 + E45 at fusion cost, owning 8 E33 two more E33 are farmed).
   * - B6 (segments credited `floor(crafts × 1.2)`): R81 x7 owning 12 instead of 6 R78 gets a
   *   2-craft reptile segment credited 2, then 5 crafts for the other 5: 7 crafts, not 6.
   * Stage B brings recipe changes back and must keep this.
   */
  it("owning more never costs more (owned shards worth nothing) — B5, B6", async () => {
    const anchor = (await findSameInputAnchor())!;
    const ctx = await planContext(MAXED);
    const doubled = new Map([...anchor.small].map(([shard, owned]): [string, number] => [shard, owned * 2]));
    const small = ctx.plan([anchor.target], anchor.small, { ownedAttributes: anchor.maxed });
    expect(ctx.plan([anchor.target], doubled, { ownedAttributes: anchor.maxed }).cost, anchor.target.shard).toBeLessThanOrEqual(small.cost + slack(small.cost));

    for (const [, params] of MODES) {
      const modeCtx = await planContext(params);
      const maxed = maxedAttributes(modeCtx.data);
      for (const c of randomCases(modeCtx.data, fusedShards(await reference(params)), 30, 1010)) {
        const targets = [{ shard: c.target, quantity: c.quantity }];
        const more = new Map([...c.profile.inventory].map(([shard, owned]): [string, number] => [shard, owned * 2]));
        const base = modeCtx.plan(targets, c.profile.inventory, { ownedAttributes: maxed });
        expect(modeCtx.plan(targets, more, { ownedAttributes: maxed }).cost, caseLabel(c)).toBeLessThanOrEqual(base.cost + slack(base.cost));
      }
    }
  }, 30_000);

  /**
   * B1: owned shards counted as free. Today's planner burnt valuable shards through its
   * recipe changes (owning 80 Queen Snake made Murkbat x48 consume them, keep value ~11.6 h,
   * to save ~0.06 h). Stage A no longer did that, but substituted top-down without weighing
   * value: owning a valuable intermediate made it take that instead of crafting it from
   * owned inputs worth nothing kept (the anchor, findValueAnchor; seeded: R46 x48 owning
   * 20 → 40 Wild Hog). Stage B weighs keep values (fixed in P3.5).
   */
  it("owning more never raises the objective (cost + keep value of what is used) — B1", async () => {
    const anchor = (await findValueAnchor())!;
    const ctx = await planContext(MAXED);
    const policy = { ownedAttributes: anchor.attributes };
    const fromInputs = objective(ctx.plan([anchor.target], anchor.inputs, policy));
    expect(objective(ctx.plan([anchor.target], anchor.withIntermediate, policy)), anchor.label).toBeLessThanOrEqual(fromInputs + slack(fromInputs));

    const none = ctx.plan([B1_ANCHOR.target], new Map());
    const owned = ctx.plan([B1_ANCHOR.target], B1_ANCHOR.inventory);
    expect(objective(owned), "R91 x48").toBeLessThanOrEqual(objective(none) + slack(none.cost));

    for (const [, params] of MODES) {
      const modeCtx = await planContext(params);
      for (const c of randomCases(modeCtx.data, fusedShards(await reference(params)), 30, 1111)) {
        const targets = [{ shard: c.target, quantity: c.quantity }];
        const policy = { ownedAttributes: c.profile.attributes };
        const more = new Map([...c.profile.inventory].map(([shard, owned]): [string, number] => [shard, owned * 2]));
        const base = objective(modeCtx.plan(targets, c.profile.inventory, policy));
        expect(objective(modeCtx.plan(targets, more, policy)), caseLabel(c)).toBeLessThanOrEqual(base + slack(base));
      }
    }
  }, 30_000);

  // Today's planner (owned shards free, B1) broke this on 1 of 60 seeded coin profiles.
  it.each(MODES)(
    "asking for more never lowers the objective (cost + keep value of what is used) — %s",
    async (_, params) => {
      const ctx = await planContext(params);
      for (const c of randomCases(ctx.data, fusedShards(await reference(params)), 20, 1313)) {
        const policy = { ownedAttributes: c.profile.attributes };
        const fewer = ctx.plan([{ shard: c.target, quantity: c.quantity }], c.profile.inventory, policy).objective;
        const more = ctx.plan([{ shard: c.target, quantity: c.quantity + 5 }], c.profile.inventory, policy).objective;
        expect(more, caseLabel(c)).toBeGreaterThanOrEqual(fewer - slack(fewer));
      }
    },
    30_000,
  );
});

describe("6. value guard", () => {
  /**
   * B1. Today's planner counted owned shards as free unless "exclusive" and compared
   * farm/craft cost only: Murkbat x48 swapped Tewtil + Pangolin for Pangolin + Queen Snake
   * and burnt all 80 Queen Snakes (legendary, ~0.58 h each at min cost) to save ~0.06 h of
   * Tewtil farming (E4b). Stage A never changes a recipe for owned shards, so it holds;
   * Stage B (recipe changes) must keep it.
   */
  it("never spends inventory worth more than it saves: Murkbat x48 owning 80 Queen Snake — B1", async () => {
    const ctx = await planContext(MAXED);
    const without = ctx.plan([B1_ANCHOR.target], new Map());
    const withInventory = await planWithInventory(MAXED, [B1_ANCHOR.target], B1_ANCHOR.inventory);
    expect(objective(withInventory)).toBeLessThanOrEqual(without.cost + slack(without.cost));
  });

  /** B1 on seeded profiles (E4: today's planner burnt more value than it saved on most). Objective with inventory ≤ cost without. */
  for (const [mode, params] of MODES) {
    it(`never spends inventory worth more than it saves, seeded profiles — B1 — ${mode}`, async () => {
      const ctx = await planContext(params);
      for (const c of randomCases(ctx.data, fusedShards(await reference(params)), 30, 1212)) {
        const targets = [{ shard: c.target, quantity: c.quantity }];
        const policy = { ownedAttributes: c.profile.attributes };
        const without = ctx.plan(targets, new Map(), policy);
        expect(objective(ctx.plan(targets, c.profile.inventory, policy)), caseLabel(c)).toBeLessThanOrEqual(without.cost + slack(without.cost));
      }
    }, 30_000);
  }
});

describe("7. farmed shards with owned recipe inputs", () => {
  /**
   * B2, fixed by Stage B (owned shards re-priced, choices re-solved). A directly farmed
   * shard was never re-routed through a recipe (today: processNode returns direct leaves
   * unchanged; Stage A keeps the standard choices), so owning every input changed nothing.
   * Every attribute is maxed, so the inputs are worth nothing kept: Hideonleaf x10 costs 10
   * fusions (~0.002 h) from owned Grove + Phanflare but was farmed (~0.013 h).
   */
  it("owning all inputs of a recipe never leaves the shard farmed when the recipe is cheaper: Hideonleaf x10 — B2", async () => {
    const ctx = await planContext(MAXED);
    const outcome = ctx.plan([B2_ANCHOR.target], B2_ANCHOR.inventory, { ownedAttributes: maxedAttributes(ctx.data) });
    expect(outcome.materials.get(B2_ANCHOR.target.shard) ?? 0).toBe(0);
  });

  /** B2 for every farmed shard with a recipe that is cheaper from owned inputs (E9: today's planner farmed all of them). */
  it("owning all inputs of a recipe never leaves the shard farmed when the recipe is cheaper, every farmed shard — B2", async () => {
    const ref = await reference(MAXED);
    const ctx = await planContext(MAXED);
    const maxed = maxedAttributes(ctx.data);
    const { craftPenalty, crocodileMultiplier } = calculateMultipliers(MAXED);
    const quantity = 10;
    for (const shard of Object.keys(ctx.data.shards).sort()) {
      if (ref.choices.get(shard)?.recipe !== null || !isFinite(ctx.minCost(shard))) continue;
      for (const recipe of ctx.data.recipes[shard] ?? []) {
        if (recipe.inputs.includes(shard)) continue;
        const fusionCost = craftsForQuantity(quantity, getEffectiveOutputQuantity(recipe, crocodileMultiplier)) * craftPenalty;
        if (fusionCost >= quantity * ctx.minCost(shard)) continue;
        const outcome = ctx.plan([{ shard, quantity }], new Map(recipe.inputs.map((input): [string, number] => [input, 10_000])), { ownedAttributes: maxed });
        expect(outcome.cost, `${shard} from ${recipe.inputs.join(" + ")}`).toBeLessThanOrEqual(fusionCost + slack(fusionCost));
        break;
      }
    }
  }, 30_000);
});

describe("8. headline figures", () => {
  /**
   * B7, fixed by Stage A. The standard calculator reports what the crafts yield (reptile
   * over-production) and cost / produced; today's "Use Inventory" reported the request
   * (E5: Rabbit Neighbor x5 with an empty inventory → standard 6 produced, inventory 5, per
   * shard +20 %). The per-shard figure is the plan's own cost / produced; it equals the
   * standard one wherever the costs are equal (no intermediate crafted twice, see 1).
   */
  it("reports the same produced and per-shard figures as the standard calculator for the same plan — B7", async () => {
    const ref = await reference(MAXED);
    const ctx = await planContext(MAXED);
    const targets = [B7_ANCHOR, ...fusedShards(ref).flatMap((shard) => [1, 7, attributeCap(ref.data, shard)].map((quantity) => ({ shard, quantity })))];
    for (const target of targets) {
      const label = `${target.shard} x${target.quantity}`;
      const standard = standardPath(ref, target);
      const plan = ctx.plan([target], new Map());
      expect(plan.produced, label).toBe(standard.totalShardsProduced);
      expect(Math.abs(plan.perShard * plan.produced - plan.cost), label).toBeLessThanOrEqual(slack(plan.cost));
      if (!craftsAnIntermediateTwice(standard.tree)) {
        expect(Math.abs(plan.perShard - standard.timePerShard), label).toBeLessThanOrEqual(slack(standard.timePerShard));
      }
    }
  }, 30_000);
});

describe("9. determinism", () => {
  it.each(MODES)(
    "the same request gives the same plan, from a fresh engine and after other requests — %s",
    async (_, params) => {
      const ref = await reference(params);
      const ctx = await planContext(params);
      const [first, second] = randomCases(ctx.data, fusedShards(ref), 2, 1313);
      const requests = [
        { targets: [{ shard: first.target, quantity: first.quantity }], profile: first.profile },
        { targets: randomPairs(ref, 1, 1414)[0].targets, profile: second.profile },
      ];
      const fresh = await createPlanContext(params);
      for (const { targets, profile } of requests) {
        const policy = { ownedAttributes: profile.attributes };
        const once = ctx.plan(targets, profile.inventory, policy).fingerprint;
        ctx.plan([{ shard: second.target, quantity: second.quantity }], second.profile.inventory, { ownedAttributes: maxedAttributes(ctx.data) });
        expect(ctx.plan(targets, profile.inventory, policy).fingerprint).toBe(once);
        expect(fresh.plan(targets, profile.inventory, policy).fingerprint).toBe(once);
      }
    },
    30_000,
  );
});

describe("10. regression inputs from invCalculationService.test.ts", () => {
  /*
   * The goldens there pin today's trees and totals exactly (Bramble costs 0, Dodo splits
   * Condor into whole segments, the cycle trees); they are not repeated here. Here the
   * same inputs only have to keep the properties above.
   */
  const GOLDEN_PARAMS = makeParams({
    hunterFortune: 300,
    frogBonus: true,
    newtLevel: 10,
    salamanderLevel: 10,
    lizardKingLevel: 10,
    leviathanLevel: 10,
    crocodileLevel: 10,
  });
  const CYCLE_PARAMS = makeParams({ crocodileLevel: 10 });

  const cycleOverrides = async (secondInput: string): Promise<RecipeOverride[]> => {
    const data = await CalculationService.getInstance().parseData(CYCLE_PARAMS);
    return [
      { shardId: "C1", recipe: data.recipes.C1.find((r) => r.inputs[0] === "C4" && r.inputs[1] === "U8")! },
      { shardId: "C4", recipe: data.recipes.C4.find((r) => r.inputs[0] === "C1" && r.inputs[1] === secondInput)! },
    ];
  };

  /** Half of every raw material the plain path needs (the goldens' `halfOfMaterials`). */
  const halfOfMaterials = (materials: ReadonlyMap<string, number>) =>
    new Map([...materials].filter(([, quantity]) => quantity > 1).map(([shard, quantity]): [string, number] => [shard, Math.floor(quantity / 2)]));

  interface RegressionInput {
    params: CalculationParams;
    overrides: RecipeOverride[];
    target: Target;
    inventory: (ctx: PlanContext) => Map<string, number>;
    ownedAttributes?: Map<string, number>;
  }

  const cases: [string, () => Promise<RegressionInput>][] = [
    [
      "Bramble x1000 (alternative fully owned)",
      async () => ({
        params: GOLDEN_PARAMS,
        overrides: [],
        target: { shard: "U1", quantity: 1000 },
        inventory: () =>
          new Map([
            ["R6", 10000],
            ["U91", 50],
            ["U10", 5000],
          ]),
        ownedAttributes: new Map([["U10", 64]]),
      }),
    ],
    [
      "Dodo x2 (Condor split into segments)",
      async () => ({
        params: GOLDEN_PARAMS,
        overrides: [],
        target: { shard: "L34", quantity: 2 },
        inventory: () =>
          new Map([
            ["L29", 2],
            ["C24", 367],
            ["L6", 4],
            ["L47", 2],
          ]),
      }),
    ],
    ...(
      [
        ["R94", 5],
        ["C67", 40],
        ["U57", 12],
      ] as const
    ).map(([shard, quantity]): [string, () => Promise<RegressionInput>] => [
      `${shard} x${quantity} with half of its materials`,
      async () => ({
        params: GOLDEN_PARAMS,
        overrides: [],
        target: { shard, quantity },
        inventory: (ctx) => halfOfMaterials(ctx.plan([{ shard, quantity }], new Map()).materials),
      }),
    ]),
    ...(
      [
        ["net-positive", "C2"],
        ["net-negative", "C1"],
      ] as const
    ).map(([label, secondInput]): [string, () => Promise<RegressionInput>] => [
      `cycle C1 x100, ${label}`,
      async () => {
        const overrides = await cycleOverrides(secondInput);
        return {
          params: CYCLE_PARAMS,
          overrides,
          target: { shard: "C1", quantity: 100 },
          inventory: (ctx) => halfOfMaterials(ctx.plan([{ shard: "C1", quantity: 100 }], new Map()).materials),
        };
      },
    ]),
  ];

  it.each(cases)("%s: parity, never worse, conservation, determinism", async (label, input) => {
    const { params, overrides, target, inventory: inventoryFor, ownedAttributes } = await input();
    const ctx = await planContext(params, overrides);
    const ref = await reference(params, overrides);
    const policy = { ownedAttributes };
    const inventory = inventoryFor(ctx);
    expect(sumValues(inventory), label).toBeGreaterThan(0);

    const empty = ctx.plan([target], new Map(), policy);
    expectStandardParity(label, empty, standardPath(ref, target));

    const outcome = ctx.plan([target], inventory, policy);
    expect(outcome.cost, label).toBeLessThanOrEqual(empty.cost + slack(empty.cost));
    expectLedgerConserved(label, inventory, outcome);
    expect(ctx.plan([target], inventory, policy).fingerprint, label).toBe(outcome.fingerprint);
  });
});
