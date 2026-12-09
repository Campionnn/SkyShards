import { gunzipSync } from "node:zlib";

/**
 * Test helper: ports of how the two list-based mods read a SkyShards export.
 *
 * SkyHanni (SkyHanniStudios/SkyHanni @ 72aae04, ShardTrackerDisplay.importFromSkyShards): accepts the
 * "<NoFrillsRecipe>(V" and "<SkyHanniRecipe>(V" prefixes; parses [{name, needed: Int, source?}] with
 * Gson (a fractional `needed` fails the whole import); skips entries whose source is set and isn't
 * "Direct"; finds the shard by name (ItemResolutionQuery.attributeNameToInternalName: "SHARD_" + NAME,
 * after a few renames of its own, looked up among the Bazaar ids) and skips it if that fails; tracks
 * `needed` per shard, a later entry replacing an earlier one. It shows "in Hunting Box / needed".
 *
 * NoFrills (WhatYouThing/NoFrills @ 9562187, ShardTracker.importTreeData): parses
 * [{name, needed: long, source}] after the first ":"; adds `needed` to an entry with the same name and
 * source, else adds one with 0 obtained. "obtained" then counts the shards gained from chat or, with
 * its "Apply From Box" setting (off by default), is set to the Hunting Box amount. It shows
 * "obtained/needed".
 */

export interface ExportEntry {
  name: string;
  needed: number;
  source?: string;
}

export const decodeList = (exported: string): ExportEntry[] => {
  const payload = exported.slice(exported.indexOf(":") + 1);
  return JSON.parse(gunzipSync(Buffer.from(payload.trim(), "base64")).toString("utf8")) as ExportEntry[];
};

/**
 * SkyHanni's lookup: the name in capitals with underscores, renamed by SkyHanni's shard_name_overrides,
 * then "SHARD_" + that if it is a Bazaar id (bazaarOverrides); null when it isn't.
 */
export const skyHanniLookup = (bazaarIds: Iterable<string>, renames: Record<string, string>) => {
  const ids = new Set(bazaarIds);
  return (name: string): string | null => {
    const upper = name.toUpperCase().split(" ").join("_");
    const id = `SHARD_${renames[upper] ?? upper}`;
    return ids.has(id) ? id : null;
  };
};

/** SkyHanni: per tracked Bazaar id, what is still missing (needed − Hunting Box). `box` is by Bazaar id. */
export const skyHanniStillNeeded = (exported: string, box: ReadonlyMap<string, number>, lookup: (name: string) => string | null) => {
  if (!/^<(NoFrills|SkyHanni)Recipe>\(V/.test(exported)) throw new Error("SkyHanni rejects this prefix");
  const tracked = new Map<string, number>();
  for (const entry of decodeList(exported)) {
    if (!Number.isInteger(entry.needed)) throw new Error(`Gson can't read needed=${entry.needed} as an Int`);
    if (entry.source != null && entry.source !== "Direct") continue;
    const id = lookup(entry.name);
    if (id) tracked.set(id, entry.needed);
  }
  return new Map([...tracked].map(([id, needed]) => [id, Math.max(0, needed - (box.get(id) ?? 0))]));
};

/**
 * NoFrills: per "name|source", what is still missing (needed − obtained). `box` is by lower-case name.
 * "Apply From Box" sets one entry per name (getTrackedShard: with several, the last one not done yet,
 * which right after an import is the last one).
 */
export const noFrillsStillNeeded = (exported: string, box: ReadonlyMap<string, number>, { applyFromBox = false } = {}) => {
  const tracked = new Map<string, { name: string; needed: number; obtained: number }>();
  for (const entry of decodeList(exported)) {
    const name = entry.name.toLowerCase();
    const key = `${name}|${entry.source}`;
    const needed = Math.trunc(entry.needed); // getAsLong
    const existing = tracked.get(key);
    if (existing) existing.needed += needed;
    else tracked.set(key, { name, needed, obtained: 0 });
  }
  if (applyFromBox) {
    const lastOfName = new Map<string, { obtained: number }>();
    for (const entry of tracked.values()) lastOfName.set(entry.name, entry);
    for (const [name, entry] of lastOfName) entry.obtained = box.get(name) ?? 0;
  }
  return new Map([...tracked].map(([key, { needed, obtained }]) => [key, Math.max(0, needed - obtained)]));
};
