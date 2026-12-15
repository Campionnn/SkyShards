import { parseRecipesParams, shardSlug, withSearchParams, type SearchInput, type ShardRef } from "../links/shardLinks";
import type { Side } from "./model";

// The Recipes page's selection in the URL (S-LINK-03, pure): `?out=<shard>` ("How to make") / `?in=<shard>` ("What can you
// make with"; `out` wins when both are given). Picking writes the URL with replace; a link from outside wins over the
// remembered selection (RecipeStateContext); without one, the remembered selection goes into the URL (a reload keeps it).
// An unknown shard (since S6) is said inline on the page ("No shard called “zzz”") instead of a toast.

export interface Selection<T> {
  side: Side;
  shard: T;
}

/** What to do with a search that came from outside the page (first load, a followed link, Back / Forward). */
export type LinkAction<T> =
  /** The link names a shard: select it (it replaces the remembered selection). */
  | { kind: "select"; selection: Selection<T>; search: string }
  /** The link names no shard: say so; the remembered selection stays remembered, the URL keeps the link. */
  | { kind: "unknown"; value: string }
  /** No link: the remembered selection (or nothing) goes into the URL. */
  | { kind: "write"; search: string };

/** The search with the selection written in (the other side's parameter removed; nothing selected removes both). */
export const selectionSearch = (search: SearchInput, selection: Selection<Pick<ShardRef, "name">> | null): string =>
  withSearchParams(search, {
    out: selection?.side === "out" ? shardSlug(selection.shard) : null,
    in: selection?.side === "in" ? shardSlug(selection.shard) : null,
  });

/** One side drives the page: the picked input when no output is picked, and the other way round. */
export const selectionOf = <T>(input: T | null, output: T | null): Selection<T> | null =>
  input && !output ? { side: "in", shard: input } : output && !input ? { side: "out", shard: output } : null;

export const readRecipesLink = <T extends ShardRef>(search: SearchInput, shards: readonly T[], remembered: Selection<T> | null): LinkAction<T> => {
  const { selection, unknown } = parseRecipesParams(search, shards);
  // The search as the page writes it (slugs; an id or a name in the link is rewritten).
  if (selection) return { kind: "select", selection, search: selectionSearch(search, selection) };
  if (unknown.length > 0) return { kind: "unknown", value: unknown[0] };
  return { kind: "write", search: selectionSearch(search, remembered) };
};
