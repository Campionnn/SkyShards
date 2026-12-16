import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../test/fixtures";
import { SHARE_REGISTRY } from "./registry.generated";

// The registry's order is the shard numbering of every share code ever made: it may only grow at the end
// (scripts/generate-shard-ids.ts appends). These tests make a reorder, a removal or a missed data update fail loudly.

describe("SHARE_REGISTRY", () => {
  it("holds every internal id of the shipped fusion data (regenerate with scripts/generate-shard-ids.ts)", () => {
    const registered = new Set(SHARE_REGISTRY);
    const missing = Object.values(loadFusionJson().shards)
      .map((shard) => shard.internal_id)
      .filter((internalId) => !registered.has(internalId));
    expect(missing).toEqual([]);
  });

  it("has no duplicates and no blanks", () => {
    expect(new Set(SHARE_REGISTRY).size).toBe(SHARE_REGISTRY.length);
    expect(SHARE_REGISTRY.filter((internalId) => !/^\S+$/.test(internalId))).toEqual([]);
  });

  it("never reorders or removes the first 325 entries (S8, 2026-12-16)", () => {
    expect(SHARE_REGISTRY.length).toBeGreaterThanOrEqual(325);
    const digest = createHash("sha256").update(SHARE_REGISTRY.slice(0, 325).join("\n")).digest("hex");
    // = sha256 of fusion-data.json's internal ids in file order (the first run), joined with "\n".
    expect(digest).toBe("3d087e1eef78341d3d2eb6ac1ef29efd4abd78d51dd07f9de85c22a3e2191e12");
  });
});
