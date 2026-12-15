import { describe, expect, it } from "vitest";
import type { ShardWithDirectInfo } from "../../types/types";
import {
  BASE_SORT_VALUES,
  columnWidths,
  DEFAULT_SORT,
  familyShort,
  filterRows,
  filterWords,
  hasFilters,
  isGrouped,
  kindOf,
  NO_FILTERS,
  rarityCounts,
  showingText,
  sortRows,
  startsGroup,
} from "./model";

const shard = (id: string, name: string, rarity: ShardWithDirectInfo["rarity"], family: string, isDirect: boolean, type = "Forest"): ShardWithDirectInfo => ({
  id,
  name,
  rarity,
  family,
  type,
  isDirect,
  fuse_amount: 2,
  internal_id: `SHARD_${name.toUpperCase().replace(/ /g, "_")}`,
  rate: isDirect ? 1 : 0,
});

const SHARDS = [
  shard("C1", "Grove", "common", "Elemental Family", true),
  shard("C2", "Mist", "common", "Elemental Family", false, "Water"),
  shard("U1", "Bambuleaf", "uncommon", "Tropical Fish Family", true),
  shard("R10", "Ghost", "rare", "Spirit Family", true),
  shard("R2", "Lava Flame", "rare", "Lava Family", false, "Fire"),
  shard("L6", "Tiamat", "legendary", "Reptile Family", false),
];

describe("filterRows", () => {
  it("keeps everything without filters, in the data's order", () => {
    expect(filterRows(SHARDS, NO_FILTERS).map((s) => s.id)).toEqual(["C1", "C2", "U1", "R10", "R2", "L6"]);
  });
  it("searches names, ids and families (case-insensitive)", () => {
    expect(filterRows(SHARDS, { ...NO_FILTERS, query: "ghost" }).map((s) => s.id)).toEqual(["R10"]);
    expect(filterRows(SHARDS, { ...NO_FILTERS, query: "r10" }).map((s) => s.id)).toEqual(["R10"]);
    expect(filterRows(SHARDS, { ...NO_FILTERS, query: "elemental" }).map((s) => s.id)).toEqual(["C1", "C2"]);
  });
  it("filters by rarity and type", () => {
    expect(filterRows(SHARDS, { ...NO_FILTERS, rarity: "rare" }).map((s) => s.id)).toEqual(["R10", "R2"]);
    expect(filterRows(SHARDS, { ...NO_FILTERS, type: "fuse" }).map((s) => s.id)).toEqual(["C2", "R2", "L6"]);
    expect(filterRows(SHARDS, { ...NO_FILTERS, type: "direct", rarity: "common" }).map((s) => s.id)).toEqual(["C1"]);
  });
  it("Changed keeps only the frozen set", () => {
    expect(filterRows(SHARDS, { ...NO_FILTERS, changed: new Set(["L6", "C1"]) }).map((s) => s.id)).toEqual(["C1", "L6"]);
    expect(filterRows(SHARDS, { ...NO_FILTERS, changed: new Set() })).toEqual([]);
  });
  it("?shard= shows that one shard whatever the other filters", () => {
    expect(filterRows(SHARDS, { ...NO_FILTERS, query: "zzz", rarity: "epic", onlyId: "R10" }).map((s) => s.id)).toEqual(["R10"]);
  });
});

describe("filter words", () => {
  it("names every filter for the empty state", () => {
    expect(filterWords({ ...NO_FILTERS, query: " zzqx ", rarity: "legendary", type: "fuse", changed: new Set() })).toEqual([
      "“zzqx”",
      "Legendary",
      "Fuse",
      "Changed",
    ]);
    expect(filterWords(NO_FILTERS)).toEqual([]);
  });
  it("hasFilters ignores ?shard= and a blank search", () => {
    expect(hasFilters({ ...NO_FILTERS, query: "  ", onlyId: "C1" })).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, type: "direct" })).toBe(true);
  });
});

describe("sortRows", () => {
  const values = { ...BASE_SORT_VALUES, number: (s: ShardWithDirectInfo) => ({ C1: 850, U1: 9.5, R10: 216 })[s.id as "C1"] ?? null };
  const ids = (sort: { column: string; direction: "asc" | "desc" }) => sortRows(SHARDS, sort, values).map((s) => s.id);
  it("default: rarity ascending, ties by id (today's order)", () => {
    expect(ids(DEFAULT_SORT)).toEqual(["C1", "C2", "U1", "R2", "R10", "L6"]);
  });
  it("by name both ways", () => {
    expect(ids({ column: "shard", direction: "asc" })).toEqual(["U1", "R10", "C1", "R2", "C2", "L6"]);
    expect(ids({ column: "shard", direction: "desc" })).toEqual(["L6", "C2", "R2", "C1", "R10", "U1"]);
  });
  it("the number: values sort, missing ones (Fuse shards' none) last in either direction", () => {
    expect(ids({ column: "number", direction: "desc" })).toEqual(["C1", "R10", "U1", "C2", "R2", "L6"]);
    expect(ids({ column: "number", direction: "asc" })).toEqual(["U1", "R10", "C1", "C2", "R2", "L6"]);
  });
  it("Direct before Fuse ascending; an unknown column keeps the id order", () => {
    expect(ids({ column: "direct", direction: "asc" })).toEqual(["C1", "U1", "R10", "C2", "R2", "L6"]);
    expect(ids({ column: "nope", direction: "desc" })).toEqual(["C1", "C2", "U1", "R2", "R10", "L6"]);
  });
  it("doesn't change its input", () => {
    const copy = [...SHARDS];
    sortRows(SHARDS, { column: "shard", direction: "asc" }, values);
    expect(SHARDS).toEqual(copy);
  });
});

describe("groups", () => {
  it("grouped only when sorted by rarity and not showing one shard", () => {
    expect(isGrouped(DEFAULT_SORT, null)).toBe(true);
    expect(isGrouped({ column: "rarity", direction: "desc" }, null)).toBe(true);
    expect(isGrouped(DEFAULT_SORT, "C1")).toBe(false);
    expect(isGrouped({ column: "shard", direction: "asc" }, null)).toBe(false);
  });
  it("counts each rarity and finds where a group starts", () => {
    expect(rarityCounts(SHARDS)).toEqual({ common: 2, uncommon: 1, rare: 2, epic: 0, legendary: 1 });
    expect(SHARDS.map((_, i) => startsGroup(SHARDS, i))).toEqual([true, false, true, true, false, true]);
  });
});

describe("showingText", () => {
  it("one Showing: page of all, matching, page of matching", () => {
    expect(showingText(50, 325, 325)).toBe("Showing 50 of 325 shards");
    expect(showingText(325, 325, 325)).toBe("Showing 325 of 325 shards");
    expect(showingText(8, 8, 325)).toBe("Showing 8 of 325 shards");
    expect(showingText(50, 238, 325)).toBe("Showing 50 of 238 matching shards");
    expect(showingText(1, 1, 325)).toBe("Showing 1 of 325 shards");
  });
});

describe("columnWidths", () => {
  it("1366 in the ad frame (56.4 rem): narrow number column, no Type, Family 7", () => {
    expect(columnWidths(56.4, false, true)).toEqual({ number: 15.5, direct: 7.5, rarity: 0, type: 0, family: 7 });
    expect(columnWidths(56.4, true, false)).toEqual({ number: 17.5, direct: 7.5, rarity: 6, type: 0, family: 7 });
  });
  it("1920 (91 rem): wide number column, Family 11, Type shown", () => {
    expect(columnWidths(91, false, true)).toEqual({ number: 21, direct: 7.5, rarity: 0, type: 7, family: 11 });
  });
  it("Family grows past 7 rem only while Shard keeps 22", () => {
    expect(columnWidths(62, true, false).family).toBe(7);
    const w = columnWidths(70, true, false);
    expect(w.family).toBe(11);
    expect(70 - 0.5 - w.number - w.direct - w.rarity - w.type - w.family).toBeGreaterThanOrEqual(22);
  });
});

describe("misc", () => {
  it("kindOf and familyShort", () => {
    expect(kindOf("rates", "instantBuy")).toBe("rate");
    expect(kindOf("prices", "instantBuy")).toBe("instantBuy");
    expect(familyShort("Tropical Fish Family")).toBe("Tropical Fish");
    expect(familyShort("Elemental")).toBe("Elemental");
  });
});
