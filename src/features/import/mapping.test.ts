import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEVELED_SHARDS } from "../../constants";
import { loadFusionJson } from "../../test/fixtures";
import { buildImportContext, mapAttributeCounts, mapShardCounts, siteIdForAttribute, siteIdForShard } from "./mapping";

/** The real shipped data, like the rest of the suite: the mapping must hold for the data the site calculates with. */
const fusion = loadFusionJson();
const descriptions = JSON.parse(readFileSync(new URL("../../desc.json", import.meta.url), "utf8")) as Record<string, { id?: unknown }>;
const ctx = buildImportContext(fusion, descriptions);

describe("import mapping", () => {
  it("maps shard internal ids with and without the SHARD_ prefix, any case (the shards the old server dropped, A3)", () => {
    expect(siteIdForShard(ctx, "SHARD_CHOCOBUN")).toBe("C48");
    expect(siteIdForShard(ctx, "CHOCOBUN")).toBe("C48");
    expect(siteIdForShard(ctx, "SHARD_FLORA")).toBe("L52");
    expect(siteIdForShard(ctx, "flora")).toBe("L52");
    expect(siteIdForShard(ctx, "SHARD_PACKRAT_SKULL")).toBe("U73");
    expect(siteIdForShard(ctx, "PACKRAT_SKULL")).toBe("U73");
    expect(siteIdForShard(ctx, "SHARD_FOLF")).toBe("R28");
    expect(siteIdForShard(ctx, "SHARD_NOT_A_SHARD")).toBeUndefined();
  });

  it("maps Hypixel attribute keys by desc.json's id, not by title (A4)", () => {
    expect(siteIdForAttribute(ctx, "decent_karma")).toBe("C35");
    expect(ctx.shards.get("C35")?.name).toBe("Newt");
    expect(siteIdForAttribute(ctx, "DECENT_KARMA")).toBe("C35");
    expect(siteIdForAttribute(ctx, "pure_reptile")).toBe("R45");
    expect(siteIdForAttribute(ctx, "rabbit_youth")).toBe("C48");
    expect(siteIdForAttribute(ctx, "mystery_key")).toBeUndefined();
  });

  it("knows every shard: one internal id and one attribute key per shard", () => {
    const ids = Object.keys(fusion.shards);
    expect(ctx.shards.size).toBe(ids.length);
    expect(ctx.byInternalId.size).toBe(ids.length);
    expect(ctx.byAttributeKey.size).toBe(ids.length);
    for (const id of ids) expect(siteIdForShard(ctx, fusion.shards[id].internal_id), id).toBe(id);
  });

  it("finds each hand-set level's attribute", () => {
    const keys = {
      C35: "decent_karma",
      U8: "good_karma",
      R8: "great_karma",
      E5: "excellent_karma",
      R9: "hunters_pressure",
      R54: "hunters_grasp",
      E32: "echo_of_hunter",
      L6: "echo_of_echoes",
      R45: "pure_reptile",
    };
    for (const { shardId } of LEVELED_SHARDS) expect(siteIdForAttribute(ctx, keys[shardId]), shardId).toBe(shardId);
  });

  it("lists unknown ids instead of dropping them", () => {
    const shards = mapShardCounts(ctx, { SHARD_NEWT: 12, SHARD_CHOCOBUN: 4, SHARD_FUTURE_THING: 1, NEWT: 3 });
    expect(Object.fromEntries(shards.counts)).toEqual({ C35: 15, C48: 4 });
    expect(shards.unknown).toEqual(["SHARD_FUTURE_THING"]);

    const attributes = mapAttributeCounts(ctx, { decent_karma: 34, DECENT_KARMA: 40, good_karma: 64, mystery_key: 5 });
    expect(Object.fromEntries(attributes.counts)).toEqual({ C35: 40, U8: 64 });
    expect(attributes.unknown).toEqual(["mystery_key"]);
  });

  it("works without descriptions: every attribute is unknown, shards still map", () => {
    const bare = buildImportContext(fusion, {});
    expect(mapAttributeCounts(bare, { decent_karma: 1 }).unknown).toEqual(["decent_karma"]);
    expect(siteIdForShard(bare, "SHARD_NEWT")).toBe("C35");
  });
});
