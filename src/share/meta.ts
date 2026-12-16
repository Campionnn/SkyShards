// The build-time shard table (dist/share-meta.json, ~30 KB) the Pages Function and the renderer read instead of the 3 MB
// fusion data (docs/revamp/share-links.md §3). Pure and import-light: vite.config.ts runs it at build (tsconfig.node.json,
// no DOM), the Function (Workers) and the renderer (Node) read its output.

import { shardSlug } from "../features/links/shardLinks";
import type { Shard } from "../types/types";
import { SHARE_REGISTRY } from "./registry.generated";
import type { ShareMeta } from "./types";

/** What buildShareMeta reads from fusion-data.json (its shards, keyed by display id, in file order). */
export interface ShareMetaSource {
  shards: Record<string, Pick<Shard, "name" | "rarity" | "internal_id">>;
}

/** `{ dataVersion, shards: { [internalId]: [displayId, name, rarity, slug] }, registry }`, shards in fusion-data order. */
export const buildShareMeta = (fusionData: ShareMetaSource, dataVersion: string): ShareMeta => ({
  dataVersion,
  shards: Object.fromEntries(
    Object.entries(fusionData.shards).map(([displayId, shard]) => [shard.internal_id, [displayId, shard.name, shard.rarity, shardSlug(shard)]]),
  ),
  registry: [...SHARE_REGISTRY],
});

/**
 * The registry to decode with, given a (possibly newer) share-meta.json: its `registry` when it extends `bundled` (the
 * numbering is append-only, so a newer one starts with every bundled entry), else `bundled`. Never a reordered list.
 */
export const registryFrom = (meta: Pick<ShareMeta, "registry"> | null | undefined, bundled: readonly string[] = SHARE_REGISTRY): readonly string[] => {
  const newer = meta?.registry;
  if (!Array.isArray(newer) || newer.length <= bundled.length || !newer.every((id) => typeof id === "string")) return bundled;
  return bundled.every((id, i) => newer[i] === id) ? newer : bundled;
};
