export {
  SEARCH_LIMITS,
  SEARCH_TIERS,
  createShardSearchIndex,
  emptyShardSearchResult,
  highlightSegments,
  searchShardIndex,
  type HighlightSegment,
  type MatchRange,
  type SearchField,
  type SearchableShard,
  type ShardSearchGroup,
  type ShardSearchHit,
  type ShardSearchIndex,
  type ShardSearchOptions,
  type ShardSearchResult,
  type ShardTitles,
} from "./shardSearch";
export {
  SEARCH_KEYSHORTCUTS,
  isSearchShortcut,
  isTypingTarget,
  searchShortcutKeys,
  searchShortcutKind,
  useSearchShortcut,
  type SearchShortcutOptions,
  type ShortcutKeyEvent,
} from "./useSearchShortcut";
export { prefetchShardSearch, useShardSearch, type ShardSearchState, type UseShardSearchOptions } from "./useShardSearch";
// The header imports the files directly (ShardSearchBox, searchLoader, useSearchShortcut): this barrel also pulls in the
// search core, which the header loads only on first use.
export { SEARCH_RESULT_LIMIT, loadSearchResults, prefetchSearch, searchOptionId, type SearchResultsReport } from "./searchLoader";
