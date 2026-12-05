import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SHARD_SOURCES } from "./shardSources";
import { CORRECTION_CLASSES, type CorrectionClass, type ShardSource } from "./shardSourceTypes";
import { parseHowToHunt, type HowToHuntRecord } from "./howToHunt";
import { getsHuntingFortune } from "../services/rateModel";
import { loadDefaultRates, loadFusionJson } from "../test/fixtures";

/**
 * The shard-source table (revamp PLAN P3.3, audit §D.6). It keeps the rate model honest
 * about where each shard's base rate comes from, so these tests fail when the data moves
 * under it: a new or renumbered shard from the Parser, a changed "How to Hunt" lore
 * from the Exporter, or an entry that no longer matches the game.
 */

const fusionJson = loadFusionJson();
const defaultRates = loadDefaultRates();
const descriptions = JSON.parse(readFileSync(new URL("../desc.json", import.meta.url), "utf8")) as Record<string, HowToHuntRecord>;

const SHARD_IDS = Object.keys(fusionJson.shards);
const idByInternalId = new Map(SHARD_IDS.map((shardId) => [fusionJson.shards[shardId].internal_id, shardId]));
const loreOf = (internalId: string) => parseHowToHunt(descriptions[idByInternalId.get(internalId)!]);

/**
 * Entries whose `rateMethod` is not in the shard's lore. The table was seeded to keep the
 * old hand lists' numbers, so these are today's known-wrong treatments, by the correction
 * class that fixes them (with `review` in the table: the D6 review list). A correction
 * commit removes its shards from here; anything else showing up is new drift.
 */
const KNOWN_DIFFERENCES: Partial<Record<CorrectionClass, string[]>> = {
  C1: [
    "SHARD_RABBIT_MAFIOSO",
    "SHARD_VIPER",
    "SHARD_OSEDAX",
    "SHARD_HONEY_BADGER",
    "SHARD_RED_PANDA",
    "SHARD_PACKRAT_SKULL",
    "SHARD_WOODPECKER",
    "SHARD_HAWK",
    "SHARD_JUNE_BUG",
    "SHARD_RABBIT_CAT",
    "SHARD_VULTURE",
    "SHARD_BADGER",
    "SHARD_CROCODILE",
    "SHARD_GECKO",
    "SHARD_BLACK_WIDOW",
    "SHARD_RABBIT_NEIGHBOR",
    "SHARD_WOLVERINE",
    "SHARD_RABBIT_GODMOTHER",
    "SHARD_BURNINGSOUL",
    "SHARD_BONZO",
    "SHARD_SCARF",
    "SHARD_THORN",
    "SHARD_ENDSTONE_PROTECTOR",
    "SHARD_PRIMORDIAL",
    "SHARD_COCOALEECH",
    "SHARD_FLORA",
    "SHARD_PARAGON",
  ],
  C2: [
    "SHARD_FLITTER",
    "SHARD_TEPID",
    "SHARD_CAVERNFISH",
    "SHARD_STRONGARM",
    "SHARD_SHYWORM",
    "SHARD_FOXTROT",
    "SHARD_POLARIS",
    "SHARD_TREEFROG",
    "SHARD_AREITA",
    "SHARD_BLUEBIRD",
    "SHARD_DUPLICO",
    "SHARD_LITTERBUG",
    "SHARD_GAZER",
    "SHARD_HONEYBUG",
    "SHARD_SHUDDERSQUID",
    "SHARD_SOLSNATCHER",
    "SHARD_DRIFTLING",
    "SHARD_WOODCHUCKER",
    "SHARD_BLOODBAT",
    "SHARD_SNOOZLE",
    "SHARD_PARAKEET",
    "SHARD_ROCKMITE",
    "SHARD_SCRAPPY",
    "SHARD_HIDEYHO",
    "SHARD_MANTIS_SHRIMP",
    "SHARD_CHUCKWALLA",
    "SHARD_HIDEONFLOOR",
    "SHARD_GIMMIEGOLD",
    "SHARD_BILLYGOAT",
    "SHARD_HIDEONWALL",
    "SHARD_NOZZLENOSE",
    "SHARD_FLUFFLING",
    "SHARD_TROODON",
    "SHARD_GEMZIE",
    "SHARD_DOOMSPIRAL",
    "SHARD_MACAW",
    "SHARD_RAINBUG",
    "SHARD_WUMPA",
  ],
  C3: ["SHARD_CHEEKY_TIKI", "SHARD_SNEAKY_TIKI", "SHARD_SHRIEKY_TIKI"],
  C4: ["SHARD_DUMPSTER_DIVER", "SHARD_THYST", "SHARD_TITANOBOA"],
  C5: ["SHARD_HIVETHIEF"],
  C7: ["SHARD_QUEEN_BEE"],
};

/** Shards with Wooden Bait that aren't fishing catches (the old list's mistake, C8). */
const KNOWN_BAIT_NOT_FISHING = ["SHARD_DREADWING"];

const FISHING = new Set(["fishing", "star_bait"]);

/** Shards with a base rate that the table doesn't classify (what CI reports for a new shard). */
const unclassified = (shards: Record<string, { internal_id: string }>, rates: Record<string, number>, sources: Readonly<Record<string, ShardSource>>) =>
  Object.keys(shards).filter((shardId) => (rates[shardId] ?? 0) > 0 && !sources[shards[shardId].internal_id]);

describe("shard-source table", () => {
  it("internal ids are unique in fusion-data.json (the table is keyed by them)", () => {
    expect(idByInternalId.size).toBe(SHARD_IDS.length);
  });

  it("classifies every shard with a base rate", () => {
    expect(unclassified(fusionJson.shards, defaultRates, SHARD_SOURCES)).toEqual([]);
  });

  it("would fail for a new shard from the Parser until it is classified", () => {
    const shards = { ...fusionJson.shards, U999: { ...fusionJson.shards.C4, internal_id: "SHARD_NEW_CRITTER" } };
    expect(unclassified(shards, { ...defaultRates, U999: 60 }, SHARD_SOURCES)).toEqual(["U999"]);
    expect(unclassified(shards, { ...defaultRates, U999: 60 }, { ...SHARD_SOURCES, SHARD_NEW_CRITTER: { rateMethod: "lasso" } })).toEqual([]);
    // A fusion-only shard (no base rate) needs no entry.
    expect(unclassified(shards, defaultRates, SHARD_SOURCES)).toEqual([]);
  });

  it("has no orphans: every key is the internal id of a shard in fusion-data.json", () => {
    expect(Object.keys(SHARD_SOURCES).filter((internalId) => !idByInternalId.has(internalId))).toEqual([]);
  });

  it("lists a shard without a base rate only to change its treatment (no Hunting Fortune on a custom rate)", () => {
    const withoutRate = Object.keys(SHARD_SOURCES).filter((internalId) => !((defaultRates[idByInternalId.get(internalId)!] ?? 0) > 0));
    expect(withoutRate.map((internalId) => [internalId, getsHuntingFortune(SHARD_SOURCES[internalId].rateMethod)])).toEqual([
      ["SHARD_ARACHNE", false],
      ["SHARD_WITHER", false],
      ["SHARD_KRAKEN", false],
    ]);
  });

  it("understands every line of every shard's How to Hunt lore", () => {
    const unrecognised = SHARD_IDS.flatMap((shardId) => parseHowToHunt(descriptions[shardId]).unrecognised.map((line) => `${shardId}: ${line}`));
    expect(unrecognised).toEqual([]);
  });

  it("rateMethod is in the shard's lore, except the known differences (by correction class)", () => {
    const differences: Partial<Record<CorrectionClass, string[]>> = {};
    for (const [internalId, source] of Object.entries(SHARD_SOURCES)) {
      if (loreOf(internalId).methods.has(source.rateMethod)) continue;
      const fix = source.review?.fix;
      if (!fix) throw new Error(`${internalId}: rateMethod ${source.rateMethod} is not in its lore and has no review`);
      (differences[fix] ??= []).push(internalId);
    }
    const sorted = (classes: Partial<Record<CorrectionClass, string[]>>) =>
      Object.fromEntries(
        Object.entries(classes)
          .map(([fix, ids]) => [fix, [...ids].sort()])
          .sort(),
      );
    expect(sorted(differences)).toEqual(sorted(KNOWN_DIFFERENCES));
  });

  it("Wooden Bait only on fishing catches, except the known differences", () => {
    const baitNotFishing = Object.keys(SHARD_SOURCES).filter(
      (internalId) => SHARD_SOURCES[internalId].bait && !FISHING.has(SHARD_SOURCES[internalId].rateMethod),
    );
    expect(baitNotFishing).toEqual(KNOWN_BAIT_NOT_FISHING);
    for (const internalId of KNOWN_BAIT_NOT_FISHING) expect(SHARD_SOURCES[internalId].review?.fix).toBe("C8");
  });

  it("captureLimited (Python) only on black-hole rates", () => {
    expect(
      Object.keys(SHARD_SOURCES).filter((internalId) => SHARD_SOURCES[internalId].captureLimited && SHARD_SOURCES[internalId].rateMethod !== "black_hole"),
    ).toEqual([]);
  });

  it("alsoFrom and review.proposed only name methods from the lore", () => {
    const stray = Object.entries(SHARD_SOURCES).flatMap(([internalId, source]) => {
      const lore = loreOf(internalId).methods;
      return [...(source.alsoFrom ?? []), ...(source.review?.proposed ?? [])].filter((method) => !lore.has(method)).map((method) => `${internalId}: ${method}`);
    });
    expect(stray).toEqual([]);
  });

  it("every review names a known correction class", () => {
    const classes = new Set(Object.keys(CORRECTION_CLASSES));
    expect(Object.values(SHARD_SOURCES).filter((source) => source.review && !classes.has(source.review.fix))).toEqual([]);
  });
});
