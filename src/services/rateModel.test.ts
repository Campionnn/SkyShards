import { describe, expect, it } from "vitest";
import {
  KARMA,
  MAX_HUNTING_FORTUNE,
  MAX_KARMA_FORTUNE,
  MAX_SAFARI_HUNTING_FORTUNE,
  MODIFIERS,
  PYTHON_MIXED_CAP,
  SAFARI_HUNTING_FORTUNE,
  effectiveRate,
  getsHuntingFortune,
  huntingFortune,
  shardSource,
  type RateResult,
  type RateShard,
} from "./rateModel";
import { loadDefaultRates, loadFusionJson, makeParams } from "../test/fixtures";
import type { CalculationParams } from "../types/types";

/**
 * The rate model (revamp PLAN P3.3, audit §D.6), with the Hunting Fortune wiki page's
 * maxima as test vectors. Vectors that need a correction the model doesn't have yet are
 * `it.todo` with their correction class (research/revamp-audit/import-and-fortune.md §C.4).
 */

const fusionJson = loadFusionJson();
const defaultRates = loadDefaultRates();
const SHARD_IDS = Object.keys(fusionJson.shards);

const shardOf = (internalId: string): RateShard => {
  const id = SHARD_IDS.find((shardId) => fusionJson.shards[shardId].internal_id === internalId);
  if (!id) throw new Error(`no shard ${internalId}`);
  return { id, internal_id: internalId, rarity: fusionJson.shards[id].rarity };
};
const rateOf = (internalId: string, overrides: Partial<CalculationParams> = {}): RateResult => {
  const shard = shardOf(internalId);
  return effectiveRate(shard, defaultRates[shard.id], makeParams(overrides));
};
const baseOf = (internalId: string) => defaultRates[shardOf(internalId).id];

/** Every universal source, every attribute at 10, both Echoes. */
const MAXED: Partial<CalculationParams> = {
  hunterFortune: MAX_HUNTING_FORTUNE,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 10,
  leviathanLevel: 10,
  pythonLevel: 10,
  kingCobraLevel: 10,
  seaSerpentLevel: 10,
  tiamatLevel: 10,
  crocodileLevel: 10,
};

/** Hunted, not black hole: a Legendary charm shard (no karma), a Common lasso shard. */
const NESSIE = "SHARD_NESSIE";
const PHANPYRE = "SHARD_PHANPYRE";
/** Black-hole shards by what limits the farm (`limitedBy`): the black hole (full Python), both (capped), mob supply (none). */
const GLACITE_WALKER = "SHARD_GLACITE_WALKER";
const LAPIS_ZOMBIE = "SHARD_LAPIS_ZOMBIE";
const BOGGED = "SHARD_SEA_ARCHER";

/**
 * The breakdown on its own, folded the way the model documents it:
 * rate = override ?? base × Π(rate) × (1 + Σ(fortuneAdd) × Π(fortuneMult) / 100).
 */
const recompose = ({ breakdown }: RateResult): { rate: number; fortune: number } => {
  let rate = 0;
  let fortune = 0;
  let fortuneApplies = false;
  let override: number | null = null;
  for (const step of breakdown) {
    if (step.stage === "base") rate = step.value;
    else if (step.stage === "rate") rate *= step.value;
    else if (step.stage === "fortuneAdd") {
      fortune += step.value;
      fortuneApplies = true;
    } else if (step.stage === "fortuneMult") fortune *= step.value;
    else override = step.value;
  }
  if (fortuneApplies) rate = rate * (1 + fortune / 100);
  return { rate: override ?? rate, fortune };
};

describe("the wiki's Hunting Fortune maxima (vectors that hold for today's model)", () => {
  it("181 universal Hunting Fortune: a Legendary hunted shard (no karma) × 2.81", () => {
    expect(MAX_HUNTING_FORTUNE).toBe(181);
    const result = rateOf(NESSIE, MAXED);
    expect(result.fortune).toBe(181);
    expect(result.rate).toBeCloseTo(baseOf(NESSIE) * 2.81, 9);
  });

  it("karma at 10 is +20 / +20 / +10 / +10 / 0 by rarity, and Echo doesn't scale it", () => {
    expect(MAX_KARMA_FORTUNE).toEqual({ common: 20, uncommon: 20, rare: 10, epic: 10, legendary: 0 });
    expect(rateOf(PHANPYRE, { newtLevel: 10 }).fortune).toBe(20);
    expect(rateOf(PHANPYRE, { newtLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 }).fortune).toBe(20);
  });

  it("King Cobra X with both Echoes is +13%, of the whole sum, karma included: (181 + 20) × 1.13", () => {
    const result = rateOf(BOGGED, MAXED);
    expect(result.fortune).toBeCloseTo((181 + 20) * 1.13, 9);
    expect(result.rate).toBeCloseTo(baseOf(BOGGED) * (1 + ((181 + 20) * 1.13) / 100), 9);
    // King Cobra alone (no Echo): +10%.
    expect(rateOf(BOGGED, { hunterFortune: 100, kingCobraLevel: 10 }).fortune).toBeCloseTo(110, 9);
  });

  it("Python X with both Echoes: ×1.65 on black-hole-limited shards (≈), none off the black hole", () => {
    const python = { pythonLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 };
    expect(rateOf(GLACITE_WALKER, python).rate).toBeCloseTo(baseOf(GLACITE_WALKER) * 1.65, 9);
    expect(rateOf(PHANPYRE, python).rate).toBe(baseOf(PHANPYRE));
    expect(rateOf(GLACITE_WALKER, python).breakdown.find((step) => step.id === "python")?.label).toBe("Python 10 (≈)");
  });

  it("a shop shard is unaffected by any profile", () => {
    expect(shardSource("SHARD_CROW")?.rateMethod).toBe("shop");
    const everything = { ...MAXED, frogBonus: true, noWoodenBait: true, excludeChameleon: true, kuudraTier: "t5" as const };
    expect(rateOf("SHARD_CROW", everything).rate).toBe(baseOf("SHARD_CROW"));
    expect(rateOf("SHARD_CROW", everything).fortune).toBe(0);
  });

  it("Kraken comes from Kuudra (T5: 1.5 shards per 125 s) and gets no fortune", () => {
    const result = rateOf("SHARD_KRAKEN", { ...MAXED, kuudraTier: "t5", moneyPerHour: Infinity });
    expect(result.base).toBeCloseTo(43.2, 9);
    expect(result.rate).toBeCloseTo(43.2, 9);
    expect(result.breakdown.map((step) => step.id)).toEqual(["baseRate", "kraken"]);
  });

  it("No Wooden Bait keeps 5% (Shinyfish 10%) of the bait shards, before fortune", () => {
    expect(rateOf("SHARD_SILENTDEPTH", { noWoodenBait: true, hunterFortune: 100 }).rate).toBeCloseTo(baseOf("SHARD_SILENTDEPTH") * 0.05 * 2, 9);
    expect(rateOf("SHARD_SHINYFISH", { noWoodenBait: true, hunterFortune: 100 }).rate).toBeCloseTo(baseOf("SHARD_SHINYFISH") * 0.1 * 2, 9);
  });

  it("Exclude Chameleon makes it unfarmable, even with a custom rate", () => {
    const chameleon = shardOf("SHARD_CHAMELEON");
    expect(rateOf("SHARD_CHAMELEON", { excludeChameleon: true }).rate).toBe(0);
    expect(rateOf("SHARD_CHAMELEON", { excludeChameleon: true, customRates: { [chameleon.id]: 50 } }).rate).toBe(0);
  });

  it("a custom rate replaces the base and still gets every modifier; a fusion-only shard's custom rate counts as hunted", () => {
    const phanpyre = shardOf(PHANPYRE);
    const result = rateOf(PHANPYRE, { hunterFortune: 100, customRates: { [phanpyre.id]: 500 } });
    expect(result.breakdown[0]).toMatchObject({ id: "customRate", value: 500 });
    expect(result.rate).toBe(1000);
    // Grove (C1) is fusion only: no table entry.
    expect(shardSource("SHARD_GROVE")).toBeUndefined();
    expect(getsHuntingFortune(null)).toBe(true);
    expect(rateOf("SHARD_GROVE", { hunterFortune: 100, customRates: { C1: 3 } })).toMatchObject({ rate: 6, method: null });
  });
});

describe("the breakdown", () => {
  const PROFILES: Partial<CalculationParams>[] = [
    {},
    MAXED,
    { ...MAXED, frogBonus: true, kingCobraLevel: 100, hunterFortune: 300 },
    { ...MAXED, noWoodenBait: true, excludeChameleon: true, kuudraTier: "t5", moneyPerHour: 50_000_000 },
    { hunterFortune: 37.5, salamanderLevel: 3, pythonLevel: 7, seaSerpentLevel: 4, customRates: { C1: 12, R49: 7, L4: 2, C4: 0, R24: 5 } },
  ];

  it("recomposes every shard's rate and fortune exactly", () => {
    const wrong: string[] = [];
    for (const profile of PROFILES) {
      const params = makeParams(profile);
      for (const id of SHARD_IDS) {
        const shard = fusionJson.shards[id];
        const result = effectiveRate({ id, internal_id: shard.internal_id, rarity: shard.rarity }, defaultRates[id], params);
        const again = recompose(result);
        if (!Object.is(again.rate, result.rate) || !Object.is(again.fortune, result.fortune)) wrong.push(`${id}: ${result.rate} vs ${again.rate}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("lists only steps that change something, each with a label", () => {
    const params = makeParams(MAXED);
    for (const id of SHARD_IDS) {
      const shard = fusionJson.shards[id];
      const { breakdown } = effectiveRate({ id, internal_id: shard.internal_id, rarity: shard.rarity }, defaultRates[id], params);
      for (const step of breakdown) {
        expect(step.label, `${id} ${step.id}`).not.toBe("");
        if (step.stage === "rate" || step.stage === "fortuneMult") expect(step.value, `${id} ${step.id}`).not.toBe(1);
        if (step.stage === "fortuneAdd") expect(step.value, `${id} ${step.id}`).not.toBe(0);
      }
    }
  });

  it("huntingFortune() is the fortune effectiveRate applies, whatever the rate", () => {
    const params = makeParams(MAXED);
    for (const id of SHARD_IDS) {
      const shard = { id, internal_id: fusionJson.shards[id].internal_id, rarity: fusionJson.shards[id].rarity };
      const result = effectiveRate(shard, defaultRates[id], params);
      if (result.rate > 0 && result.base > 0) expect(huntingFortune(shard, params), id).toBe(result.fortune);
    }
    // Silentdepth with no rate at all still has its bait fortune (Materials Needed's Forest Essence estimate).
    expect(huntingFortune(shardOf("SHARD_SILENTDEPTH"), makeParams({ ...MAXED, customRates: { R29: 0 } }))).toBe(181 + 10);
  });

  it("names every rule once; legendaries have no karma", () => {
    const ids = MODIFIERS.map((modifier) => modifier.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(KARMA.legendary).toBeNull();
  });
});

describe("corrections the model doesn't make yet (owner decision D6, one commit per class)", () => {
  it.todo("C10: 244.08 = (181 + 10 bestiary + 5 Large Pocket Black Hole + 20 karma) × 1.13 on a Common Combat black-hole shard");
  it.todo("C10: 232.78 = (181 + 5 Large Pocket Black Hole + 20 karma) × 1.13 without the bestiary");
  it.todo("C10: 223.5 = 181 + 10 Gigantic Fishing Net + 2.5 Sticky + 20 karma + 10 bestiary on a Common Water net shard");
  it.todo("C9: Python from each farm's measured mob supply (cap = supply ÷ black-hole capacity, with D16 rates), not the flat ×1.65 / ×1.325 / ×1 classes");
});

describe("corrections made (audit §C.4, owner decision D6 2026-12-05)", () => {
  const ratesWith = (overrides: Partial<CalculationParams>) => {
    const params = makeParams(overrides);
    return SHARD_IDS.map(
      (id) => effectiveRate({ id, internal_id: fusionJson.shards[id].internal_id, rarity: fusionJson.shards[id].rarity }, defaultRates[id], params).rate,
    );
  };

  it("C11: the Frog pet no longer multiplies any rate (perk reworked 2026-08-11)", () => {
    expect(ratesWith({ ...MAXED, frogBonus: true })).toEqual(ratesWith(MAXED));
    expect(ratesWith({ frogBonus: true })).toEqual(ratesWith({}));
  });

  it("C1: no shop, collection, dungeon, slayer, boss, crafted or Crop Analyzer shard gets Hunting Fortune (Eel counts as shop)", () => {
    const NOT_HUNTED = new Set(["shop", "collection", "dungeon", "slayer", "boss", "crafted", "crop_analyzer"]);
    const notHunted = SHARD_IDS.filter((id) => NOT_HUNTED.has(shardSource(fusionJson.shards[id].internal_id)?.rateMethod ?? "") && defaultRates[id] > 0);
    const names = notHunted.map((id) => fusionJson.shards[id].name);
    expect(names).toEqual(
      expect.arrayContaining(["Crocodile", "Eel", "Scarf", "Thorn", "Inferno Demonlord", "Crow", "Flora", "Cocoaleech", "End Stone Protector"]),
    );
    const maxed = { ...MAXED, kuudraTier: "t5" as const };
    for (const id of notHunted) {
      const shard = { id, internal_id: fusionJson.shards[id].internal_id, rarity: fusionJson.shards[id].rarity };
      expect(effectiveRate(shard, defaultRates[id], makeParams(maxed)).rate, id).toBe(defaultRates[id]);
    }
    // The multi-method picks the owner kept as they were (D6): XYZ and Beeheemoth still count as lasso.
    expect(rateOf("SHARD_XYZ", MAXED).rate).toBeCloseTo(baseOf("SHARD_XYZ") * 2.91, 9);
    expect(rateOf("SHARD_BEEHEEMOTH", MAXED).rate).toBeCloseTo(baseOf("SHARD_BEEHEEMOTH") * 2.91, 9);
  });

  it("C3: the Tikis, Inkling (the old C8 entry) and Howling Spirit are black-hole rates: King Cobra; Python only on Howling Spirit (capped, D6 follow-up)", () => {
    for (const internalId of ["SHARD_CHEEKY_TIKI", "SHARD_SNEAKY_TIKI", "SHARD_SHRIEKY_TIKI", "SHARD_NIGHT_SQUID", "SHARD_HOWLING_SPIRIT"]) {
      const result = rateOf(internalId, MAXED);
      expect(result.method, internalId).toBe("black_hole");
      expect(result.fortune, internalId).toBeCloseTo((181 + 20) * 1.13, 9);
      expect(
        result.breakdown.some((step) => step.id === "python"),
        internalId,
      ).toBe(internalId === "SHARD_HOWLING_SPIRIT");
    }
    expect(rateOf("SHARD_HOWLING_SPIRIT", MAXED).rate).toBeCloseTo(850 * 1.325 * (1 + (201 * 1.13) / 100), 6);
    // The other black-hole-catchable shards keep today's method (owner, D6): no King Cobra.
    expect(rateOf("SHARD_HARPY", MAXED).fortune).toBe(201);
    expect(rateOf("SHARD_BARBARIAN_DUKE_X", MAXED).fortune).toBe(191);
  });

  it("C4: Dumpster Diver, Thyst and Titanoboa are no longer black-hole rates: no King Cobra, Thyst no Python", () => {
    for (const internalId of ["SHARD_DUMPSTER_DIVER", "SHARD_THYST", "SHARD_TITANOBOA"]) {
      const result = rateOf(internalId, MAXED);
      expect(result.method, internalId).not.toBe("black_hole");
      expect(
        result.breakdown.filter((step) => step.id === "kingCobra" || step.id === "python"),
        internalId,
      ).toEqual([]);
    }
    expect(rateOf("SHARD_DUMPSTER_DIVER", MAXED).rate).toBeCloseTo(baseOf("SHARD_DUMPSTER_DIVER") * 3.01, 9);
    expect(rateOf("SHARD_THYST", MAXED).rate).toBeCloseTo(baseOf("SHARD_THYST") * 2.91, 9);
    expect(rateOf("SHARD_TITANOBOA", MAXED).rate).toBeCloseTo(baseOf("SHARD_TITANOBOA") * 2.81, 9);
  });

  it("C5: Hivethief (a lasso critter) gets Hunting Fortune; Hummingbird (a Tree-Gift shard item) doesn't (the old R64 entry)", () => {
    expect(rateOf("SHARD_HIVETHIEF", MAXED).rate).toBeCloseTo(baseOf("SHARD_HIVETHIEF") * 2.91, 9);
    expect(rateOf("SHARD_HUMMINGBIRD", MAXED).rate).toBe(baseOf("SHARD_HUMMINGBIRD"));
  });

  it("C7: Queen Bee (Honeyhives lost Hunting Fortune on 2026-08-24) gets none; Honeybuzz keeps its lasso rate (D6)", () => {
    expect(rateOf("SHARD_QUEEN_BEE", MAXED).rate).toBe(baseOf("SHARD_QUEEN_BEE"));
    expect(rateOf("SHARD_HONEYBUZZ", MAXED).rate).toBeCloseTo(baseOf("SHARD_HONEYBUZZ") * 3.01, 9);
  });

  it("C8: No Wooden Bait leaves Dreadwing alone (not a bait catch); Piranha and Stingray stay off the bait list (D6)", () => {
    for (const internalId of ["SHARD_DREADWING", "SHARD_PIRANHA", "SHARD_STINGRAY"]) {
      expect(rateOf(internalId, { noWoodenBait: true }).rate, internalId).toBe(baseOf(internalId));
    }
    expect(rateOf("SHARD_SILENTDEPTH", { noWoodenBait: true }).rate).toBeCloseTo(baseOf("SHARD_SILENTDEPTH") * 0.05, 9);
  });

  it("C2: a Critter Safari shard gets only Safari Hunting Fortune (wiki max 69), no flat Hunting Fortune or karma", () => {
    expect(SAFARI_HUNTING_FORTUNE.reduce((sum, { bonus }) => sum + bonus, 0)).toBe(69);
    expect(MAX_SAFARI_HUNTING_FORTUNE).toBe(34);
    const flitter = baseOf("SHARD_FLITTER");
    expect(rateOf("SHARD_FLITTER", MAXED).rate).toBe(flitter);
    expect(rateOf("SHARD_FLITTER", { ...MAXED, safariFortune: 34 }).rate).toBeCloseTo(flitter * 1.34, 9);
    expect(rateOf("SHARD_FLITTER", { ...MAXED, safariFortune: 69 })).toMatchObject({ fortune: 69, method: "safari" });
    // Safari Hunting Fortune touches nothing else.
    expect(rateOf(PHANPYRE, { safariFortune: 69 }).rate).toBe(baseOf(PHANPYRE));
    expect(rateOf(BOGGED, { safariFortune: 69 }).rate).toBe(baseOf(BOGGED));
  });
});

describe("D6 follow-up (2026-12-06): Python only where the black hole is the bottleneck (research/fortune/python-review.md)", () => {
  const PYTHON_X: Partial<CalculationParams> = { pythonLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 };
  const pythonStep = (internalId: string, overrides: Partial<CalculationParams>) =>
    rateOf(internalId, overrides).breakdown.find((step) => step.id === "python");

  it("D6 follow-up: black-hole-limited farms get full Python, ×1.65 at Python X with both Echoes (Glacite Walker, Ghost, Drowned)", () => {
    for (const internalId of [GLACITE_WALKER, "SHARD_GHOST", "SHARD_DROWNED"]) {
      expect(shardSource(internalId)?.limitedBy, internalId).toBe("black_hole");
      expect(rateOf(internalId, PYTHON_X).rate, internalId).toBeCloseTo(baseOf(internalId) * 1.65, 9);
    }
    // Drowned gained it: Python on the rate, King Cobra on the fortune (rare: +10 karma).
    expect(rateOf("SHARD_DROWNED", MAXED).rate).toBeCloseTo(baseOf("SHARD_DROWNED") * 1.65 * (1 + ((181 + 10) * 1.13) / 100), 9);
  });

  it("D6 follow-up: farms limited by both get Python up to ×1.325, half its +65 % (Lapis Zombie, Howling Spirit, Hellwisp)", () => {
    expect(PYTHON_MIXED_CAP).toBe(1.325);
    for (const internalId of [LAPIS_ZOMBIE, "SHARD_HOWLING_SPIRIT", "SHARD_HELLWISP"]) {
      expect(shardSource(internalId)?.limitedBy, internalId).toBe("both");
      expect(rateOf(internalId, PYTHON_X).rate, internalId).toBeCloseTo(baseOf(internalId) * 1.325, 9);
    }
    expect(pythonStep(LAPIS_ZOMBIE, PYTHON_X)?.label).toBe("Python 10 (≈, capped: mob supply)");
    // Under the cap it helps fully: Python 5 without Echo is ×1.25, as on a black-hole-limited farm.
    expect(rateOf(LAPIS_ZOMBIE, { pythonLevel: 5 }).rate).toBeCloseTo(baseOf(LAPIS_ZOMBIE) * 1.25, 9);
    expect(rateOf(GLACITE_WALKER, { pythonLevel: 5 }).rate).toBeCloseTo(baseOf(GLACITE_WALKER) * 1.25, 9);
    expect(pythonStep(LAPIS_ZOMBIE, { pythonLevel: 5 })?.label).toBe("Python 5 (≈)");
  });

  it("D6 follow-up: mob-supply-limited farms get no Python (Yog and Magma Slug lost it; Bogged, a sea creature, never had it)", () => {
    for (const internalId of ["SHARD_YOG", "SHARD_MAGMA_SLUG", BOGGED]) {
      expect(shardSource(internalId)?.limitedBy, internalId).toBe("mob_supply");
      expect(rateOf(internalId, PYTHON_X).rate, internalId).toBe(baseOf(internalId));
      expect(pythonStep(internalId, MAXED), internalId).toBeUndefined();
    }
  });
});
