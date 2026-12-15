import { parseShardsParams, type SearchInput } from "../links";
import type { Rarity, TypeFilter } from "./model";

// The page's URL (connected-site S-LINK-06, kept as today): `?q=&rarity=&type=` start the search and filters and follow them
// both ways (replace, no history entries; `q` once typing pauses), and `?shard=<id|slug>` shows one shard (now opened, with
// its lore; judge P0-3) until "Show all shards" or a new search. Pure: urlState.test.ts.

export interface UrlFilters {
  q: string;
  rarity: Rarity | "all";
  type: TypeFilter;
}

/** The search and filters a URL carries (junk rarity / type = all; `q` cut to 100 characters). */
export const readUrlFilters = (search: SearchInput): UrlFilters => {
  const params = parseShardsParams(search);
  return { q: params.q, rarity: params.rarity ?? "all", type: params.type ?? "all" };
};

/** The URL changes for the search and filters: a blank search and "all" drop their parameter. */
export const urlChanges = (filters: UrlFilters): Record<"q" | "rarity" | "type", string | null> => ({
  q: filters.q.trim() ? filters.q : null,
  rarity: filters.rarity === "all" ? null : filters.rarity,
  type: filters.type === "all" ? null : filters.type,
});

/** `?shard=`, trimmed; null when missing or blank. */
export const shardParamOf = (search: SearchInput): string | null => new URLSearchParams(search).get("shard")?.trim() || null;

/** How long typing pauses before `?q=` follows the search. */
export const QUERY_URL_DELAY_MS = 300;
