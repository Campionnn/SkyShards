/**
 * Hypixel identifiers → site shard ids, with the data the site calculates with (import v2 passes Hypixel's ids
 * through: the server's own stale copies dropped new shards, audit A3/A4). Shards come as internal ids (`SHARD_NEWT`,
 * fusion-data.json `internal_id`), attributes as Hypixel's attribute keys (`decent_karma`, desc.json `id`). Ids the
 * data doesn't know yet are listed, never dropped silently.
 */
import { loadShardDescriptions } from "../../data/shardDescriptions";
import { DataService } from "../../services/dataService";
import type { FusionJson, Shard } from "../../types/types";

export interface ImportShardInfo {
  id: string;
  name: string;
  rarity: Shard["rarity"];
}

export interface ImportContext {
  /** Site id → name and rarity. */
  readonly shards: ReadonlyMap<string, ImportShardInfo>;
  /** Internal id without the `SHARD_` prefix, upper case → site id. */
  readonly byInternalId: ReadonlyMap<string, string>;
  /** Attribute key, lower case → site id. */
  readonly byAttributeKey: ReadonlyMap<string, string>;
}

/** `SHARD_PACKRAT_SKULL`, `packrat_skull` and `PACKRAT_SKULL` are the same shard. */
const internalKey = (raw: string): string =>
  raw
    .trim()
    .toUpperCase()
    .replace(/^SHARD_/, "");

const attributeKey = (raw: string): string => raw.trim().toLowerCase();

/** The lookup tables, from fusion-data.json's shards and desc.json (`id` = the Hypixel attribute key). */
export const buildImportContext = (fusion: Pick<FusionJson, "shards">, descriptions: Readonly<Record<string, { id?: unknown }>>): ImportContext => {
  const shards = new Map<string, ImportShardInfo>();
  const byInternalId = new Map<string, string>();
  const byAttributeKey = new Map<string, string>();
  for (const [id, shard] of Object.entries(fusion.shards)) {
    shards.set(id, { id, name: shard.name, rarity: shard.rarity });
    if (typeof shard.internal_id === "string" && shard.internal_id !== "") byInternalId.set(internalKey(shard.internal_id), id);
  }
  for (const [id, description] of Object.entries(descriptions)) {
    if (shards.has(id) && typeof description.id === "string" && description.id !== "") byAttributeKey.set(attributeKey(description.id), id);
  }
  return { shards, byInternalId, byAttributeKey };
};

let pending: Promise<ImportContext> | null = null;

/** The context from the site's own data (loaded once; a failed load can be retried). */
export const loadImportContext = (): Promise<ImportContext> => {
  pending ??= Promise.all([DataService.getInstance().loadFusionJson(), loadShardDescriptions()]).then(
    ([fusion, descriptions]) => buildImportContext(fusion, descriptions),
    (error: unknown) => {
      pending = null;
      throw error;
    },
  );
  return pending;
};

/** The site id of a shard internal id, with or without the `SHARD_` prefix, any case. */
export const siteIdForShard = (ctx: ImportContext, internalId: string): string | undefined => ctx.byInternalId.get(internalKey(internalId));

/** The site id of a Hypixel attribute key, any case. */
export const siteIdForAttribute = (ctx: ImportContext, key: string): string | undefined => ctx.byAttributeKey.get(attributeKey(key));

export interface MappedCounts {
  /** Site id → count. */
  counts: Map<string, number>;
  /** Hypixel ids the site's data doesn't know (yet), as sent. */
  unknown: string[];
}

const mapCounts = (
  raw: Readonly<Record<string, number>>,
  siteId: (key: string) => string | undefined,
  merge: (a: number, b: number) => number,
): MappedCounts => {
  const counts = new Map<string, number>();
  const unknown: string[] = [];
  for (const [key, count] of Object.entries(raw)) {
    const id = siteId(key);
    if (id === undefined) unknown.push(key);
    else counts.set(id, counts.has(id) ? merge(counts.get(id)!, count) : count);
  }
  return { counts, unknown };
};

/** Shard counts by site id; one shard sent under two spellings is summed. */
export const mapShardCounts = (ctx: ImportContext, raw: Readonly<Record<string, number>>): MappedCounts =>
  mapCounts(
    raw,
    (key) => siteIdForShard(ctx, key),
    (a, b) => a + b,
  );

/** Attribute counts by site id; one attribute sent under two spellings keeps the higher count. */
export const mapAttributeCounts = (ctx: ImportContext, raw: Readonly<Record<string, number>>): MappedCounts =>
  mapCounts(raw, (key) => siteIdForAttribute(ctx, key), Math.max);
