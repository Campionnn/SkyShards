// The header search's lazily loaded part, as one chunk (searchLoader.ts imports it dynamically): the list, the search
// core and the data load. One entry point, so Rollup keeps them together instead of hoisting the shared core into the
// entry chunk.
export { SearchResults } from "./SearchResults";
export { prefetchShardSearch } from "./useShardSearch";
