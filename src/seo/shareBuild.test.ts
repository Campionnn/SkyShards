// The build-time share pieces (src/seo/shareBuild.ts): the data version every share code carries, and
// dist/share-meta.json, the shard table the Pages Function reads.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shardSlug } from "../features/links/shardLinks";
import { SHARE_DATA_FILES, readShareData, readShareDataVersion, shareDataVersion, shareMetaStandIn } from "./shareBuild";
import { shardPageMetas } from "./shardPages";

const root = resolve(__dirname, "../..");
const data = readShareData(root);

describe("share data version", () => {
  it("is the first 6 hex of sha256(fusion-data.json + newline + rates.json)", () => {
    const fusion = readFileSync(resolve(root, SHARE_DATA_FILES.fusion));
    const rates = readFileSync(resolve(root, SHARE_DATA_FILES.rates));
    const expected = createHash("sha256")
      .update(Buffer.concat([fusion, Buffer.from("\n"), rates]))
      .digest("hex")
      .slice(0, 6);
    expect(data.dataVersion).toMatch(/^[0-9a-f]{6}$/);
    expect(data.dataVersion).toBe(expected);
    expect(readShareDataVersion(root)).toBe(expected);
  });

  it("changes with either file, and the separator keeps the two apart", () => {
    const base = shareDataVersion("{}", "{}");
    expect(shareDataVersion('{"a":1}', "{}")).not.toBe(base);
    expect(shareDataVersion("{}", '{"a":1}')).not.toBe(base);
    expect(shareDataVersion("ab", "c")).not.toBe(shareDataVersion("a", "bc"));
    expect(shareDataVersion(new TextEncoder().encode("{}"), "{}")).toBe(base);
  });

  it("is what the app and the tests get as __SHARE_DATA_VERSION__ (vite / vitest define)", () => {
    expect(__SHARE_DATA_VERSION__).toBe(data.dataVersion);
  });
});

describe("share-meta.json", () => {
  const meta = shareMetaStandIn(data.fusion, data.dataVersion);
  const shards = Object.entries(data.fusion.shards);

  it("has every shard by internal id: [display id, name, rarity, slug], and the build's data version", () => {
    expect(meta.dataVersion).toBe(data.dataVersion);
    expect(Object.keys(meta.shards)).toHaveLength(shards.length);
    for (const [displayId, shard] of shards) {
      expect(meta.shards[shard.internal_id], shard.internal_id).toEqual([displayId, shard.name, shard.rarity, shardSlug(shard)]);
    }
    expect(meta.shards.SHARD_TIAMAT).toEqual(["L6", "Tiamat", "legendary", "tiamat"]);
  });

  it("slugs are the shard pages' (a card's buttons link to /shards/<slug>)", () => {
    const pages = new Set(shardPageMetas(data.fusion, data.rates, {}).map((page) => page.slug));
    for (const [, , , slug] of Object.values(meta.shards)) expect(pages.has(slug), slug).toBe(true);
  });

  it("is small and stable: sorted keys, the same bytes for the same data whatever its key order", () => {
    const json = JSON.stringify(meta);
    expect(Buffer.byteLength(json)).toBeLessThan(40_000);
    expect(Object.keys(meta.shards)).toEqual(Object.keys(meta.shards).sort());
    const reversed = { shards: Object.fromEntries([...shards].reverse()) };
    expect(JSON.stringify(shareMetaStandIn(reversed, data.dataVersion))).toBe(json);
  });
});
