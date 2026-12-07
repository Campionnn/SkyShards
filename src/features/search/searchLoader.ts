import type { Shard } from "../../types/types";

// The header search's field is on every page, its matching and its list are not: the field (ShardSearchBox) is in the
// entry chunk, the list, the search core and the data load (SearchResults → useShardSearch → shardSearch) come in a
// chunk of their own, on focus, the shortcut, or the first letter. Kept small and React-free: the entry imports it.

/** Rows shown at most; the footer says how many more matched. */
export const SEARCH_RESULT_LIMIT = 8;

/** What the list reports back to its field, for ↑↓, Enter and the combobox's aria attributes. */
export interface SearchResultsReport {
  /** The matching shards shown, best first. */
  shards: readonly Shard[];
}

/** The list's chunk (SearchResults, the search core, the data load). */
export const loadSearchResults = () => import("./searchChunk");

/** Starts loading the list's code and what it searches (the shard list, then the attribute titles), without waiting. */
export const prefetchSearch = (): void => {
  loadSearchResults()
    .then((m) => m.prefetchShardSearch())
    .catch(() => undefined);
};

/** The option's DOM id (the field's aria-activedescendant points at it). */
export const searchOptionId = (listId: string, shard: Pick<Shard, "id">): string => `${listId}-${shard.id}`;
