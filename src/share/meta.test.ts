import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../test/fixtures";
import { buildShareMeta, registryFrom } from "./meta";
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

  it("carries the registry, for renderers bundled before a data update", () => {
    expect(meta.registry).toEqual(SHARE_REGISTRY);
  });

  it("has a slug per shard and stays small", () => {
    const slugs = Object.values(meta.shards).map(([, , , slug]) => slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.every((slug) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))).toBe(true);
    expect(JSON.stringify(meta).length).toBeLessThan(36_000);
  });
});

describe("registryFrom", () => {
  const bundled = ["A", "B", "C"];

  it("takes a newer registry only when it extends the bundled one", () => {
    expect(registryFrom({ registry: ["A", "B", "C", "D"] }, bundled)).toEqual(["A", "B", "C", "D"]);
    expect(registryFrom({ registry: ["A", "C", "B", "D"] }, bundled)).toBe(bundled); // reordered: never
    expect(registryFrom({ registry: ["A", "B"] }, bundled)).toBe(bundled); // older
    expect(registryFrom({ registry: ["A", "B", "C", 4 as unknown as string] }, bundled)).toBe(bundled);
    expect(registryFrom({}, bundled)).toBe(bundled);
    expect(registryFrom(null, bundled)).toBe(bundled);
    expect(registryFrom(buildShareMeta(fusion, "a1b2c3"))).toBe(SHARE_REGISTRY);
  });
});
