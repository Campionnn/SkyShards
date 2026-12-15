import type { Shard } from "../../types/types";

// Browse All Shards' list (pure): today's search, name, family or type, in the data's order; the rarity chips (none = all).

export const browseShards = <T extends Pick<Shard, "name" | "family" | "type" | "rarity">>(
  shards: readonly T[],
  query: string,
  rarities: ReadonlySet<string>,
): T[] => {
  const q = query.trim().toLowerCase();
  return shards.filter(
    (shard) =>
      (rarities.size === 0 || rarities.has(shard.rarity)) &&
      (!q || [shard.name, shard.family, shard.type].some((text) => (text ?? "").toLowerCase().includes(q))),
  );
};

/** A suggestion's second line: "Elemental Family · Global"; the type alone for Unknown Family. */
export const familyLine = (shard: Pick<Shard, "family" | "type">): string =>
  shard.family && shard.family !== "Unknown Family" ? `${shard.family} · ${shard.type}` : shard.type;
