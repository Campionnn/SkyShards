import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../test/fixtures";
import { buildShareMeta } from "./meta";
import { SHARE_REGISTRY } from "./registry.generated";

const fusion = loadFusionJson();
describe("buildShareMeta", () => {
  const meta = buildShareMeta(fusion, "a1b2c3");

  it("lists every shard by internal id: display id, name, rarity, slug", () => {
    expect(meta.dataVersion).toBe("a1b2c3");
    expect(Object.keys(meta.shards)).toHaveLength(Object.keys(fusion.shards).length);
    expect(meta.shards.SHARD_TIAMAT).toEqual(["L6", "Tiamat", "legendary", "tiamat"]);
    expect(meta.shards.SHARD_SEA_SERPENT).toEqual(["E32", "Sea Serpent", "epic", "sea-serpent"]);
    for (const internalId of Object.values(fusion.shards).map((shard) => shard.internal_id)) expect(SHARE_REGISTRY).toContain(internalId);
  });

  it("has a slug per shard and stays small", () => {
    const slugs = Object.values(meta.shards).map(([, , , slug]) => slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.every((slug) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))).toBe(true);
    expect(JSON.stringify(meta).length).toBeLessThan(30_000);
  });
});
