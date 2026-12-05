import type { ShardDescriptions } from "../types/shardDescription";
import DESC_JSON from "../desc.json";

/** Exporter-generated titles, descriptions and how-to-hunt text, keyed by shard id. */
export const SHARD_DESCRIPTIONS = DESC_JSON as unknown as ShardDescriptions;
