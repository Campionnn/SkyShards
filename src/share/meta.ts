// The build-time shard table (dist/share-meta.json, ~20 KB) the Pages Function and the renderer read instead of the 3 MB
// fusion data (docs/revamp/share-links.md §3). Pure and import-light: vite.config.ts runs it at build (tsconfig.node.json,
// no DOM), the Function (Workers) and the renderer (Node) read its output.

import { shardSlug } from "../features/links/shardLinks";
import type { Shard } from "../types/types";
import type { ShareMeta } from "./types";

/** What buildShareMeta reads from fusion-data.json (its shards, keyed by display id, in file order). */
export interface ShareMetaSource {
  shards: Record<string, Pick<Shard, "name" | "rarity" | "internal_id">>;
}

/** `{ dataVersion, shards: { [internalId]: [displayId, name, rarity, slug] } }` in fusion-data order. */
export const buildShareMeta = (fusionData: ShareMetaSource, dataVersion: string): ShareMeta => ({
  dataVersion,
  shards: Object.fromEntries(
    Object.entries(fusionData.shards).map(([displayId, shard]) => [shard.internal_id, [displayId, shard.name, shard.rarity, shardSlug(shard)]]),
  ),
});
