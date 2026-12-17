import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { SHARD_SOURCES } from "../../data/shardSources";
import { effectiveRate, type RateShard } from "../../services/rateModel";
import { loadDefaultRates, loadFusionJson } from "../../test/fixtures";
import type { CalculationParams } from "../../types/types";
import {
  baseOf,
  isFarFromToday,
  measurementProblem,
  paramsFromStats,
  perHourOf,
  reportFields,
  reportMethods,
  reportMultiplier,
  statsFromParams,
  todayBaseFor,
  type ReportStats,
} from "./reportModel";

const fusion = loadFusionJson();
const rates = loadDefaultRates();
const byName = (name: string): RateShard & { rate: number } => {
  const [id, shard] = Object.entries(fusion.shards).find(([, s]) => s.name === name)!;
  return { id, internal_id: shard.internal_id, rarity: shard.rarity, rate: rates[id] ?? 0 };
};

const MAX: ReportStats = {
  hunterFortune: 181,
  lizardKingLevel: 10,
  leviathanLevel: 10,
  pythonLevel: 10,
  kingCobraLevel: 10,
  seaSerpentLevel: 10,
  tiamatLevel: 10,
};

describe("which shards take reports (D16 Q2)", () => {
  it("the 197 hunted shards with a base rate, nothing else", () => {
    const reportable = Object.entries(fusion.shards).filter(([id, s]) => reportMethods(s.internal_id, rates[id]).length > 0);
    expect(reportable).toHaveLength(197);
    // Never a shop / Kuudra / fusion-only shard.
    expect(reportMethods("SHARD_KRAKEN", 0)).toEqual([]);
    expect(reportMethods(byName("Chameleon").internal_id, byName("Chameleon").rate)).toEqual([]);
    expect(reportMethods("SHARD_NOT_A_SHARD", 10)).toEqual([]);
  });

  it("lists the base rate's method first, then the other hunting methods from the lore", () => {
    const ghost = byName("Ghost");
    expect(reportMethods(ghost.internal_id, ghost.rate)).toEqual(["black_hole", "charm"]);
    const cod = byName("Cod");
    expect(reportMethods(cod.internal_id, cod.rate)).toEqual(["trap", "fishing", "net"]);
  });
});

describe("the stats a report asks for", () => {
  it("Hunting Fortune + the rarity's karma; a black hole adds Python, King Cobra and the Echoes", () => {
    const ghost = byName("Ghost"); // epic: Leviathan
    expect(reportFields(ghost, "black_hole")).toEqual(["hunterFortune", "leviathanLevel", "pythonLevel", "kingCobraLevel", "seaSerpentLevel", "tiamatLevel"]);
    expect(reportFields(ghost, "charm")).toEqual(["hunterFortune", "leviathanLevel"]);
    expect(reportFields(byName("Shinyfish"), "star_bait")).toEqual(["hunterFortune", "woodenBait"]); // legendary: no karma
  });

  it("Safari asks Safari Hunting Fortune only; bait only when the bait shard is fished", () => {
    expect(reportFields(byName("Flitter"), "safari")).toEqual(["safariFortune"]);
    const koi = byName("Inferno Koi");
    expect(reportFields(koi, "fishing")).toContain("woodenBait");
    expect(reportFields(koi, "trap")).not.toContain("woodenBait");
  });

  it("prefills from the calculator's params", () => {
    const params: CalculationParams = { ...DEFAULT_CALCULATION_PARAMS, hunterFortune: 150, leviathanLevel: 7, noWoodenBait: true };
    expect(statsFromParams(params, ["hunterFortune", "leviathanLevel", "woodenBait"])).toEqual({ hunterFortune: 150, leviathanLevel: 7, woodenBait: false });
  });
});

describe("the multiplier M and the base (Q4: a true base)", () => {
  it("Ghost at Max Stats: M = 1.65 × (1 + 191 × 1.13 / 100) ≈ 5.21, so 900/hr counts as ≈ 173/hr", () => {
    const ghost = byName("Ghost");
    const m = reportMultiplier(ghost, "black_hole", MAX);
    expect(m).toBeCloseTo(1.65 * (1 + (191 * 1.13) / 100), 10);
    expect(baseOf(900, m)).toBeCloseTo(172.7, 1);
  });

  it("with the shard's own method, M is exactly the calculator's rate on a base of 1 (no number changes)", () => {
    for (const name of ["Ghost", "Howling Spirit", "Phanpyre", "Flitter", "Inferno Koi", "Shinyfish"]) {
      const shard = byName(name);
      const method = SHARD_SOURCES[shard.internal_id].rateMethod;
      const stats: ReportStats = { ...MAX, newtLevel: 10, safariFortune: 34, woodenBait: false };
      const params = paramsFromStats(stats);
      expect(reportMultiplier(shard, method, stats)).toBe(effectiveRate(shard, 1, params).rate);
    }
  });

  it("another method follows that method's modifiers: Ghost by Charm gets no Python and no King Cobra", () => {
    expect(reportMultiplier(byName("Ghost"), "charm", MAX)).toBeCloseTo(1 + 191 / 100, 10);
  });

  it("a fished bait shard without Wooden Bait counts its factor; no stats = M of 1", () => {
    const koi = byName("Inferno Koi");
    expect(reportMultiplier(koi, "fishing", { hunterFortune: 0, salamanderLevel: 0, woodenBait: false })).toBeCloseTo(0.05, 10);
    expect(reportMultiplier(koi, "fishing", { hunterFortune: 0, salamanderLevel: 0, woodenBait: true })).toBe(1);
  });

  it("the method override leaves every shard's default rate as it was", () => {
    const params = { ...DEFAULT_CALCULATION_PARAMS, hunterFortune: 120, pythonLevel: 6, kingCobraLevel: 4, seaSerpentLevel: 3, tiamatLevel: 2, newtLevel: 5 };
    for (const [id, s] of Object.entries(fusion.shards)) {
      const shard = { id, internal_id: s.internal_id, rarity: s.rarity };
      const before = effectiveRate(shard, rates[id], params);
      expect(effectiveRate(shard, rates[id], params, undefined, SHARD_SOURCES[s.internal_id]?.rateMethod).rate).toBe(before.rate);
    }
  });
});

describe("measurements", () => {
  it("a session becomes a rate per hour", () => {
    expect(perHourOf({ kind: "session", shards: 150, minutes: 10 })).toBe(900);
    expect(perHourOf({ kind: "rate", perHour: 420 })).toBe(420);
  });

  it("rejects short sessions, empty counts and absurd rates", () => {
    expect(measurementProblem({ kind: "session", shards: 3, minutes: 9 })).toMatch(/10 minutes/);
    expect(measurementProblem({ kind: "session", shards: 0, minutes: 60 })).toMatch(/how many/);
    expect(measurementProblem({ kind: "session", shards: 10_000, minutes: 10 })).toMatch(/per hour/);
    expect(measurementProblem({ kind: "rate", perHour: NaN })).toMatch(/per hour/);
    expect(measurementProblem({ kind: "session", shards: 12, minutes: 60 })).toBeNull();
  });

  it("flags a base more than 20× from today's", () => {
    expect(isFarFromToday(17_001, 850)).toBe(true);
    expect(isFarFromToday(42, 850)).toBe(true);
    expect(isFarFromToday(173, 850)).toBe(false);
    expect(isFarFromToday(173, 0)).toBe(false);
    expect(isFarFromToday(42, null)).toBe(false);
  });

  it("compares only with the base rate's own method: another method has no base today", () => {
    const ghost = byName("Ghost");
    expect(todayBaseFor(ghost.internal_id, "black_hole", ghost.rate)).toBe(ghost.rate);
    expect(todayBaseFor(ghost.internal_id, "charm", ghost.rate)).toBeNull();
    // An honest Ghost Charm report (~40/hr base) is not "far" from the black-hole base.
    expect(isFarFromToday(40, todayBaseFor(ghost.internal_id, "charm", ghost.rate))).toBe(false);
  });
});
