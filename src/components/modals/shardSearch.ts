import { DEFAULT_FILTER_CONFIG, filterShards, sortByShardKey, sortShardsByNameWithPrefixAwareness } from "../../utilities";
import type { Shard } from "../../types/types";

export const RARITY_OPTIONS = [
  { value: "all", label: "All Rarities", color: "text-fg" },
  { value: "common", label: "Common", color: "text-rarity-common" },
  { value: "uncommon", label: "Uncommon", color: "text-rarity-uncommon" },
  { value: "rare", label: "Rare", color: "text-rarity-rare" },
  { value: "epic", label: "Epic", color: "text-rarity-epic" },
  { value: "legendary", label: "Legendary", color: "text-rarity-legendary" },
];

/** Filter by query and rarity; name matches that start with the query come first. */
export const searchShards = <T extends Shard>(shards: T[], query: string, rarity: string): T[] => {
  const filtered = filterShards(shards, { query, rarity, searchConfig: DEFAULT_FILTER_CONFIG });
  if (!query.trim()) return filtered.sort(sortByShardKey);

  const lowerQuery = query.toLowerCase();
  return filtered.sort((a, b) => {
    const aStarts = a.name.toLowerCase().startsWith(lowerQuery);
    const bStarts = b.name.toLowerCase().startsWith(lowerQuery);
    if (aStarts !== bStarts) return aStarts ? -1 : 1;
    return sortShardsByNameWithPrefixAwareness(a, b);
  });
};
