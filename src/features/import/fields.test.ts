import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../../test/fixtures";
import { IMPORT_FIELDS, importField, type CountsImportField, type FormImportField, type ImportRowKey } from "./fields";
import { buildImportContext } from "./mapping";

const ctx = buildImportContext(
  loadFusionJson(),
  JSON.parse(readFileSync(new URL("../../desc.json", import.meta.url), "utf8")) as Record<string, { id?: unknown }>,
);

const form = (key: ImportRowKey) => importField(key) as FormImportField;
const counts = (key: ImportRowKey) => importField(key) as CountsImportField;
const apply = (key: ImportRowKey, raw: unknown) => importField(key).apply(raw, ctx);

describe("IMPORT_FIELDS", () => {
  it("has one row per key, in preview order, with the approved labels", () => {
    expect(IMPORT_FIELDS.map((f) => [f.key, f.label])).toEqual([
      ["ironman", "Profile type"],
      ["huntingFortune", "Hunting Fortune"],
      ["safariFortune", "Safari Hunting Fortune"],
      ["shardLevels", "Shard Levels"],
      ["kuudraTier", "Kuudra Tier"],
      ["ownedAttributes", "Attributes"],
      ["inventory", "Inventory"],
    ]);
  });

  it("starts Kuudra unticked, and the profile type only towards a mode without Bazaar", () => {
    expect(IMPORT_FIELDS.filter((f) => f.defaultTicked === false).map((f) => f.key)).toEqual(["kuudraTier"]);
    const mode = form("ironman").defaultTicked;
    expect(typeof mode).toBe("function");
    expect(typeof mode === "function" && mode({ ironManView: true })).toBe(true);
    expect(typeof mode === "function" && mode({ ironManView: false })).toBe(false);
  });

  it("profile type: booleans only", () => {
    expect(apply("ironman", true)).toEqual({ ironManView: true });
    expect(apply("ironman", false)).toEqual({ ironManView: false });
    expect(apply("ironman", "ironman")).toBeNull();
    expect(apply("ironman", 1)).toBeNull();
    expect(form("ironman").format("ironManView", false)).toBe("Normal");
  });

  it("Hunting Fortune: finite numbers, clamped to 0…1000, in steps of 0.5", () => {
    expect(apply("huntingFortune", 147)).toEqual({ hunterFortune: 147 });
    expect(apply("huntingFortune", 147.3)).toEqual({ hunterFortune: 147.5 });
    expect(apply("huntingFortune", 147.2)).toEqual({ hunterFortune: 147 });
    expect(apply("huntingFortune", 5000)).toEqual({ hunterFortune: 1000 });
    expect(apply("huntingFortune", -3)).toEqual({ hunterFortune: 0 });
    for (const bad of [Number.NaN, Infinity, "147", null, undefined, {}]) expect(apply("huntingFortune", bad)).toBeNull();
  });

  it("Safari Hunting Fortune: finite numbers, clamped to 0…200", () => {
    expect(apply("safariFortune", 34)).toEqual({ safariFortune: 34 });
    expect(apply("safariFortune", 26.5)).toEqual({ safariFortune: 26.5 });
    expect(apply("safariFortune", 999)).toEqual({ safariFortune: 200 });
    expect(apply("safariFortune", -1)).toEqual({ safariFortune: 0 });
    expect(apply("safariFortune", "34")).toBeNull();
  });

  it("Kuudra tier: t1…t5 (any case), else dropped", () => {
    expect(apply("kuudraTier", "t5")).toEqual({ kuudraTier: "t5" });
    expect(apply("kuudraTier", "T3")).toEqual({ kuudraTier: "t3" });
    expect(apply("kuudraTier", "t9")).toBeNull();
    expect(apply("kuudraTier", 5)).toBeNull();
    expect(form("kuudraTier").format("kuudraTier", "t4")).toBe("T4");
    expect(form("kuudraTier").format("kuudraTier", "none")).toBe("No Kuudra");
  });

  it("shard levels: the 9 levels from the attribute counts, 0 when not owned, 10 at most", () => {
    expect(
      apply("shardLevels", { decent_karma: 34, good_karma: 64, pure_reptile: 9, hunters_pressure: 4, echo_of_echoes: 9999, nature_elemental: 96 }),
    ).toEqual({
      newtLevel: 6,
      salamanderLevel: 10,
      lizardKingLevel: 0,
      leviathanLevel: 0,
      pythonLevel: 2,
      kingCobraLevel: 0,
      seaSerpentLevel: 0,
      tiamatLevel: 10,
      crocodileLevel: 4,
    });
    expect(apply("shardLevels", {})).toMatchObject({ newtLevel: 0, crocodileLevel: 0 });
    expect(apply("shardLevels", null)).toBeNull();
    expect(apply("shardLevels", [1, 2])).toBeNull();
    expect(form("shardLevels").formKeys).toHaveLength(9);
  });

  it("owned attributes: replace, clamped to the rarity cap and flagged (A7), unknown keys listed", () => {
    const imported = counts("ownedAttributes").apply(
      { decent_karma: 34, hunters_grasp: 232, echo_of_echoes: 97, nature_elemental: 2.7, mystery_key: 5, bad: -1 },
      ctx,
    );
    expect(Object.fromEntries(imported!.counts)).toEqual({ C35: 34, R54: 48, L6: 24, C1: 2 });
    expect(imported!.capped).toEqual([
      { id: "R54", count: 232, cap: 48 },
      { id: "L6", count: 97, cap: 24 },
    ]);
    expect(imported!.unknown).toEqual(["mystery_key"]);
    expect(apply("ownedAttributes", "x")).toBeNull();
  });

  it("shards: replace with whole counts > 0, unknown ids listed", () => {
    const imported = counts("inventory").apply({ SHARD_NEWT: 12, SHARD_CHOCOBUN: 4.5, SHARD_FLORA: 0, SHARD_PACKRAT_SKULL: 7, SHARD_FUTURE_THING: 1 }, ctx);
    expect(Object.fromEntries(imported!.counts)).toEqual({ C35: 12, C48: 4, U73: 7 });
    expect(imported!.unknown).toEqual(["SHARD_FUTURE_THING"]);
    expect(imported!.capped).toEqual([]);
    expect(apply("inventory", null)).toBeNull();
  });
});
