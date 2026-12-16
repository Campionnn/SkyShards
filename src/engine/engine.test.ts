import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS, maxQuantityForRarity } from "../constants";
import { optimizeAttributes } from "../services/attributeOptimizer";
import { CalculationService } from "../services/calculationService";
import { computeMinCosts, findCycleNodesIfNeeded } from "../services/minCostSolver";
import { calculatePath } from "../services/recipeTree";
import { coinValueRates, loadDefaultRates, loadFusionJson, makeParams } from "../test/fixtures";
import type { CalculationParams, RecipeOverride } from "../types/types";
import { CHANNEL_OF_JOB, type EngineJob, type EngineResult } from "../workers/workerProtocol";
import { alternativesForNode } from "./alternatives";
import { createEngineData, dataForParams, type EngineData } from "./data/engineData";
import { Engine, MAX_CONTEXTS, knownOverrides } from "./engine";
import { recipeOptions } from "./recipeOptions";
import { createOptimizerPlanner } from "./optimizerPlanner";
import { keepValues, planTargets, projectTree, type PlanContext } from "./plan";
import { computeFreelyUsableShards } from "../utilities";
import { buildFusionGraph } from "../utilities/fusionLines";
import { fusionDataToData } from "../utilities/fusionGraphLayout";
import { categorizeAndGroupRecipes, type PairRecipe } from "../utilities/recipeUtils";
import { areRecipesEqual, calculateMultipliers, getDirectCost, getEffectiveOutputQuantity } from "../services/fusionMath";
import type { Data, FusionJson } from "../types/types";
import { BAZAAR_SALE_TAX } from "./plan/keepValue";
import { recipeUses, type ShardUse } from "./shardUses";

/**
 * The persistent engine (P3.1) against today's services: for the same inputs it must
 * produce exactly what the old per-run worker, the alternatives modal and the optimizer
 * produce, and what engine/plan plans for Use Inventory (P3.5), while solving each
 * (params, overrides) only once.
 */

/** JSON with Map/Set entries in insertion order and non-finite numbers spelled out: byte-for-byte comparison. */
const exact = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => {
    if (v instanceof Map) return { map: [...v] };
    if (v instanceof Set) return { set: [...v] };
    if (typeof v === "number" && !Number.isFinite(v)) return `#${v}`;
    return v;
  });

const svc = CalculationService.getInstance();

const PROFILES: Record<string, CalculationParams> = {
  ironman: makeParams({ craftPenalty: 0.8 }),
  maxed: makeParams({
    hunterFortune: 181,
    newtLevel: 10,
    salamanderLevel: 10,
    lizardKingLevel: 10,
    leviathanLevel: 10,
    pythonLevel: 10,
    kingCobraLevel: 10,
    seaSerpentLevel: 10,
    tiamatLevel: 10,
    crocodileLevel: 10,
    kuudraTier: "t5",
    craftPenalty: 0.8,
  }),
  coin: makeParams({ rateAsCoinValue: true, customRates: coinValueRates(), craftPenalty: 1000 }),
};

const CYCLE_PARAMS = makeParams({ crocodileLevel: 10 });

let engineData: EngineData;
let cycleOverrides: RecipeOverride[];

beforeAll(async () => {
  engineData = createEngineData(loadFusionJson(), loadDefaultRates());
  const data = await svc.parseData(CYCLE_PARAMS);
  cycleOverrides = [
    { shardId: "C1", recipe: data.recipes.C1.find((r) => r.inputs[0] === "C4" && r.inputs[1] === "U8")! },
    { shardId: "C4", recipe: data.recipes.C4.find((r) => r.inputs[0] === "C1" && r.inputs[1] === "C2")! },
  ];
});

/** The plan module's context for `data`: the solve the engine context makes. */
const planContextFor = (data: Data, params: CalculationParams, overrides: RecipeOverride[]): PlanContext => {
  const { minCosts, choices } = computeMinCosts(data, params, overrides);
  return { data, params, overrides, minCosts, choices, cycleNodes: findCycleNodesIfNeeded(choices, params, overrides) };
};

/** Keep values as the engine builds them for a job with share 0.25 (decision D5). */
const keepValuesFor = (ctx: PlanContext, ownedAttributes: Map<string, number>, sellPrices?: Record<string, number>) =>
  keepValues({
    minCosts: ctx.minCosts,
    freelyUsable: computeFreelyUsableShards(
      ctx.data,
      ownedAttributes,
      (id) => (loadDefaultRates()[id] ?? 0) > 0,
      (id) => ctx.minCosts.get(id) ?? Infinity,
    ),
    share: 0.25,
    coinMode: ctx.params.rateAsCoinValue,
    sellPrices,
  });

const run = async <K extends EngineJob["kind"]>(engine: Engine, job: Extract<EngineJob, { kind: K }>) => {
  const { result, stats } = await engine.run(job);
  return { result: result as Extract<EngineResult, { kind: K }>, stats };
};

const INVENTORY = new Map<string, number>([
  ["C4", 500],
  ["C11", 200],
  ["C35", 6],
  ["E6", 3],
  ["R6", 100],
  ["R8", 5],
  ["R42", 40],
  ["U8", 7],
  ["U20", 1000],
  ["U59", 50],
]);

describe("parity with today's services", () => {
  for (const [profile, params] of Object.entries(PROFILES)) {
    it(`single target, every shard at its max — ${profile}`, async () => {
      const engine = new Engine(engineData);
      const data = await svc.parseData(params);
      const { choices } = computeMinCosts(data, params, []);
      const cycleNodes = findCycleNodesIfNeeded(choices, params, []);
      for (const shardId of Object.keys(data.shards).sort()) {
        const quantity = maxQuantityForRarity(data.shards[shardId].rarity);
        const expected = calculatePath(data, shardId, quantity, choices, cycleNodes, params);
        const { result, stats } = await run(engine, { kind: "single", params, overrides: [], target: shardId, quantity });
        expect(exact(result.result), shardId).toBe(exact(expected));
        expect(stats.contextCreated).toBe(shardId === Object.keys(data.shards).sort()[0]);
      }
    });

    it(`shard table and min costs — ${profile}`, async () => {
      const engine = new Engine(engineData);
      const data = await svc.parseData(params);
      const { context } = engine.context(params, []);
      expect(exact(context.data.shards)).toBe(exact(data.shards));
      expect(exact(context.data.recipes)).toBe(exact(data.recipes));
      expect(exact(context.minCosts)).toBe(exact(computeMinCosts(data, params, []).minCosts));
    });

    it(`inventory is the plan (engine/plan, keep values per D5), with and without owned attributes — ${profile}`, async () => {
      const engine = new Engine(engineData);
      const data = await svc.parseData(params);
      const ctx = planContextFor(data, params, []);
      const maxedAll = new Map(Object.keys(data.shards).map((id) => [id, maxQuantityForRarity(data.shards[id].rarity)]));
      const sellPrices = params.rateAsCoinValue ? params.customRates : undefined;
      for (const ownedAttributes of [new Map<string, number>(), maxedAll]) {
        const keepValue = keepValuesFor(ctx, ownedAttributes, sellPrices);
        for (const [target, quantity] of [
          ["C4", 56],
          ["R13", 35],
          ["R8", 34],
          ["L6", 17],
          ["C67", 10],
        ] as const) {
          const plan = planTargets(ctx, [{ shard: target, quantity }], INVENTORY, { keepValue });
          const { result } = await run(engine, {
            kind: "inventory",
            params,
            overrides: [],
            target,
            quantity,
            inventory: INVENTORY,
            ownedAttributes,
            keepValueShare: 0.25,
            sellPrices,
          });
          const { remainingInventory, tree, ...totals } = result.result;
          expect(exact(totals), `${target} ×${quantity}`).toBe(
            exact({
              timePerShard: plan.totals.cost / plan.totals.produced,
              totalTime: plan.totals.cost,
              totalShardsProduced: plan.totals.produced,
              craftsNeeded: plan.totals.crafts,
              totalQuantities: plan.totals.farmed,
              craftTime: plan.totals.craftCost,
            }),
          );
          expect(exact(tree)).toBe(exact(projectTree(plan, ctx, 0)));
          expect(exact(remainingInventory)).toBe(exact(plan.totals.leftover));
        }
      }
    });
  }

  it("cycles from recipe overrides: single, inventory and multi", async () => {
    const engine = new Engine(engineData);
    const params = CYCLE_PARAMS;
    const data = await svc.parseData(params);
    const { choices } = computeMinCosts(data, params, cycleOverrides);
    const cycleNodes = findCycleNodesIfNeeded(choices, params, cycleOverrides);
    expect(cycleNodes.length).toBeGreaterThan(0);

    const single = await run(engine, { kind: "single", params, overrides: cycleOverrides, target: "C1", quantity: 100 });
    expect(exact(single.result.result)).toBe(exact(calculatePath(data, "C1", 100, choices, cycleNodes, params)));

    const inventory = new Map([
      ["C11", 600],
      ["U8", 40],
      ["C1", 10],
    ]);
    const invResult = await run(engine, {
      kind: "inventory",
      params,
      overrides: cycleOverrides,
      target: "C1",
      quantity: 100,
      inventory,
      ownedAttributes: new Map(),
      keepValueShare: 0.25,
    });
    const ctx = planContextFor(data, params, cycleOverrides);
    const plan = planTargets(ctx, [{ shard: "C1", quantity: 100 }], inventory, { keepValue: keepValuesFor(ctx, new Map()) });
    expect(exact(invResult.result.result.tree)).toBe(exact(projectTree(plan, ctx, 0)));
    expect(invResult.result.result.totalTime).toBe(plan.totals.cost);
    expect(invResult.stats.contextCreated).toBe(false);
  });

  it("multi-shard: results in target order, one merged material breakdown", async () => {
    const engine = new Engine(engineData);
    const params = PROFILES.maxed;
    const targets = [
      { shard: "C4", quantity: 96 },
      { shard: "R13", quantity: 10 },
      { shard: "R8", quantity: 48 },
      { shard: "NOT_A_SHARD", quantity: 3 },
      { shard: "L6", quantity: 24 },
    ];
    const data = await svc.parseData(params);
    const { choices } = computeMinCosts(data, params, []);
    const cycleNodes = findCycleNodesIfNeeded(choices, params, []);

    const { result } = await run(engine, { kind: "multi", params, overrides: [], targets });
    const breakdown = new Map<string, Map<string, number>>();
    targets.forEach(({ shard, quantity }, i) => {
      const own = result.results[i];
      if (!data.shards[shard]) {
        expect(own.tree).toEqual({ shard, method: "direct", quantity: 0 });
        return;
      }
      const expected = calculatePath(data, shard, quantity, choices, cycleNodes, params);
      const { materialBreakdown, ...rest } = own;
      expect(exact(rest), shard).toBe(exact(expected));
      expect(materialBreakdown).toBe(result.results[0].materialBreakdown);
      for (const [materialId, q] of expected.totalQuantities) {
        const perTarget = breakdown.get(materialId) ?? new Map<string, number>();
        perTarget.set(shard, (perTarget.get(shard) || 0) + q);
        breakdown.set(materialId, perTarget);
      }
    });
    expect(exact(result.results[0].materialBreakdown)).toBe(exact(breakdown));
  });

  it("alternatives are priced on the cached solve, overrides included (what the modal used to solve on the main thread)", async () => {
    const engine = new Engine(engineData);
    const settings: [CalculationParams, RecipeOverride[]][] = [...Object.values(PROFILES).map((params): [CalculationParams, RecipeOverride[]] => [params, []])];
    settings.push([CYCLE_PARAMS, cycleOverrides]);
    for (const [params, overrides] of settings) {
      const data = await svc.parseData(params);
      const { minCosts } = computeMinCosts(data, params, overrides);
      for (const [shardId, context] of [
        ["R13", { currentRecipe: null }],
        ["L6", {}],
        ["C11", { isDirectInput: true }],
        ["C4", { currentRecipe: cycleOverrides[1].recipe }],
      ] as const) {
        const { result } = await run(engine, { kind: "alternatives", params, overrides: [...overrides], shardId, context });
        expect(exact(result.alternatives), shardId).toBe(exact(alternativesForNode(data, params, minCosts, shardId, context)));
      }
    }
  });

  it("alternatives golden (what the override modal lists, in order)", async () => {
    const engine = new Engine(engineData);
    const fmt = (n: number) => (Number.isFinite(n) ? Number(n.toPrecision(6)) : String(n));
    const lines: Record<string, string[]> = {};
    for (const [profile, params] of Object.entries(PROFILES)) {
      for (const [shardId, context] of [
        ["R13", { currentRecipe: null }],
        ["L6", {}],
        ["C11", { isDirectInput: true }],
      ] as const) {
        const { result } = await run(engine, { kind: "alternatives", params, overrides: [], shardId, context });
        const { direct, grouped } = result.alternatives;
        lines[`${profile} ${shardId}`] = [
          ...(direct ? [`direct ${fmt(direct.cost)}${direct.isCurrent ? " current" : ""}`] : []),
          ...Object.entries(grouped).flatMap(([input, options]) =>
            options.map(
              ({ recipe, cost, isCurrent }) =>
                `${input}: ${recipe!.inputs.join("+")} x${recipe!.outputQuantity}${recipe!.isReptile ? " reptile" : ""} ${fmt(cost)}${isCurrent ? " current" : ""}`,
            ),
          ),
        ];
      }
    }
    expect(lines).toMatchSnapshot();
  });

  it("optimize inventory (the optimizer on the plan engine)", async () => {
    const engine = new Engine(engineData);
    const params = makeParams({ hunterFortune: 200, craftPenalty: 0.8 });
    const ids = Object.keys(engineData.fusionJson.shards).sort();
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cap = (id: string) => maxQuantityForRarity(engineData.fusionJson.shards[id].rarity);
    const ownedAttributes = new Map(ids.map((id) => [id, random() < 0.33 ? Math.floor(random() * cap(id)) : cap(id)]));
    const inventory = new Map(ids.filter(() => random() < 0.5).map((id) => [id, 1 + Math.floor(random() * 150)]));
    const options = { rarityOrder: ["common", "uncommon", "rare", "epic", "legendary"] as const, minSavingsShare: 0.25 };

    // The optimizer on the plan engine (P3.6), planned directly on a fresh context.
    const ctx = new Engine(engineData).context(params, []).context;
    const planner = createOptimizerPlanner(ctx, { freelyUsable: (attributes) => ctx.freelyUsable(attributes), keepValueShare: 0.25 });
    const expected = await optimizeAttributes(planner, inventory, ownedAttributes, {
      rarityOrder: options.rarityOrder,
      minSavingsShare: options.minSavingsShare,
    });
    const { result } = await run(engine, {
      kind: "optimize",
      params,
      overrides: [],
      inventory,
      ownedAttributes,
      keepValueShare: 0.25,
      rarityOrder: [...options.rarityOrder],
      minSavingsShare: 0.25,
    });
    expect(result.plan.completions.length).toBeGreaterThan(0);
    expect(exact(result.plan)).toBe(exact(expected));
  }, 30_000);
});

describe("recipe options and saved overrides (P3.7)", () => {
  it("answers recipeOptions jobs with the options engine/recipeOptions computes on the cached context", async () => {
    const engine = new Engine(engineData);
    const params = PROFILES.maxed;
    const ownedAttributes = new Map([["C1", 96]]);
    const inventory = new Map([
      ["C1", 500],
      ["C7", 500],
    ]);
    const { result } = await run(engine, {
      kind: "recipeOptions",
      params,
      overrides: [],
      shardId: "C10",
      currentRecipe: null,
      targets: [{ shard: "C10", quantity: 10 }],
      inventory,
      ownedAttributes,
      keepValueShare: 0.25,
    });
    const ctx = engine.context(params, []).context;
    const keepValue = keepValues({ minCosts: ctx.minCosts, freelyUsable: ctx.freelyUsable(ownedAttributes), share: 0.25, coinMode: false });
    const expected = recipeOptions(ctx, { shardId: "C10", currentRecipe: null, targets: [{ shard: "C10", quantity: 10 }], inventory, keepValue });
    expect(exact(result.options)).toBe(exact(expected));
    expect(result.options.some((option) => option.planDelta !== undefined)).toBe(true);
  });

  it("answers shardSheet jobs (own channel): recipe options against the context's own choice, its min cost, the shards whose choice uses it", async () => {
    expect(CHANNEL_OF_JOB.shardSheet).toBe("sheet");
    const engine = new Engine(engineData);
    const params = PROFILES.maxed;
    const kraken = await run(engine, { kind: "shardSheet", params, overrides: [], shardId: "L15" });
    const ctx = engine.context(params, []).context;
    const choice = ctx.choices.get("L15")!.recipe;
    expect(exact(kraken.result.options)).toBe(exact(recipeOptions(ctx, { shardId: "L15", currentRecipe: choice })));
    expect(kraken.result.options).toHaveLength(engineData.recipes.L15.length + 1);
    expect(kraken.result.options.filter((option) => option.isCurrent)).toHaveLength(1);
    expect(kraken.result.minCost).toBe(ctx.minCosts.get("L15"));
    expect(kraken.result.pinned).toBe(false);

    // A shard some chosen recipe takes: exactly the shards whose choice takes it, in shard order.
    const [user, used] = [...ctx.choices].map(([shard, { recipe }]) => [shard, recipe?.inputs[0]] as const).find(([, input]) => input !== undefined)!;
    const { result } = await run(engine, { kind: "shardSheet", params, overrides: [], shardId: used! });
    expect(result.chosenUses).toContain(user);
    expect(result.chosenUses).toEqual([...ctx.choices].filter(([, { recipe }]) => recipe?.inputs.includes(used!)).map(([shard]) => shard));

    // A saved override pins the shard: the pinned recipe is the current one.
    const pin = engineData.recipes.L15[engineData.recipes.L15.length - 1];
    const pinned = await run(engine, { kind: "shardSheet", params, overrides: [{ shardId: "L15", recipe: pin }], shardId: "L15" });
    expect(pinned.result.pinned).toBe(true);
    expect(pinned.result.options.find((option) => option.isCurrent)!.recipe).toEqual(pin);

    const unknown = await run(engine, { kind: "shardSheet", params, overrides: [], shardId: "not-a-shard" });
    expect(unknown.result).toMatchObject({ options: [], minCost: Infinity, pinned: false, chosenUses: [], line: { from: [], into: [] } });
  });

  it("shardSheet's fusion line is the Fusion Lines page's graph (neutral params, pruned), whatever the job's params", async () => {
    // Built the way pages/FusionGraphPage.tsx builds it.
    const rates = loadDefaultRates();
    const pageData = fusionDataToData(loadFusionJson(), rates);
    const { minCosts } = computeMinCosts(pageData, DEFAULT_CALCULATION_PARAMS);
    const graph = buildFusionGraph(pageData, { isDirectlyObtainable: (id) => (rates[id] ?? 0) > 0, minCost: (id) => minCosts.get(id) ?? Infinity });
    const tagged = (map: Map<string, Set<string>>, edge: string, id: string) => [...(map.get(id) ?? [])].map((shardId) => ({ shardId, edge }));
    const engine = new Engine(engineData);
    let withLine = 0;
    for (const id of Object.keys(engineData.fusionJson.shards)) {
      const { result } = await run(engine, { kind: "shardSheet", params: PROFILES.maxed, overrides: [], shardId: id });
      expect(result.line).toEqual({
        from: [...tagged(graph.specialRev, "special", id), ...tagged(graph.idRev, "id", id)],
        into: [...tagged(graph.special, "special", id), ...tagged(graph.id, "id", id)],
      });
      if (result.line.from.length + result.line.into.length > 0) withLine++;
    }
    expect(withLine).toBeGreaterThan(100);
    const coin = await run(engine, { kind: "shardSheet", params: PROFILES.coin, overrides: [], shardId: "E33" });
    expect(coin.result.line).toEqual((await run(engine, { kind: "shardSheet", params: PROFILES.ironman, overrides: [], shardId: "E33" })).result.line);
  }, 30_000);

  it("skips saved overrides the data doesn't know (a removed recipe or shard), so they can't break a run", async () => {
    const engine = new Engine(engineData);
    const params = PROFILES.ironman;
    const plain = await run(engine, { kind: "single", params, overrides: [], target: "C10", quantity: 10 });
    const stale = await run(engine, {
      kind: "single",
      params,
      overrides: [
        { shardId: "C10", recipe: { inputs: ["C1", "not-a-shard"], outputQuantity: 1, isReptile: false } },
        { shardId: "not-a-shard", recipe: null },
      ],
      target: "C10",
      quantity: 10,
    });
    expect(stale.stats.contextCreated).toBe(false);
    expect(exact(stale.result)).toBe(exact(plain.result));
    // Known overrides are kept as they are.
    const recipe = engineData.recipes.C10.find((r) => r.inputs[0] === "C1" && r.inputs[1] === "C7")!;
    expect(
      knownOverrides(engineData, [
        { shardId: "C10", recipe },
        { shardId: "C4", recipe: null },
      ]),
    ).toHaveLength(2);
  });

  it("skips a farm / buy pin on a shard the settings give no direct source (S8 'Infinity'): the result is the unpinned one, never Infinity", async () => {
    const engine = new Engine(engineData);
    const CAIMAN = "E30"; // fusion-only: rate 0 on Ironman
    const TIAMAT = "L6";
    const CHAMELEON = "L4";
    const farm = (shardId: string): RecipeOverride[] => [{ shardId, recipe: null }];
    const same = async (params: CalculationParams, target: string, pins: RecipeOverride[]) => {
      const plain = await run(engine, { kind: "single", params, overrides: [], target, quantity: 4 });
      const pinned = await run(engine, { kind: "single", params, overrides: pins, target, quantity: 4 });
      return { plain, pinned };
    };
    // Ironman, rate 0.
    const caiman = await same(PROFILES.ironman, CAIMAN, farm(CAIMAN));
    expect(caiman.pinned.stats.contextCreated).toBe(false);
    expect(exact(caiman.pinned.result)).toBe(exact(caiman.plain.result));
    expect(Number.isFinite(caiman.pinned.result.result.totalTime)).toBe(true);
    // A Normal "Buy instead" on Tiamat taken to Ironman.
    const tiamat = await same(PROFILES.ironman, TIAMAT, farm(TIAMAT));
    expect(exact(tiamat.pinned.result)).toBe(exact(tiamat.plain.result));
    // Normal without a price for it.
    const unpriced = makeParams({
      rateAsCoinValue: true,
      customRates: Object.fromEntries(Object.entries(coinValueRates()).filter(([id]) => id !== TIAMAT)),
      craftPenalty: 1000,
    });
    const normal = await same(unpriced, TIAMAT, farm(TIAMAT));
    expect(exact(normal.pinned.result)).toBe(exact(normal.plain.result));
    expect(Number.isFinite(normal.pinned.result.result.totalTime)).toBe(true);
    // Every job reads the same rule: the ways of the shard (recipeOptions) and the plan (Use Inventory).
    const ways = await run(engine, {
      kind: "recipeOptions",
      params: PROFILES.ironman,
      overrides: farm(CAIMAN),
      shardId: CAIMAN,
      currentRecipe: null,
      targets: [{ shard: CAIMAN, quantity: 4 }],
      planScope: "groups",
    });
    expect(ways.stats.contextCreated).toBe(false);
    const plan = await run(engine, {
      kind: "plan",
      params: PROFILES.ironman,
      overrides: farm(CAIMAN),
      targets: [{ shard: CAIMAN, quantity: 4 }],
      inventory: new Map(),
      ownedAttributes: new Map(),
      keepValueShare: 0.25,
    });
    expect(Number.isFinite(plan.result.totals.totalTime)).toBe(true);
    // Exclude Chameleon takes Chameleon's only source away: its pin is skipped, the target itself has no way (Infinity is
    // the engine's honest answer; the calculator shows "—").
    const excluded = makeParams({ craftPenalty: 0.8, excludeChameleon: true });
    const chameleon = await same(excluded, CHAMELEON, farm(CHAMELEON));
    expect(chameleon.pinned.stats.contextCreated).toBe(false);
    expect(chameleon.pinned.result.result.totalTime).toBe(Infinity);
    // A pin that applies is kept: Tiamat can be bought on Normal once it has a price.
    const priced = makeParams({ ...PROFILES.coin, customRates: { ...PROFILES.coin.customRates, [TIAMAT]: 1_500_000 } });
    const bought = await same(priced, TIAMAT, farm(TIAMAT));
    expect(bought.pinned.stats.contextCreated).toBe(true);
    expect(bought.pinned.result.result.tree).toMatchObject({ method: "direct" });
  });
});

describe("shardUses: the Recipes page's “What can you make with X” (S6)", () => {
  const GROVE = "C1";
  const TIAMAT = "L6";
  const ANANKE = "L24";
  type UsesJob = Extract<EngineJob, { kind: "shardUses" }>;
  const usesJob = (params: CalculationParams, shardId: string, extra: Partial<UsesJob> = {}): UsesJob => ({
    kind: "shardUses",
    params,
    overrides: [],
    shardId,
    ownedAttributes: new Map(),
    keepValueShare: 0.25,
    ...extra,
  });

  /** recipeUtils' identity of a recipe: output, inputs in either order, output quantity. */
  const keyOf = (output: string, a: string, b: string, quantity: number) => `${output}:${[a, b].sort().join("+")}x${quantity}`;
  const keyOfUse = ({ output, recipe }: Pick<ShardUse, "output" | "recipe">) => keyOf(output, recipe.inputs[0], recipe.inputs[1], recipe.outputQuantity);

  /** Today's input-mode list (pages/RecipePage getInputRecipes) grouped by recipeUtils: the recipes the page shows, deduplicated. */
  const pageRecipes = (fusion: FusionJson, shardId: string): string[] => {
    const pairs: PairRecipe[] = [];
    for (const [output, byQuantity] of Object.entries(fusion.recipes)) {
      for (const [quantity, list] of Object.entries(byQuantity)) {
        for (const [input1, input2] of list) {
          if (input1 === shardId || input2 === shardId) pairs.push({ input1, input2, quantity: parseInt(quantity, 10), output });
        }
      }
    }
    const grouped = categorizeAndGroupRecipes(pairs, fusion);
    return [...grouped.special, ...grouped.id, ...grouped.chameleon].flatMap((group) =>
      group.recipes.map((r) => keyOf(r.output, r.input1, r.input2, r.quantity)),
    );
  };

  /** Normal's sell prices for the tests: 80 % of the stand-in buy prices, plus Tiamat (not sold) at a fixed price. */
  const sellPricesFor = (): Record<string, number> => ({
    ...Object.fromEntries(Object.entries(coinValueRates()).map(([id, price]) => [id, Math.round(price * 0.8)])),
    [TIAMAT]: 250_000,
  });

  /**
   * The approved mockup's arithmetic (src/dev-local/recMock/pricing.ts, the reference): λ as the calculator values a spare
   * shard, capped at X's min cost; per recipe, recipeOptions' unitCost − (minCost(X) − λ) × fuse(X) × copies / effective output.
   */
  const mockupLambda = (params: CalculationParams, minX: number, share: number, sell: number | undefined): number => {
    const cap = (value: number) => (Number.isFinite(minX) && value > minX ? minX : value);
    if (params.rateAsCoinValue) {
      if (sell !== undefined && Number.isFinite(sell) && sell > 0) return cap(sell * (1 - BAZAAR_SALE_TAX));
      return cap(0.25 * minX);
    }
    return cap(share * minX);
  };

  const CASES = [
    { profile: "ironman", params: PROFILES.ironman, sellPrices: undefined },
    { profile: "normal", params: PROFILES.coin, sellPrices: sellPricesFor() },
  ] as const;

  it("runs on its own channel", () => {
    expect(CHANNEL_OF_JOB.shardUses).toBe("recipes");
    expect(Object.entries(CHANNEL_OF_JOB).filter(([, channel]) => channel === "recipes")).toEqual([["shardUses", "recipes"]]);
  });

  it("lists every recipe that takes X once, exactly the recipes the page groups (recipeUtils' dedup), results in first-use order", async () => {
    const engine = new Engine(engineData);
    for (const shardId of [GROVE, ANANKE, TIAMAT]) {
      const { result } = await run(engine, usesJob(PROFILES.ironman, shardId));
      const keys = result.uses.map(keyOfUse);
      const expected = pageRecipes(engineData.fusionJson, shardId);
      expect(keys.length, shardId).toBe(expected.length);
      expect(new Set(keys).size, shardId).toBe(keys.length);
      expect([...keys].sort(), shardId).toEqual([...expected].sort());
      for (const use of result.uses) {
        expect(use.recipe.inputs, shardId).toContain(shardId);
        expect(use.partner).toBe(use.recipe.inputs[0] === shardId ? use.recipe.inputs[1] : use.recipe.inputs[0]);
        expect(engineData.recipes[use.output]).toContain(use.recipe);
      }
      expect([...result.results.keys()]).toEqual([...new Set(result.uses.map((use) => use.output))]);
    }
    const grove = await run(engine, usesJob(PROFILES.ironman, GROVE));
    const groveResults = new Set(
      Object.entries(engineData.fusionJson.recipes).flatMap(([output, byQuantity]) =>
        Object.values(byQuantity)
          .flat()
          .some((pair) => pair.includes(GROVE))
          ? [output]
          : [],
      ),
    );
    expect(grove.result.results.size).toBe(groveResults.size);
    expect(grove.result.results.size).toBeGreaterThan(100);
  });

  it("counts a mirrored pair once (B + A beside A + B, or the same pair twice), keeping the first in data order", () => {
    const fusion = structuredClone(engineData.fusionJson);
    const [output, quantity] = Object.entries(fusion.recipes)
      .flatMap(([out, byQuantity]) => Object.keys(byQuantity).map((q) => [out, q] as const))
      .find(([out, q]) => fusion.recipes[out][q].some(([a, b]) => a !== b && (a === GROVE || b === GROVE)))!;
    const list = fusion.recipes[output][quantity];
    const first = list.find(([a, b]) => a !== b && (a === GROVE || b === GROVE))!;
    list.push([first[1], first[0]], [first[0], first[1]]);

    const mirrored = createEngineData(fusion, engineData.defaultRates);
    const index = recipeUses(mirrored.recipes);
    expect(recipeUses(mirrored.recipes)).toBe(index);
    expect(recipeUses(engineData.recipes)).not.toBe(index);
    const uses = index.get(GROVE)!;
    expect(uses).toHaveLength(recipeUses(engineData.recipes).get(GROVE)!.length);
    expect(uses.map(keyOfUse).sort()).toEqual(pageRecipes(fusion, GROVE).sort());
    const kept = uses.filter((use) => use.output === output && keyOfUse(use) === keyOf(output, first[0], first[1], Number(quantity)));
    expect(kept).toHaveLength(1);
    expect(kept[0].recipe.inputs).toEqual(first);
    // The partner lists the pair once too.
    const partner = first[0] === GROVE ? first[1] : first[0];
    expect(index.get(partner)!.filter((use) => use.output === output && keyOfUse(use) === keyOfUse(kept[0]))).toHaveLength(1);
  });

  for (const { profile, params, sellPrices } of CASES) {
    it(`prices every use and result like the mockup: unitCost, held (X at the keep value), xPerShard, best, chosen, Bazaar — ${profile}`, async () => {
      const engine = new Engine(engineData);
      const ctx = engine.context(params, []).context;
      const { craftPenalty, crocodileMultiplier } = calculateMultipliers(params);
      for (const shardId of [GROVE, ANANKE, TIAMAT]) {
        const { result } = await run(engine, usesJob(params, shardId, { sellPrices }));
        const minX = ctx.minCosts.get(shardId)!;
        const fuseX = ctx.data.shards[shardId].fuse_amount;
        const lambda = mockupLambda(params, minX, 0.25, sellPrices?.[shardId]);
        expect(result.minCost, shardId).toBe(minX);
        expect(Number.isFinite(minX), shardId).toBe(true);
        expect(result.keepValue, shardId).toBe(lambda);
        expect(result.keepSource, shardId).toBe(params.rateAsCoinValue && sellPrices?.[shardId] ? "sell" : "share");

        // One recipeOptions per result, as the mockup asks: its unit costs, its first option (the result's usual way).
        const optionsOf = new Map([...result.results.keys()].map((output) => [output, recipeOptions(ctx, { shardId: output, currentRecipe: null })]));
        let compared = 0;
        for (const use of result.uses) {
          const option = optionsOf.get(use.output)!.find((o) => o.recipe === use.recipe)!;
          expect(use.unitCost, keyOfUse(use)).toBe(option.unitCost);
          const copies = Number(use.recipe.inputs[0] === shardId) + Number(use.recipe.inputs[1] === shardId);
          const effective = getEffectiveOutputQuantity(use.recipe, crocodileMultiplier);
          const subtraction = option.unitCost - ((minX - lambda) * fuseX * copies) / effective;
          const mockup = Number.isFinite(subtraction) ? Math.max(0, subtraction) : Infinity;
          if (Number.isFinite(mockup)) {
            expect(Math.abs(use.held - mockup), keyOfUse(use)).toBeLessThanOrEqual(1e-9 * Math.max(1, mockup));
            compared++;
          } else {
            expect(use.held, keyOfUse(use)).toBe(Infinity);
          }
          expect(use.held).toBeLessThanOrEqual(use.unitCost * (1 + 1e-12));
          expect(use.xPerShard).toBe((fuseX * copies) / effective);
          // Held, written out: the partner at its min cost (nothing when it is X again), every X at λ.
          const partnerCost = use.partner === shardId ? 0 : ctx.minCosts.get(use.partner)! * ctx.data.shards[use.partner].fuse_amount;
          expect(use.held).toBe((partnerCost + lambda * fuseX * copies + craftPenalty) / effective);
        }
        expect(compared, shardId).toBeGreaterThan(result.uses.length / 2);

        for (const [output, way] of result.results) {
          const [first] = optionsOf.get(output)!;
          expect(way.best.unitCost, output).toBe(first.unitCost);
          expect(way.best.recipe, output).toBe(first.recipe);
          expect(way.chosen, output).toBe(ctx.choices.get(output)!.recipe);
          const direct = getDirectCost(ctx.data.shards[output], params.rateAsCoinValue);
          expect(way.bazaar, output).toBe(params.rateAsCoinValue && Number.isFinite(direct) ? direct : null);
        }
      }
    });
  }

  it("X + X: both copies are yours (at λ), nothing else to pay for but the fusion", async () => {
    const engine = new Engine(engineData);
    for (const { params, sellPrices } of CASES) {
      const ctx = engine.context(params, []).context;
      const { craftPenalty, crocodileMultiplier } = calculateMultipliers(params);
      for (const shardId of [GROVE, ANANKE, TIAMAT]) {
        const { result } = await run(engine, usesJob(params, shardId, { sellPrices }));
        const doubles = result.uses.filter((use) => use.recipe.inputs[0] === shardId && use.recipe.inputs[1] === shardId);
        expect(doubles.length, shardId).toBeGreaterThan(0);
        const fuseX = ctx.data.shards[shardId].fuse_amount;
        for (const use of doubles) {
          const effective = getEffectiveOutputQuantity(use.recipe, crocodileMultiplier);
          expect(use.partner).toBe(shardId);
          expect(use.xPerShard).toBe((2 * fuseX) / effective);
          expect(use.held).toBe((result.keepValue * fuseX * 2 + craftPenalty) / effective);
          expect(use.unitCost).toBe((result.minCost * fuseX + result.minCost * fuseX + craftPenalty) / effective);
        }
      }
    }
  });

  it("values X as the calculator does: the share of its min cost, its sell price after tax, never above its min cost, 0 once its line is maxed", async () => {
    const engine = new Engine(engineData);
    const ironman = engine.context(PROFILES.ironman, []).context;
    const half = await run(engine, usesJob(PROFILES.ironman, GROVE, { keepValueShare: 0.5 }));
    expect(half.result).toMatchObject({ keepSource: "share", keepValue: 0.5 * ironman.minCosts.get(GROVE)! });

    const normal = engine.context(PROFILES.coin, []).context;
    const minTiamat = normal.minCosts.get(TIAMAT)!;
    const sold = await run(engine, usesJob(PROFILES.coin, TIAMAT, { sellPrices: { [TIAMAT]: minTiamat / 2 } }));
    expect(sold.result).toMatchObject({ keepSource: "sell", keepValue: (minTiamat / 2) * (1 - BAZAAR_SALE_TAX) });
    // Sells for more than another one costs: counted at what another one costs, so held = the usual unit cost.
    const dear = await run(engine, usesJob(PROFILES.coin, TIAMAT, { sellPrices: { [TIAMAT]: minTiamat * 10 } }));
    expect(dear.result).toMatchObject({ keepSource: "sell", keepValue: minTiamat });
    for (const use of dear.result.uses) {
      if (Number.isFinite(use.unitCost)) expect(Math.abs(use.held - use.unitCost)).toBeLessThanOrEqual(1e-9 * use.unitCost);
    }
    // Normal without a sell price for X: the share covers it (the calculator passes 0.25 there).
    const unsold = await run(engine, usesJob(PROFILES.coin, ANANKE, { sellPrices: {} }));
    expect(unsold.result).toMatchObject({ keepSource: "share", keepValue: 0.25 * normal.minCosts.get(ANANKE)! });

    // Every fusion line maxed: X has nothing left to be kept for.
    const maxedAll = new Map(Object.keys(engineData.fusionJson.shards).map((id) => [id, maxQuantityForRarity(engineData.fusionJson.shards[id].rarity)]));
    const { craftPenalty, crocodileMultiplier } = calculateMultipliers(PROFILES.ironman);
    const maxed = await run(engine, usesJob(PROFILES.ironman, GROVE, { ownedAttributes: maxedAll }));
    expect(maxed.result).toMatchObject({ keepSource: "maxed", keepValue: 0 });
    expect(ironman.freelyUsable(maxedAll).has(GROVE)).toBe(true);
    for (const use of maxed.result.uses) {
      const partnerCost = use.partner === GROVE ? 0 : ironman.minCosts.get(use.partner)! * ironman.data.shards[use.partner].fuse_amount;
      expect(use.held).toBe((partnerCost + craftPenalty) / getEffectiveOutputQuantity(use.recipe, crocodileMultiplier));
    }
  });

  it("reads the calculator's pick with recipe overrides, and stays finite on Normal when X itself isn't sold", async () => {
    const engine = new Engine(engineData);
    const plain = await run(engine, usesJob(PROFILES.ironman, GROVE));
    const [output, way] = [...plain.result.results].find(([id]) => engineData.recipes[id].length > 1)!;
    const pin = engineData.recipes[output].find((recipe) => !areRecipesEqual(recipe, way.chosen))!;
    const pinned = await run(engine, usesJob(PROFILES.ironman, GROVE, { overrides: [{ shardId: output, recipe: pin }] }));
    expect(pinned.stats.contextCreated).toBe(true);
    expect(pinned.result.results.get(output)!.chosen).toBe(pin);
    // A farm pin is read on a shard that can be farmed; on one these settings give no rate it can't apply (engine/pins.ts:
    // the engine keeps its own pick, the context of no pin).
    const { shards } = engine.context(PROFILES.ironman, []).context.data;
    const [farmable] = [...plain.result.results].find(([id]) => engineData.recipes[id].length > 1 && shards[id].rate > 0)!;
    const direct = await run(engine, usesJob(PROFILES.ironman, GROVE, { overrides: [{ shardId: farmable, recipe: null }] }));
    expect(direct.result.results.get(farmable)!.chosen).toBeNull();
    const [sourceless, sourcelessWay] = [...plain.result.results].find(([id]) => shards[id].rate <= 0)!;
    const skipped = await run(engine, usesJob(PROFILES.ironman, GROVE, { overrides: [{ shardId: sourceless, recipe: null }] }));
    expect(skipped.stats.contextCreated).toBe(false);
    expect(skipped.result.results.get(sourceless)!.chosen).toBe(sourcelessWay.chosen);

    // Normal, X not sold and not made (a shard no recipe makes, its price removed): the mockup's subtraction has nothing to
    // subtract from; held still prices the partner.
    const unsold = Object.keys(engineData.fusionJson.shards).find(
      (id) => (engineData.recipes[id]?.length ?? 0) === 0 && (recipeUses(engineData.recipes).get(id)?.length ?? 0) > 0,
    )!;
    expect(unsold).toBeDefined();
    const customRates = Object.fromEntries(Object.entries(coinValueRates()).filter(([id]) => id !== unsold));
    const params = makeParams({ rateAsCoinValue: true, customRates, craftPenalty: 1000 });
    const ctx = engine.context(params, []).context;
    const { result } = await run(engine, usesJob(params, unsold, { sellPrices: {} }));
    expect(result.minCost).toBe(Infinity);
    expect(result.keepValue).toBe(0);
    expect(result.uses.every((use) => use.unitCost === Infinity)).toBe(true);
    const partnersPriced = result.uses.filter((use) => use.partner !== unsold && Number.isFinite(ctx.minCosts.get(use.partner)!));
    expect(partnersPriced.length).toBeGreaterThan(0);
    for (const use of partnersPriced) expect(Number.isFinite(use.held), keyOfUse(use)).toBe(true);
  });

  it("answers an unknown shard with nothing", async () => {
    const { result } = await run(new Engine(engineData), usesJob(PROFILES.ironman, "not-a-shard"));
    expect(result).toMatchObject({ minCost: Infinity, keepValue: 0, keepSource: "share", uses: [] });
    expect(result.results.size).toBe(0);
  });

  it("is fast: in=grove (every result) well under 100 ms on a solved context, the index built once per recipe graph", async () => {
    const engine = new Engine(engineData);
    engine.context(PROFILES.ironman, []);
    engine.context(PROFILES.coin, []);
    // A fresh recipe graph: the first job also builds its reverse index.
    const fresh = createEngineData(loadFusionJson(), loadDefaultRates());
    const freshEngine = new Engine(fresh);
    freshEngine.context(PROFILES.ironman, []);
    const cold = await run(freshEngine, usesJob(PROFILES.ironman, GROVE));
    expect(cold.stats.contextCreated).toBe(false);
    expect(cold.stats.ms).toBeLessThan(250);

    for (const { params, sellPrices } of CASES) {
      const timings: number[] = [];
      for (let i = 0; i < 5; i++) {
        const { result, stats } = await run(engine, usesJob(params, GROVE, { sellPrices }));
        expect(stats.contextCreated).toBe(false);
        expect(result.results.size).toBeGreaterThan(100);
        timings.push(stats.ms);
      }
      expect(Math.min(...timings)).toBeLessThan(50);
    }
  });
});

describe("contexts", () => {
  const params = PROFILES.ironman;

  it("a target, quantity or inventory change reuses the context; a settings or override change solves a new one", async () => {
    const engine = new Engine(engineData);
    const single = (p: CalculationParams, target: string, quantity: number, overrides: RecipeOverride[] = []) =>
      run(engine, { kind: "single", params: p, overrides, target, quantity });

    expect((await single(params, "R13", 35)).stats.contextCreated).toBe(true);
    expect((await single(params, "L6", 24)).stats.contextCreated).toBe(false);
    expect((await single(params, "L6", 7)).stats.contextCreated).toBe(false);
    expect(
      (
        await run(engine, {
          kind: "inventory",
          params,
          overrides: [],
          target: "L6",
          quantity: 7,
          inventory: INVENTORY,
          ownedAttributes: new Map(),
          keepValueShare: 0.25,
        })
      ).stats.contextCreated,
    ).toBe(false);
    // Equal settings built separately (a fresh object, custom rates in another order) are the same context.
    expect((await single({ ...params, customRates: {} }, "R13", 1)).stats.contextCreated).toBe(false);

    expect((await single({ ...params, hunterFortune: 10 }, "R13", 35)).stats.contextCreated).toBe(true);
    expect((await single(params, "R13", 35, cycleOverrides.slice(0, 1))).stats.contextCreated).toBe(true);
    expect((await single(params, "R13", 35)).stats.contextCreated).toBe(false);
  });

  it("custom rates are keyed by value, not by insertion order", () => {
    const engine = new Engine(engineData);
    const a = engine.context({ ...params, customRates: { C1: 100, C2: 50 } }, []);
    const b = engine.context({ ...params, customRates: { C2: 50, C1: 100 } }, []);
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.context).toBe(a.context);
  });

  it(`keeps the ${MAX_CONTEXTS} most recently used contexts`, () => {
    const engine = new Engine(engineData);
    const settings = [0, 10, 20, 30, 40].map((hunterFortune) => ({ ...params, hunterFortune }));
    const first = engine.context(settings[0], []).context;
    settings.slice(1, MAX_CONTEXTS).forEach((p) => engine.context(p, []));
    // Touch the oldest so the second becomes least recently used.
    expect(engine.context(settings[0], []).created).toBe(false);
    engine.context(settings[MAX_CONTEXTS], []);

    expect(engine.contextKeys()).toHaveLength(MAX_CONTEXTS);
    expect(engine.context(settings[0], []).context).toBe(first);
    expect(engine.context(settings[1], []).created).toBe(true);
  });

  it("shares one recipe graph between all contexts, and one shard table between settings that only differ in craft penalty or overrides", () => {
    const engine = new Engine(engineData);
    const base = engine.context(params, []).context;
    const fortune = engine.context({ ...params, hunterFortune: 50 }, []).context;
    const penalty = engine.context({ ...params, craftPenalty: 5 }, []).context;
    const overridden = engine.context(params, cycleOverrides).context;

    expect(fortune.data.recipes).toBe(base.data.recipes);
    expect(fortune.data.shards).not.toBe(base.data.shards);
    expect(penalty.data).toBe(base.data);
    expect(overridden.data).toBe(base.data);
    expect(penalty.minCosts).not.toEqual(base.minCosts);
  });

  it("caches the freely usable shards per owned attributes, by value", () => {
    const engine = new Engine(engineData);
    const { context } = engine.context(params, []);
    const attributes = new Map([["C1", 64]]);
    const shards = context.freelyUsable(attributes);
    expect(context.freelyUsable(new Map(attributes))).toBe(shards);
    expect(context.freelyUsable(new Map())).not.toBe(shards);
    attributes.set("C2", 64);
    expect(context.freelyUsable(attributes)).not.toBe(shards);
  });

  it("is deterministic: a warm engine answers exactly like a fresh one", async () => {
    const jobs: EngineJob[] = [
      { kind: "single", params: PROFILES.maxed, overrides: [], target: "L6", quantity: 24 },
      {
        kind: "inventory",
        params: PROFILES.coin,
        overrides: [],
        target: "R13",
        quantity: 35,
        inventory: INVENTORY,
        ownedAttributes: new Map(),
        keepValueShare: 0.25,
        sellPrices: coinValueRates(),
      },
      {
        kind: "multi",
        params,
        overrides: [],
        targets: [
          { shard: "R8", quantity: 48 },
          { shard: "L6", quantity: 24 },
        ],
      },
      { kind: "single", params: CYCLE_PARAMS, overrides: cycleOverrides, target: "C1", quantity: 100 },
      { kind: "shardSheet", params: PROFILES.coin, overrides: [], shardId: "L15" },
      { kind: "shardSheet", params: CYCLE_PARAMS, overrides: cycleOverrides, shardId: "C1" },
      { kind: "shardUses", params: PROFILES.ironman, overrides: [], shardId: "C1", ownedAttributes: new Map(), keepValueShare: 0.25 },
      {
        kind: "shardUses",
        params: PROFILES.coin,
        overrides: [],
        shardId: "L6",
        ownedAttributes: new Map([["C1", 64]]),
        keepValueShare: 0.25,
        sellPrices: coinValueRates(),
      },
      { kind: "shardUses", params: CYCLE_PARAMS, overrides: cycleOverrides, shardId: "C4", ownedAttributes: new Map(), keepValueShare: 0.5 },
      {
        kind: "plan",
        params: PROFILES.maxed,
        overrides: [],
        targets: [
          { shard: "R8", quantity: 48 },
          { shard: "L6", quantity: 24 },
        ],
        inventory: INVENTORY,
        ownedAttributes: new Map([["C4", 96]]),
        keepValueShare: 0.25,
      },
    ];
    const warm = new Engine(engineData);
    for (const job of jobs) await warm.run(job);
    for (const job of [...jobs].reverse()) {
      const fresh = await new Engine(engineData).run(job);
      const again = await warm.run(job);
      expect(exact(again.result)).toBe(exact(fresh.result));
    }
  });

  it("builds Data per params without rebuilding recipes", () => {
    const a = dataForParams(engineData, params);
    const b = dataForParams(engineData, { ...params, hunterFortune: 99 });
    expect(a.recipes).toBe(engineData.recipes);
    expect(b.recipes).toBe(engineData.recipes);
  });
});
