import { describe, expect, it } from "vitest";
import { buildData, shardRate } from "./shardData";
import { calculateMultipliers } from "./fusionMath";
import { KUUDRA_DOWNTIME_SECONDS, KUUDRA_RUNS } from "../constants/kuudra";
import { coinValueRates, loadDefaultRates, loadFusionJson, makeParams } from "../test/fixtures";
import type { CalculationParams, Shard } from "../types/types";

/**
 * TEMPORARY parity test for the shard-source table + rate model (revamp PLAN P3.3, audit
 * §D.5 step 1): routing buildData through services/rateModel.ts must not move a single
 * rate. The old implementation is frozen below exactly as it was in shardData.ts and
 * constants/shards.ts at 47b23b0, and every shard's rate must be identical (Object.is)
 * for the golden scenarios and a seeded random sweep of params.
 *
 * Delete this file with the first fortune correction commit: from then on the numbers
 * move on purpose and the golden snapshots say by how much.
 */

const LEGACY_NO_FORTUNE_SHARDS: readonly string[] = ["C19", "U4", "U16", "U28", "R24", "R25", "R27", "R60", "R64", "L4", "L15", "L30", "L33", "L48", "L51"];
const LEGACY_WOODEN_BAIT_SHARDS: readonly string[] = ["R29", "L23", "R59", "R23", "R49"];
const LEGACY_BLACK_HOLE_SHARD: Readonly<Record<string, boolean>> = {
  L47: false,
  L27: false,
  L26: false,
  L17: false,
  E33: true,
  E29: false,
  E20: false,
  E18: true,
  E17: false,
  E14: false,
  R56: false,
  R49: false,
  R42: false,
  R39: true,
  R38: false,
  R36: true,
  R31: true,
  R21: false,
  R18: false,
  R6: true,
  U38: true,
  U36: true,
  U33: true,
  U32: true,
  U30: false,
  U29: false,
  U27: false,
  U18: true,
  U15: true,
  U12: true,
  C36: true,
  C33: true,
  C30: true,
  C27: false,
  C21: true,
  C20: false,
  C15: true,
  C14: false,
  C12: true,
  C9: true,
  C8: false,
};

const legacyKuudraRate = (kuudraTier: string, moneyPerHour: number, customTimeSeconds: number | null): number => {
  const tier = KUUDRA_RUNS[kuudraTier];
  if (!tier) return 0;
  const runTime = customTimeSeconds !== null ? customTimeSeconds : tier.baseTime;
  const totalTime = runTime + KUUDRA_DOWNTIME_SECONDS;
  let costTime: number;
  if (moneyPerHour === Infinity) {
    costTime = 0;
  } else if (moneyPerHour === 0) {
    costTime = 1e12;
  } else {
    costTime = (tier.cost / moneyPerHour) * 3600;
  }
  return tier.multiplier * (3600 / (totalTime + costTime));
};

const legacyFortune = (rate: number, shardId: string, shard: Shard, params: CalculationParams, multipliers: ReturnType<typeof calculateMultipliers>) => {
  const rarityBonuses = {
    common: 2 * params.newtLevel,
    uncommon: 2 * params.salamanderLevel,
    rare: params.lizardKingLevel,
    epic: params.leviathanLevel,
    legendary: 0,
  };
  let effectiveFortune = params.hunterFortune + (rarityBonuses[shard.rarity] || 0);
  if (params.frogBonus) {
    rate *= 1.1;
  }
  if (shardId in LEGACY_BLACK_HOLE_SHARD) {
    if (LEGACY_BLACK_HOLE_SHARD[shardId]) {
      rate *= 1 + multipliers.pythonMultiplier;
    }
    effectiveFortune *= 1 + multipliers.kingCobraMultiplier;
  }
  return rate * (1 + effectiveFortune / 100);
};

const legacyRate = (shardId: string, shard: Shard, defaultRates: Record<string, number>, params: CalculationParams): number => {
  const multipliers = calculateMultipliers(params);
  if (params.rateAsCoinValue) {
    return params.customRates[shardId] ?? Infinity;
  }
  let rate = params.customRates[shardId] ?? defaultRates[shardId] ?? 0;
  if (shardId === "L15" && rate === 0) {
    const moneyPerHour = params.moneyPerHour ?? Infinity;
    rate = legacyKuudraRate(params.kuudraTier, moneyPerHour, params.customKuudraTime ? params.kuudraTimeSeconds : null);
  }
  if (rate > 0) {
    if (params.noWoodenBait && LEGACY_WOODEN_BAIT_SHARDS.includes(shardId)) {
      rate *= shardId === "L23" ? 0.1 : 0.05;
    }
    if (!LEGACY_NO_FORTUNE_SHARDS.includes(shardId)) {
      rate = legacyFortune(rate, shardId, shard, params, multipliers);
    }
  }
  if (params.excludeChameleon && shardId === "L4") {
    rate = 0;
  }
  return rate;
};

const fusionJson = loadFusionJson();
const defaultRates = loadDefaultRates();
const SHARD_IDS = Object.keys(fusionJson.shards);

/** Shards whose rate differs from the frozen implementation, as `id: new vs old`. */
const mismatches = (params: CalculationParams, rateOf: (shardId: string) => number): string[] =>
  SHARD_IDS.flatMap((shardId) => {
    const actual = rateOf(shardId);
    const expected = legacyRate(shardId, fusionJson.shards[shardId], defaultRates, params);
    return Object.is(actual, expected) ? [] : [`${shardId}: ${actual} vs ${expected}`];
  });

/** Through buildData, as the engine sees it. */
const buildDataMismatches = (params: CalculationParams): string[] => {
  const { shards } = buildData(fusionJson, defaultRates, params);
  return mismatches(params, (shardId) => shards[shardId].rate);
};

/** Through shardRate (what buildData stores per shard), without rebuilding the recipes every time. */
const shardRateMismatches = (params: CalculationParams): string[] => {
  const multipliers = calculateMultipliers(params);
  return mismatches(params, (shardId) => shardRate(shardId, fusionJson.shards[shardId], defaultRates[shardId], params, multipliers));
};

/** The golden scenarios of calculationService.test.ts, plus what "Max Stats" sets. */
const SCENARIOS: Record<string, Partial<CalculationParams>> = {
  default: {},
  maxed: {
    hunterFortune: 300,
    frogBonus: true,
    newtLevel: 10,
    salamanderLevel: 10,
    lizardKingLevel: 10,
    leviathanLevel: 10,
    pythonLevel: 10,
    kingCobraLevel: 100,
    seaSerpentLevel: 10,
    tiamatLevel: 10,
    crocodileLevel: 10,
  },
  coinValue: { rateAsCoinValue: true, customRates: coinValueRates(), craftPenalty: 1000 },
  kuudraAndBait: { kuudraTier: "t5", moneyPerHour: 50_000_000, noWoodenBait: true, excludeChameleon: true },
  "max stats": {
    hunterFortune: 181,
    newtLevel: 10,
    salamanderLevel: 10,
    lizardKingLevel: 10,
    leviathanLevel: 10,
    pythonLevel: 10,
    kingCobraLevel: 10,
    seaSerpentLevel: 10,
    tiamatLevel: 10,
    kuudraTier: "t5",
  },
};

/** mulberry32: a small seeded PRNG, so the sweep is the same on every run. */
const prng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * Always in the custom-rate draw: the shards with a rule of their own (Kraken, Chameleon,
 * Shinyfish, Dreadwing), no-fortune shards without a base rate (Arachne, Wither), a
 * fusion-only shard (Grove), the id-drift pairs (Inkling/Dumpster Diver, Hivethief/Hummingbird)
 * and a Python black-hole shard (Ghost).
 */
const SPECIAL = ["L15", "L4", "L23", "R49", "R24", "R60", "C1", "C32", "C8", "R64", "R37", "E33"];
const PRICES = coinValueRates();

const randomParams = (random: () => number): CalculationParams => {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)];
  const level = () => pick([0, 0, 1, 5, 10, 10, Math.floor(random() * 11), NaN]);
  const amount = () => pick([0, 0, 1, 181, 300, -10, 1e-9, random() * 400, Math.round(random() * 400), NaN, Infinity]);
  const coin = random() < 0.1;
  const customRates: Record<string, number> = {};
  if (coin) {
    for (const [shardId, price] of Object.entries(PRICES)) if (random() < 0.9) customRates[shardId] = price;
  } else {
    for (const shardId of [...SPECIAL, ...SHARD_IDS.filter(() => random() < 0.05)]) {
      if (random() < 0.5) customRates[shardId] = pick([0, -5, 1e-6, 3, random() * 1000, Infinity]);
    }
  }
  return makeParams({
    customRates,
    hunterFortune: amount(),
    excludeChameleon: random() < 0.3,
    frogBonus: random() < 0.3,
    newtLevel: level(),
    salamanderLevel: level(),
    lizardKingLevel: level(),
    leviathanLevel: level(),
    pythonLevel: level(),
    kingCobraLevel: pick([0, 5, 10, 100, Math.floor(random() * 11)]),
    seaSerpentLevel: level(),
    tiamatLevel: level(),
    crocodileLevel: level(),
    kuudraTier: pick(["none", "t1", "t2", "t3", "t4", "t5"] as const),
    moneyPerHour: pick([null, Infinity, 0, 1_000_000, random() * 1e8]),
    customKuudraTime: random() < 0.4,
    kuudraTimeSeconds: pick([null, 40, random() * 300]),
    noWoodenBait: random() < 0.4,
    rateAsCoinValue: coin,
    craftPenalty: random() * 60,
  });
};

describe("rate model parity with the old hand lists (temporary)", () => {
  it.each(Object.entries(SCENARIOS))("every shard's rate is unchanged: %s", (_, overrides) => {
    expect(buildDataMismatches(makeParams(overrides))).toEqual([]);
  });

  it("every shard's rate is unchanged for 2,000 random params (seeded)", () => {
    const random = prng(20261205);
    const found: string[] = [];
    for (let run = 0; run < 2000 && found.length < 20; run++) {
      const params = randomParams(random);
      found.push(...shardRateMismatches(params).map((line) => `run ${run}: ${line}`));
    }
    expect(found).toEqual([]);
  });
});
