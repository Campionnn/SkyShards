import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calculateInventory, calculateStandard, hasTarget, isTargetChange, type RunCallbacks, type StandardOutcome } from "../pages/calculator/calculations";
import { remainingToMax } from "../components/calculator/targetQuantity";
import { maxQuantityForRarity } from "../constants";
import { DataService } from "./dataService";
import { calculateMultipliers, getEffectiveOutputQuantity } from "./fusionMath";
import { FakeStorage, coinValueRates, installInProcessEngineWorker, loadFusionJson, makeForm, roundSig } from "../test/fixtures";
import type { CalculationFormData } from "../schemas";
import type { CalculationResult, Data, InventoryRecipeTree } from "../types/types";

/**
 * User-visible characterization goldens (revamp plan P1.1).
 *
 * These pin what the calculator page *prints*, not how the engine gets there: the
 * summary cards, the "Materials Needed" badge and grid, the multi-shard usage
 * breakdown and the "Inventory Shards Used" list. The full trees and min costs are
 * already pinned by calculationService/invCalculationService tests; engine v2 may
 * restructure those, but for the same settings these numbers must not move (or move
 * only in a reviewed snapshot change, see calculator-audit §5.2).
 *
 * Everything goes through the functions the page calls (`calculateStandard` and
 * `calculateInventory` in pages/calculator/calculations.ts), so the form -> params
 * mapping, engineClient and the worker protocol, the multi-shard merge and `combineResults`
 * all run as shipped. The engine worker runs in-process (`installInProcessEngineWorker`), the Bazaar is
 * the deterministic `coinValueRates()` fixture, and localStorage is empty.
 *
 * Units: Ironman figures are hours, Normal-profile figures are coins. Floats are
 * rounded to 6 significant figures (`roundSig`); counts are exact. `coinValueRates()`
 * only prices farmable shards, so a crafted target has no Bazaar price and its "Total
 * Coins Saved" is Infinity (what the page computes for a shard missing from the Bazaar).
 */

const fusionJson = loadFusionJson();
const label = (shardId: string) => `${shardId} ${fusionJson.shards[shardId].name}`;

/** The three ways people use the calculator. */
const PROFILES = {
  /** A first visit: Ironman, nothing levelled, 0.8 s per craft. */
  "ironman default": makeForm(),
  /** What the "Max Stats" button sets: all universal Hunting Fortune (181), every shard level 10, Kuudra T5. */
  "ironman maxed": makeForm({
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
  }),
  /** Normal profile: Bazaar buy-order prices (here `coinValueRates()`), 1000 coins per craft. */
  "normal coin": makeForm({ ironManView: false, craftPenalty: 1000 }),
} satisfies Record<string, CalculationFormData>;

type ProfileName = keyof typeof PROFILES;
const PROFILE_NAMES = Object.keys(PROFILES) as ProfileName[];

/**
 * One target of each shape, with how many of it the player already fused (which sets
 * the "remaining" quantity the calculator defaults to when the shard is picked).
 */
const TARGETS = [
  /** Farmed directly in every profile. */
  { id: "C4", kind: "direct", owned: 40 },
  /** The deepest chosen chain in the data (7 fusions, ~2,300 crafts for 35). */
  { id: "R13", kind: "deep chain", owned: 13 },
  /** Made by a reptile recipe (2 per craft, ×1.2 with Crocodile 10), so it over-produces. */
  { id: "R8", kind: "reptile", owned: 30 },
  /** A legendary five fusions deep, mixing reptile and plain recipes. */
  { id: "L6", kind: "legendary", owned: 7 },
] as const;

const OWNED_ATTRIBUTES = new Map<string, number>(TARGETS.map(({ id, owned }) => [id, owned]));

/** The quantities the UI offers: typed 1, the default "remaining to max" on pick, and the Max button. */
const quantitiesFor = (shardId: string) => {
  const rarity = fusionJson.shards[shardId].rarity;
  return [
    { quantity: 1, how: "1" },
    { quantity: remainingToMax(rarity, OWNED_ATTRIBUTES.get(shardId)), how: "remaining" },
    { quantity: maxQuantityForRarity(rarity), how: "max" },
  ];
};

const runCallbacks = (): RunCallbacks => ({ signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });

type Totals = Pick<CalculationResult, "timePerShard" | "totalTime" | "totalShardsProduced" | "craftsNeeded" | "craftTime">;

/**
 * ResultSummaryCards, in display order, one "Label: value" line per card. `targetKey`
 * is the shard whose price "Total Coins Saved" uses.
 */
const summaryCards = (result: Totals, data: Data, targetKey: string, ironman: boolean, materialsOnly = false, coinsSaved?: number): string[] => {
  const unit = ironman ? " h" : " coins";
  const cards: string[] = [];
  if (ironman) {
    if (!materialsOnly) cards.push(`Time per Shard: ${roundSig(result.timePerShard)} h`);
    cards.push(`Total Time: ${roundSig(result.totalTime)} h`);
  } else {
    if (!materialsOnly) cards.push(`Cost per Shard: ${roundSig(result.timePerShard)} coins`);
    cards.push(`Total Cost: ${roundSig(result.totalTime)} coins`);
    cards.push(`Total Coins Saved: ${roundSig(coinsSaved ?? result.totalShardsProduced * (data.shards[targetKey]?.rate ?? 0) - result.totalTime)} coins`);
  }
  cards.push(`Shards Produced: ${roundSig(result.totalShardsProduced)}`);
  cards.push(`Total Fusions: ${result.craftsNeeded}x (${roundSig(result.craftTime)}${unit})`);
  return cards;
};

/**
 * The "Materials Needed" grid, one line per material: Ironman shows rate/hr and the
 * time to farm, Normal the coins and the unit price. The UI sorts by quantity only
 * (stable, so ties follow tree order); ties are broken by id here so an engine that
 * walks the tree differently doesn't churn the snapshot.
 */
const materialLines = (totalQuantities: Map<string, number>, data: Data, ironman: boolean) =>
  [...totalQuantities]
    .sort(([idA, qtyA], [idB, qtyB]) => qtyB - qtyA || idA.localeCompare(idB))
    .map(([shardId, quantity]) => {
      const { rate } = data.shards[shardId];
      return ironman
        ? `${roundSig(quantity)}x ${label(shardId)} · ${roundSig(rate)}/hr · ${roundSig(quantity / rate)} h`
        : `${roundSig(quantity)}x ${label(shardId)} · ${roundSig(quantity * rate)} coins · ${roundSig(rate)} per`;
    });

/** The badge next to "Materials Needed": "36x Lizard King · 15 crafts". */
const targetBadge = (produced: number, targetName: string, craftsNeeded: number) => {
  const crafts = Math.floor(craftsNeeded);
  return `${Math.floor(produced)}x ${targetName}${craftsNeeded > 0 ? ` · ${crafts} craft${crafts > 1 ? "s" : ""}` : ""}`;
};

const standardView = ({ result, data, targetShardKey, targetShardName }: StandardOutcome, ironman: boolean) => ({
  cards: summaryCards(result, data, targetShardKey, ironman),
  materials: {
    badge: targetBadge(result.totalShardsProduced, targetShardName, result.craftsNeeded),
    list: materialLines(result.totalQuantities, data, ironman),
  },
});

/** Sum of what the materials grid lists plus the craft penalty: what "Total" should add up to. */
const materialsCost = (result: Totals & { totalQuantities: Map<string, number> }, data: Data, coinMode: boolean) => {
  let total = result.craftTime;
  for (const [shardId, quantity] of result.totalQuantities) {
    const { rate } = data.shards[shardId];
    total += coinMode ? quantity * rate : quantity / rate;
  }
  return total;
};

const standard = async (form: CalculationFormData): Promise<StandardOutcome> => {
  const outcome = await calculateStandard(form, {}, [], runCallbacks());
  if (!outcome) throw new Error(`no result for ${form.shard || form.selectedShardKeys?.join(",")}`);
  return outcome;
};

beforeAll(async () => {
  FakeStorage.install();
  await installInProcessEngineWorker(() => import("../workers/engine.worker"));
  const bazaar = coinValueRates();
  vi.spyOn(DataService.getInstance(), "loadShardCosts").mockImplementation(async () => bazaar);
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("single target: summary cards and materials", () => {
  for (const profile of PROFILE_NAMES) {
    describe(profile, () => {
      for (const { id, kind } of TARGETS) {
        for (const { quantity, how } of quantitiesFor(id)) {
          it(`${label(id)} (${kind}) ×${quantity} (${how})`, async () => {
            const form = { ...PROFILES[profile], shard: fusionJson.shards[id].name, quantity };
            const outcome = await standard(form);
            const { result, data, params } = outcome;

            expect(outcome.targetShardKey).toBe(id);
            expect(standardView(outcome, form.ironManView)).toMatchSnapshot();

            // Why the numbers hang together: the total is exactly the listed materials plus
            // the craft penalty, the per-shard figure divides it by what is produced, and a
            // recipe over-produces by less than one craft's output.
            expect(result.totalTime).toBeCloseTo(materialsCost(result, data, !form.ironManView), 6);
            expect(result.timePerShard).toBeCloseTo(result.totalTime / result.totalShardsProduced, 9);
            expect(result.totalShardsProduced).toBeGreaterThanOrEqual(quantity);
            const root = result.tree!;
            if (root.method === "recipe") {
              expect(result.totalShardsProduced - quantity).toBeLessThan(
                getEffectiveOutputQuantity(root.recipe, calculateMultipliers(params).crocodileMultiplier),
              );
            } else {
              expect(result.totalShardsProduced).toBe(quantity);
            }
          });
        }
      }
    });
  }
});

/** Multi-shard mode as the multi-select modal stores it: selected keys plus per-shard quantities. */
const multiForm = (profile: ProfileName, selection: [shardId: string, quantity: number | undefined][]): CalculationFormData => ({
  ...PROFILES[profile],
  materialsOnly: true,
  selectedShardKeys: selection.map(([shardId]) => shardId),
  shardQuantities: selection.filter(([, quantity]) => quantity !== undefined).map(([shardId, quantity]) => ({ shard: { id: shardId }, quantity: quantity! })),
});

const MULTI_SETS: { profile: ProfileName; title: string; selection: [string, number | undefined][] }[] = [
  {
    profile: "ironman default",
    title: "R8 ×48 + L6 ×24 (sharing C11)",
    selection: [
      ["R8", 48],
      ["L6", 24],
    ],
  },
  {
    // Six targets (written for the old design, which split them over four workers and
    // merged each worker's breakdown; the engine now does all six in one request).
    profile: "ironman maxed",
    title: "C4 ×96, R13 ×10, R8 ×48, L6 ×24, E30 ×32, R54 ×48",
    selection: [
      ["C4", 96],
      ["R13", 10],
      ["R8", 48],
      ["L6", 24],
      ["E30", 32],
      ["R54", 48],
    ],
  },
  {
    // R13 has no stored quantity: it is calculated ×1, but "Shards Produced" only sums
    // the stored quantities (25, not 26).
    profile: "normal coin",
    title: "R13 (no quantity), R8 ×20, L6 ×5",
    selection: [
      ["R13", undefined],
      ["R8", 20],
      ["L6", 5],
    ],
  },
];

/** A tree's quantity; a split node (inventory trees) adds up its parts. */
const treeQuantity = (tree: InventoryRecipeTree | null | undefined): number | undefined =>
  tree == null ? undefined : Array.isArray(tree) ? tree.reduce((sum, part) => sum + (treeQuantity(part) ?? 0), 0) : tree.quantity;

/** Multi-shard "Total Coins Saved": every selected shard's produced value at its own price, minus the total cost. */
const multiCoinsSaved = (result: Totals, perShardResults: StandardOutcome["perShardResults"], data: Data) => {
  let value = 0;
  for (const [shardId, shardResult] of perShardResults) value += shardResult.totalShardsProduced * (data.shards[shardId]?.rate ?? 0);
  return value - result.totalTime;
};

/** What multi-shard mode prints: the combined cards and materials, the per-material usage breakdown and the per-shard picker. */
const multiView = ({ result, data, targetShardName, targetShardKey, perShardResults }: StandardOutcome, ironman: boolean) => {
  const breakdown = result.materialBreakdown!;
  const usage = Object.fromEntries(
    [...result.totalQuantities.keys()].sort().map((materialId) => {
      const perTarget = [...(breakdown.get(materialId) ?? new Map<string, number>())];
      const total = perTarget.reduce((sum, [, quantity]) => sum + quantity, 0);
      const rows = perTarget
        .sort(([idA, qtyA], [idB, qtyB]) => qtyB - qtyA || idA.localeCompare(idB))
        .map(([targetId, quantity]) => `${label(targetId)} ${roundSig(quantity)} (${((quantity / total) * 100).toFixed(1)}%)`);
      return [label(materialId), rows.join(" · ")];
    }),
  );

  return {
    // On a Normal profile "Total Coins Saved" adds up every selected shard's produced value at
    // its own price, minus the total cost: the sum of the per-shard cards (CalculationResults).
    cards: summaryCards(result, data, targetShardKey, ironman, true, multiCoinsSaved(result, perShardResults, data)),
    materials: {
      badge: targetBadge(result.totalShardsProduced, targetShardName, result.craftsNeeded),
      list: materialLines(result.totalQuantities, data, ironman),
    },
    usage,
    // The "View Fusion Tree" picker (each shard's total, shown as time even in coin
    // mode) and the summary cards shown for the picked shard.
    perTarget: Object.fromEntries(
      [...perShardResults].map(([shardId, shardResult]) => [
        `${label(shardId)} ×${treeQuantity(shardResult.tree)}`,
        summaryCards(shardResult, data, shardId, ironman),
      ]),
    ),
  };
};

/** The combined materials are what the per-shard results farm, and the breakdown accounts for every material exactly once per target. */
const expectBreakdownConsistent = ({ result, perShardResults }: StandardOutcome) => {
  const breakdown = result.materialBreakdown!;
  for (const [materialId, quantity] of result.totalQuantities) {
    const fromTargets = [...breakdown.get(materialId)!.values()].reduce((sum, q) => sum + q, 0);
    expect(fromTargets, materialId).toBe(quantity);
    for (const [targetId, targetQuantity] of breakdown.get(materialId)!) {
      expect(perShardResults.get(targetId)!.totalQuantities.get(materialId), `${materialId} for ${targetId}`).toBe(targetQuantity);
    }
  }
};

describe("multi-shard (materials only)", () => {
  for (const { profile, title, selection } of MULTI_SETS) {
    it(`${profile} · ${title}`, async () => {
      const form = multiForm(profile, selection);
      const outcome = await standard(form);
      const { result, perShardResults } = outcome;

      expect(multiView(outcome, form.ironManView)).toMatchSnapshot();

      // The combined figures are the plain sums of the per-shard results...
      const perShard = [...perShardResults.values()];
      expect([...perShardResults.keys()]).toEqual(form.selectedShardKeys);
      expect(result.craftsNeeded).toBe(perShard.reduce((sum, r) => sum + r.craftsNeeded, 0));
      expect(result.totalTime).toBeCloseTo(
        perShard.reduce((sum, r) => sum + r.totalTime, 0),
        6,
      );
      // ...and the breakdown accounts for every material exactly once per target.
      expectBreakdownConsistent(outcome);
    });
  }

  it("normal coin · Total Coins Saved with every selected shard priced (each at its own price)", async () => {
    // coinValueRates() only prices farmed shards; here the crafted targets get Bazaar prices too.
    const prices: Record<string, number> = { ...coinValueRates(), R13: 400_000, R8: 30_000, L6: 1_500_000 };
    vi.mocked(DataService.getInstance().loadShardCosts).mockImplementationOnce(async () => prices);
    const form = multiForm("normal coin", [
      ["R13", 10],
      ["R8", 20],
      ["L6", 5],
    ]);
    const outcome = await standard(form);
    const { cards, perTarget } = multiView(outcome, false);
    expect({ cards, perTarget }).toMatchSnapshot();

    // The combined figure is the sum of the per-shard cards, not every shard at the first one's price (before: §5.1).
    const { result, perShardResults } = outcome;
    const perShardSaved = [...perShardResults].reduce((sum, [shardId, r]) => sum + r.totalShardsProduced * prices[shardId] - r.totalTime, 0);
    expect(multiCoinsSaved(result, perShardResults, outcome.data)).toBeCloseTo(perShardSaved, 3);
    expect(Math.abs(perShardSaved - (result.totalShardsProduced * prices.R13 - result.totalTime))).toBeGreaterThan(1);
  });
});

/**
 * One inventory for every inventory case: raw materials, crafted intermediates (C35,
 * E6, R42), copies of a target (R8, which the calculation consumes: calculator-audit
 * B10), plenty of something that is only partly needed (U20), one disabled shard
 * (E33, needed by L6) and one no standard tree uses (U8). The alternative-recipe pass
 * still feeds U8 (and spare R8) into other recipes in several cases; whether that is
 * worth what it burns is calculator-audit B1, not checked here.
 */
const INVENTORY = new Map<string, number>([
  ["C4", 500],
  ["C11", 200],
  ["C35", 6],
  ["E6", 3],
  ["E33", 10],
  ["R6", 100],
  ["R8", 5],
  ["R42", 40],
  ["U8", 7],
  ["U20", 1000],
  ["U59", 50],
]);
const DISABLED = new Set(["E33"]);
const INVENTORY_INPUTS = { inventory: INVENTORY, disabledShards: DISABLED, ownedAttributes: OWNED_ATTRIBUTES };

/** ShardsUsed: every enabled owned shard the plan dips into, most used first. */
const shardsUsedLines = (remaining: Map<string, number>) =>
  [...INVENTORY]
    .filter(([shardId]) => !DISABLED.has(shardId))
    .map(([shardId, total]) => ({ shardId, total, used: total - (remaining.get(shardId) ?? 0) }))
    .filter(({ used }) => used > 0)
    .sort((a, b) => b.used - a.used || a.shardId.localeCompare(b.shardId))
    .map(({ shardId, total, used }) => `${used}x ${label(shardId)} · ${total - used} left · ${used} of ${total}`);

/** Ledger: nothing negative, nothing gained, nothing that wasn't usable. */
const expectLedgerKept = (remaining: Map<string, number>) => {
  for (const [shardId, left] of remaining) {
    expect(DISABLED.has(shardId), `${shardId} is disabled`).toBe(false);
    expect(left, shardId).toBeGreaterThanOrEqual(0);
    expect(left, shardId).toBeLessThanOrEqual(INVENTORY.get(shardId)!);
  }
};

describe("inventory mode (Use Inventory)", () => {
  for (const profile of PROFILE_NAMES) {
    describe(profile, () => {
      for (const { id, kind } of TARGETS) {
        const quantity = remainingToMax(fusionJson.shards[id].rarity, OWNED_ATTRIBUTES.get(id));

        it(`${label(id)} (${kind}) ×${quantity} (remaining)`, async () => {
          const form = { ...PROFILES[profile], shard: fusionJson.shards[id].name, quantity };
          const ironman = form.ironManView;
          const outcome = await calculateInventory(form, {}, [], INVENTORY_INPUTS, runCallbacks());
          const { result, data } = outcome!;
          const remaining = result.remainingInventory!;

          expect({
            // BUG(B7): "Shards Produced" is the requested quantity here, while the standard
            // result reports the reptile over-production, so the per-shard figure differs
            // for the same plan.
            // BUG(§5.1 coins saved): "Total Coins Saved" ignores the value of the inventory consumed.
            cards: summaryCards(result, data, id, ironman),
            materials:
              result.totalQuantities.size > 0
                ? {
                    badge: targetBadge(result.totalShardsProduced, form.shard, result.craftsNeeded),
                    list: materialLines(result.totalQuantities, data, ironman),
                  }
                : "hidden: nothing left to farm or buy",
            shardsUsed: shardsUsedLines(remaining),
          }).toMatchSnapshot();

          expectLedgerKept(remaining);
          // Owning shards never makes the plan cost more than ignoring them.
          const plain = await standard(form);
          expect(result.totalTime).toBeLessThanOrEqual(plain.result.totalTime * (1 + 1e-12));
        });
      }
    });
  }
});

/**
 * Multi-shard mode with Use Inventory (P3.2, plan Stage A): every selected shard drawn
 * from ONE inventory, so a shard owned once is used once (calculator-audit M1/M2; before,
 * multi-shard mode ignored the inventory). Same selections and inventory as above.
 */
describe("multi-shard with Use Inventory (one shared inventory)", () => {
  for (const { profile, title, selection } of MULTI_SETS) {
    it(`${profile} · ${title}`, async () => {
      const form = multiForm(profile, selection);
      const outcome = (await calculateStandard(form, {}, [], runCallbacks(), INVENTORY_INPUTS))!;
      const { result, perShardResults } = outcome;
      const remaining = outcome.remainingInventory!;

      expect({ ...multiView(outcome, form.ironManView), shardsUsed: shardsUsedLines(remaining) }).toMatchSnapshot();

      expectLedgerKept(remaining);
      expectBreakdownConsistent(outcome);
      // Per-shard figures add up exactly to the totals (one plan, split by target)...
      const perShard = [...perShardResults.values()];
      expect([...perShardResults.keys()]).toEqual(form.selectedShardKeys);
      expect(result.craftsNeeded).toBe(perShard.reduce((sum, r) => sum + r.craftsNeeded, 0));
      expect(result.totalTime).toBeCloseTo(
        perShard.reduce((sum, r) => sum + r.totalTime, 0),
        6,
      );
      // ...the inventory used is what the trees take from it, counted once across shards...
      const leaves = new Map<string, number>();
      const collect = (tree: InventoryRecipeTree | null) => {
        if (!tree) return;
        if (Array.isArray(tree)) return tree.forEach(collect);
        if (tree.method === "inventory") leaves.set(tree.shard, (leaves.get(tree.shard) ?? 0) + tree.quantity);
        else if (tree.method === "recipe") tree.inputs.forEach(collect);
        else if (tree.method === "cycle") [tree.inputRecipe, ...tree.cycleInputs].forEach(collect);
      };
      perShard.forEach((shardResult) => collect(shardResult.tree));
      for (const [shardId, owned] of INVENTORY) {
        if (DISABLED.has(shardId)) continue;
        expect(leaves.get(shardId) ?? 0, shardId).toBe(owned - (remaining.get(shardId) ?? 0));
      }
      // ...and owning shards never makes the selection cost more than ignoring them.
      const plain = await standard(form);
      expect(result.totalTime).toBeLessThanOrEqual(plain.result.totalTime * (1 + 1e-12));
    });
  }
});

describe("what counts as a target", () => {
  it("resolves the shard by name, case-insensitively, and returns nothing for unknown names", async () => {
    const form = PROFILES["ironman default"];
    expect((await calculateStandard({ ...form, shard: "lizard king", quantity: 2 }, {}, [], runCallbacks()))?.targetShardKey).toBe("R8");
    expect(await calculateStandard({ ...form, shard: "Not A Shard", quantity: 2 }, {}, [], runCallbacks())).toBeNull();
    expect(await calculateStandard({ ...form, shard: "", quantity: 2 }, {}, [], runCallbacks())).toBeNull();
    expect(await calculateStandard({ ...form, materialsOnly: true, selectedShardKeys: [] }, {}, [], runCallbacks())).toBeNull();
  });

  it.each<[string, Partial<CalculationFormData>, boolean]>([
    ["a shard name", { shard: "Lizard King" }, true],
    ["a blank name", { shard: "  " }, false],
    ["multi-shard with a selection", { materialsOnly: true, selectedShardKeys: ["R8"] }, true],
    ["multi-shard without a selection", { materialsOnly: true, selectedShardKeys: [] }, false],
  ])("hasTarget: %s", (_, patch, expected) => {
    expect(hasTarget(makeForm(patch))).toBe(expected);
  });

  it("isTargetChange: shard, quantity, mode and selection are immediate; settings are not", () => {
    const base = makeForm({ shard: "Lizard King", quantity: 18, selectedShardKeys: ["R8"] });
    expect(isTargetChange(base, { ...base, shard: "Tiamat" })).toBe(true);
    expect(isTargetChange(base, { ...base, quantity: 48 })).toBe(true);
    expect(isTargetChange(base, { ...base, materialsOnly: true })).toBe(true);
    expect(isTargetChange(base, { ...base, selectedShardKeys: ["R8", "L6"] })).toBe(true);
    expect(isTargetChange(base, { ...base, hunterFortune: 181, crocodileLevel: 10 })).toBe(false);
  });
});
