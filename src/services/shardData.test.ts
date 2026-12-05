import { describe, expect, it } from "vitest";
import { buildData } from "./shardData";
import { BLACK_HOLE_SHARD, NO_FORTUNE_SHARDS, WOODEN_BAIT_SHARDS } from "../constants";
import { compareShardKeys } from "../utilities/shardKeys";
import { coinValueRates, loadDefaultRates, loadFusionJson, makeParams, roundSig } from "../test/fixtures";
import type { CalculationParams } from "../types/types";

/**
 * Each rate modifier in `buildData`, one at a time against the base (revamp plan P1.4).
 *
 * The snapshots list exactly which shards a modifier touches and by what factor. Several
 * of those lists are hand-maintained today (NO_FORTUNE_SHARDS, BLACK_HOLE_SHARD,
 * WOODEN_BAIT_SHARDS) and known to be partly wrong; the shard-source/fortune standard
 * will correct them in reviewed snapshot changes. The explicit assertions pin the
 * formulas, relative to rates.json so a rate update doesn't break them.
 */

const fusionJson = loadFusionJson();
const defaultRates = loadDefaultRates();
const SHARD_IDS = Object.keys(fusionJson.shards).sort(compareShardKeys);

/** Effective rate of every shard for these params. */
const ratesFor = (overrides: Partial<CalculationParams> = {}): Record<string, number> => {
  const { shards } = buildData(fusionJson, defaultRates, makeParams(overrides));
  return Object.fromEntries(Object.entries(shards).map(([shardId, shard]) => [shardId, shard.rate]));
};

const BASE = ratesFor();

const effectOf = (before: number, after: number): string | null => {
  if (after === before) return null;
  if (before === 0) return `0 → ${roundSig(after)}`;
  if (after === 0) return "→ 0";
  return `×${roundSig(after / before)}`;
};

/** Touched shards grouped by effect: `{ "×1.2": "3: C1 C2 C3" }`. */
const effects = (after: Record<string, number>, before: Record<string, number> = BASE): Record<string, string> => {
  const groups: Record<string, string[]> = {};
  for (const shardId of SHARD_IDS) {
    const effect = effectOf(before[shardId], after[shardId]);
    if (effect) (groups[effect] ??= []).push(shardId);
  }
  return Object.fromEntries(Object.entries(groups).map(([effect, ids]) => [effect, `${ids.length}: ${ids.join(" ")}`]));
};

const touched = (after: Record<string, number>, before: Record<string, number> = BASE) => SHARD_IDS.filter((shardId) => after[shardId] !== before[shardId]);

/** The level that adds fortune to each rarity, and how much it adds at level 10. Legendaries have none. */
const RARITY_PET = {
  common: ["newtLevel", 20],
  uncommon: ["salamanderLevel", 20],
  rare: ["lizardKingLevel", 10],
  epic: ["leviathanLevel", 10],
} as const;

describe("buildData base rates", () => {
  it("are rates.json as-is with default params (0 for shards it doesn't list)", () => {
    for (const shardId of SHARD_IDS) {
      expect(BASE[shardId], shardId).toBe(defaultRates[shardId] ?? 0);
    }
    // Ids in rates.json that aren't shards don't create shards.
    expect(Object.keys(BASE).sort(compareShardKeys)).toEqual(SHARD_IDS);
  });

  // Today: E29 in BLACK_HOLE_SHARD, L48 and L51 in NO_FORTUNE_SHARDS. Harmless (they match
  // nothing), but a sign the lists drifted from the data; the shard-source table replaces them.
  it("documents hand-list entries that are not shards in fusion-data.json", () => {
    const unknown = (ids: readonly string[]) => ids.filter((shardId) => !fusionJson.shards[shardId]);
    expect({
      BLACK_HOLE_SHARD: unknown(Object.keys(BLACK_HOLE_SHARD)),
      NO_FORTUNE_SHARDS: unknown(NO_FORTUNE_SHARDS),
      WOODEN_BAIT_SHARDS: unknown(WOODEN_BAIT_SHARDS),
    }).toMatchSnapshot();
  });
});

describe("which shards each modifier touches", () => {
  const MODIFIERS: [name: string, params: Partial<CalculationParams>, base: Partial<CalculationParams>][] = [
    ["Hunting Fortune 100", { hunterFortune: 100 }, {}],
    ["Newt 10 (+20 fortune on commons)", { newtLevel: 10 }, {}],
    ["Salamander 10 (+20 fortune on uncommons)", { salamanderLevel: 10 }, {}],
    ["Lizard King 10 (+10 fortune on rares)", { lizardKingLevel: 10 }, {}],
    ["Leviathan 10 (+10 fortune on epics)", { leviathanLevel: 10 }, {}],
    ["Python 10 (black-hole rate bonus)", { pythonLevel: 10 }, {}],
    ["King Cobra 10 on Hunting Fortune 100 (black-hole fortune bonus)", { hunterFortune: 100, kingCobraLevel: 10 }, { hunterFortune: 100 }],
    ["Sea Serpent 10 + Tiamat 10 on Python 10", { pythonLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 }, { pythonLevel: 10 }],
    ["Exclude Wooden Bait", { noWoodenBait: true }, {}],
    ["Kuudra T5 (Kraken)", { kuudraTier: "t5" }, {}],
    ["Exclude Chameleon", { excludeChameleon: true }, {}],
  ];

  it.each(MODIFIERS)("%s", (_, params, base) => {
    expect(effects(ratesFor(params), ratesFor(base))).toMatchSnapshot();
  });

  it("Hunting Fortune skips these farmable shards (NO_FORTUNE_SHARDS)", () => {
    const fortune = ratesFor({ hunterFortune: 100 });
    expect(SHARD_IDS.filter((shardId) => BASE[shardId] > 0 && fortune[shardId] === BASE[shardId]).join(" ")).toMatchSnapshot();
  });

  it("Frog multiplies the same shards as Hunting Fortune, by 1.1", () => {
    const frog = ratesFor({ frogBonus: true });
    expect(touched(frog)).toEqual(touched(ratesFor({ hunterFortune: 100 })));
    expect(Object.keys(effects(frog))).toEqual(["×1.1"]);
  });

  it("each rarity pet touches only its own rarity", () => {
    for (const [rarity, [level]] of Object.entries(RARITY_PET)) {
      const ids = touched(ratesFor({ [level]: 10 }));
      expect(ids.length, level).toBeGreaterThan(0);
      expect(ids.filter((shardId) => fusionJson.shards[shardId].rarity !== rarity)).toEqual([]);
    }
  });

  it.each<[string, Partial<CalculationParams>]>([
    ["King Cobra 10 without any fortune", { kingCobraLevel: 10 }],
    ["Sea Serpent 10 alone", { seaSerpentLevel: 10 }],
    ["Tiamat 10 alone", { tiamatLevel: 10 }],
    ["Crocodile 10 (scales reptile recipes, not rates)", { crocodileLevel: 10 }],
    ["a craft penalty", { craftPenalty: 30 }],
    ["Money per Hour without a Kuudra tier", { moneyPerHour: 0 }],
    ["a custom Kuudra time without a Kuudra tier", { customKuudraTime: true, kuudraTimeSeconds: 40 }],
  ])("%s touches no rate", (_, params) => {
    expect(touched(ratesFor(params))).toEqual([]);
  });
});

describe("fortune formulas", () => {
  const farmable = (rarity: string) =>
    SHARD_IDS.find((id) => fusionJson.shards[id].rarity === rarity && BASE[id] > 0 && !NO_FORTUNE_SHARDS.includes(id) && !(id in BLACK_HOLE_SHARD))!;
  const common = farmable("common");
  const epic = farmable("epic");
  const legendary = farmable("legendary");

  it("rate × (1 + fortune / 100), with the rarity pet's bonus added to the fortune", () => {
    const rates = ratesFor({ hunterFortune: 100, newtLevel: 10, leviathanLevel: 5 });
    expect(rates[common]).toBeCloseTo(BASE[common] * (1 + (100 + 20) / 100), 9);
    expect(rates[epic]).toBeCloseTo(BASE[epic] * (1 + (100 + 5) / 100), 9);
    // No legendary pet.
    expect(rates[legendary]).toBeCloseTo(BASE[legendary] * 2, 9);
  });

  it("Frog multiplies the rate before fortune applies (×1.1 either way)", () => {
    expect(ratesFor({ frogBonus: true, hunterFortune: 100 })[common]).toBeCloseTo(BASE[common] * 1.1 * 2, 9);
  });

  it("black-hole shards: Python adds 5% rate per level, King Cobra 1% fortune per level, both scaled by Sea Serpent and Tiamat", () => {
    const farmableBlackHole = (python: boolean) =>
      SHARD_IDS.find((id) => BLACK_HOLE_SHARD[id] === python && BASE[id] > 0 && !NO_FORTUNE_SHARDS.includes(id) && fusionJson.shards[id].rarity in RARITY_PET)!;
    const withPython = farmableBlackHole(true);
    const withoutPython = farmableBlackHole(false);

    // Python 10: +50% rate on Python black-hole shards only.
    expect(ratesFor({ pythonLevel: 10 })[withPython]).toBeCloseTo(BASE[withPython] * 1.5, 9);
    expect(ratesFor({ pythonLevel: 10 })[withoutPython]).toBe(BASE[withoutPython]);
    // Sea Serpent 10 scales it by 1 + 20% × Tiamat (1 + 50% at Tiamat 10): 0.5 × 1.3.
    expect(ratesFor({ pythonLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 })[withPython]).toBeCloseTo(BASE[withPython] * (1 + 0.5 * 1.3), 9);
    // King Cobra 10 multiplies the fortune (the rarity pet's included) by 1.1, on every black-hole shard.
    const [petLevel, petFortune] = RARITY_PET[fusionJson.shards[withoutPython].rarity as keyof typeof RARITY_PET];
    expect(ratesFor({ hunterFortune: 100, kingCobraLevel: 10, [petLevel]: 10 })[withoutPython]).toBeCloseTo(
      BASE[withoutPython] * (1 + ((100 + petFortune) * 1.1) / 100),
      9,
    );
  });

  it("custom rates replace rates.json and still get fortune; 0 makes a shard unfarmable", () => {
    const crafted = SHARD_IDS.find((id) => BASE[id] === 0 && !NO_FORTUNE_SHARDS.includes(id) && !(id in BLACK_HOLE_SHARD))!;
    const customRates = { [common]: 500, [epic]: 0, [crafted]: 3, NOT_A_SHARD: 9 };

    // Only the listed shards change; an id that isn't a shard is ignored.
    expect(touched(ratesFor({ customRates }))).toEqual([common, epic, crafted].sort(compareShardKeys));
    expect(ratesFor({ customRates })).toMatchObject({ [common]: 500, [epic]: 0, [crafted]: 3 });
    expect(ratesFor({ customRates }).NOT_A_SHARD).toBeUndefined();
    expect(ratesFor({ customRates, hunterFortune: 100 })).toMatchObject({ [common]: 1000, [epic]: 0, [crafted]: 6 });
  });
});

describe("wooden bait", () => {
  it("keeps 10% of Shinyfish and 5% of the other wooden-bait shards, before fortune", () => {
    const rates = ratesFor({ noWoodenBait: true, hunterFortune: 100 });
    for (const shardId of WOODEN_BAIT_SHARDS.filter((id) => BASE[id] > 0)) {
      const kept = shardId === "L23" ? 0.1 : 0.05;
      const fortune = NO_FORTUNE_SHARDS.includes(shardId) ? 1 : 2;
      expect(rates[shardId], shardId).toBeCloseTo(BASE[shardId] * kept * fortune, 9);
    }
  });
});

describe("Kraken (L15) from Kuudra", () => {
  const kraken = (overrides: Partial<CalculationParams>) => ratesFor(overrides).L15;

  it.each<[CalculationParams["kuudraTier"], number]>([
    ["none", 0],
    ["t1", 3600 / (60 + 25)],
    ["t2", 3600 / (60 + 25)],
    ["t3", 3600 / (60 + 25)],
    ["t4", (1.25 * 3600) / (60 + 25)],
    ["t5", (1.5 * 3600) / (100 + 25)],
  ])("tier %s, key cost ignored: %d per hour", (kuudraTier, expected) => {
    expect(kraken({ kuudraTier, moneyPerHour: Infinity })).toBeCloseTo(expected, 9);
  });

  it("converts the key cost into run time at Money per Hour; null means ignore, 0 means unaffordable", () => {
    expect(kraken({ kuudraTier: "t5", moneyPerHour: 10_000_000 })).toBeCloseTo((1.5 * 3600) / (125 + (2_328_000 / 10_000_000) * 3600), 9);
    expect(kraken({ kuudraTier: "t5", moneyPerHour: null })).toBeCloseTo(43.2, 9);
    // Not 0: a cost of ~1.85e8 hours per shard, so it is never chosen but still "farmable".
    expect(kraken({ kuudraTier: "t5", moneyPerHour: 0 })).toBeCloseTo((1.5 * 3600) / (125 + 1e12), 20);
    expect(kraken({ kuudraTier: "t5", moneyPerHour: 0 })).toBeGreaterThan(0);
  });

  it("uses the custom completion time only when the toggle is on and a time is set", () => {
    expect(kraken({ kuudraTier: "t5", customKuudraTime: true, kuudraTimeSeconds: 40 })).toBeCloseTo((1.5 * 3600) / (40 + 25), 9);
    expect(kraken({ kuudraTier: "t5", customKuudraTime: true, kuudraTimeSeconds: null })).toBeCloseTo(43.2, 9);
    expect(kraken({ kuudraTier: "t5", customKuudraTime: false, kuudraTimeSeconds: 40 })).toBeCloseTo(43.2, 9);
  });

  it("ignores fortune, and a custom Kraken rate replaces Kuudra unless it is 0", () => {
    expect(kraken({ kuudraTier: "t5", hunterFortune: 300, frogBonus: true })).toBeCloseTo(43.2, 9);
    expect(kraken({ kuudraTier: "t5", customRates: { L15: 5 } })).toBe(5);
    expect(kraken({ kuudraTier: "t5", customRates: { L15: 0 } })).toBeCloseTo(43.2, 9);
  });
});

describe("Exclude Chameleon", () => {
  it("makes Chameleon (L4) unfarmable, even with a custom rate", () => {
    expect(ratesFor({ excludeChameleon: true }).L4).toBe(0);
    expect(ratesFor({ excludeChameleon: true, customRates: { L4: 50 } }).L4).toBe(0);
  });
});

describe("coin mode (Normal profile)", () => {
  const prices = coinValueRates();

  it("uses the price as the rate, Infinity when there is none", () => {
    const rates = ratesFor({ rateAsCoinValue: true, customRates: prices });
    for (const shardId of SHARD_IDS) {
      expect(rates[shardId], shardId).toBe(prices[shardId] ?? Infinity);
    }
  });

  it("ignores every time-mode modifier, Exclude Chameleon included", () => {
    const plain = ratesFor({ rateAsCoinValue: true, customRates: prices });
    const everything = ratesFor({
      rateAsCoinValue: true,
      customRates: prices,
      hunterFortune: 300,
      frogBonus: true,
      newtLevel: 10,
      salamanderLevel: 10,
      lizardKingLevel: 10,
      leviathanLevel: 10,
      pythonLevel: 10,
      kingCobraLevel: 10,
      seaSerpentLevel: 10,
      tiamatLevel: 10,
      noWoodenBait: true,
      excludeChameleon: true,
      kuudraTier: "t5",
      moneyPerHour: 1_000_000,
    });
    expect(everything).toEqual(plain);
  });
});

describe("recipes", () => {
  it("do not depend on the params", () => {
    const base = buildData(fusionJson, defaultRates, makeParams());
    const maxed = buildData(
      fusionJson,
      defaultRates,
      makeParams({ crocodileLevel: 10, hunterFortune: 300, rateAsCoinValue: true, customRates: coinValueRates() }),
    );
    expect(maxed.recipes).toEqual(base.recipes);
  });

  it("are tagged reptile exactly when an input is in a Reptile family", () => {
    const { recipes } = buildData(fusionJson, defaultRates, makeParams());
    for (const [output, list] of Object.entries(recipes)) {
      for (const recipe of list) {
        const expected = recipe.inputs.some((input) => fusionJson.shards[input].family.includes("Reptile"));
        if (recipe.isReptile !== expected) throw new Error(`${output} <- ${recipe.inputs.join("+")}: isReptile ${recipe.isReptile}`);
      }
    }
  });
});
