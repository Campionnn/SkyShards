import { SHARD_INTERNAL_IDS } from "./shardIds.generated";

/*
 * Stable shard ids for saved data (PLAN P3.4).
 *
 * Saved data is keyed by display ids (C1, U59, …), which game updates renumber (Night Squid
 * C8 became Inkling C32). Every saved value keeps its plain shape; next to them, the key
 * `shard_id_map` records which numbering they were written in (this module's table: display id
 * -> internal_id, and its hash). When the table changes, localStorage.ts translates every saved
 * id old id -> internal_id -> new id before anything reads it, so owned shards stay with their
 * shard instead of landing on whatever now has the old number.
 *
 * The table is generated from public/fusion-data.json (scripts/generate-shard-ids.ts) because it
 * is needed synchronously at startup, before fusion-data.json (3 MB) is fetched.
 */

/** This build's table, as an 8-digit hash: equal hashes, equal numbering. */
export const SHARD_DATA_VERSION: string = (() => {
  // FNV-1a over "id=internal_id;" in table order.
  let hash = 0x811c9dc5;
  for (const [id, internalId] of Object.entries(SHARD_INTERNAL_IDS)) {
    for (const char of `${id}=${internalId};`) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return hash.toString(16).padStart(8, "0");
})();

const byInternal = new Map(Object.entries(SHARD_INTERNAL_IDS).map(([id, internalId]) => [internalId, id]));

export const internalIdOf = (id: string): string | undefined => SHARD_INTERNAL_IDS[id];
export const idOfInternal = (internalId: string): string | undefined => byInternal.get(internalId);

/** What `shard_id_map` holds: the numbering saved data was written in. */
export interface ShardIdMap {
  version: string;
  /** Display id -> internal_id. */
  ids: Record<string, string>;
}

export const currentShardIdMap = (): ShardIdMap => ({ version: SHARD_DATA_VERSION, ids: { ...SHARD_INTERNAL_IDS } });

/**
 * Old display id -> this build's, through internal ids. Undefined: the old numbering didn't
 * have the id, or this build's data no longer has its shard; such entries are dropped.
 */
export const idTranslator =
  (previous: ShardIdMap) =>
  (id: string): string | undefined => {
    const internalId = previous.ids[id];
    return internalId === undefined ? undefined : idOfInternal(internalId);
  };
