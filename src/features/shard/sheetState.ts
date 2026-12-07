// The global ShardSheet's state (connected-site S-SHEET-01, PLAN §4.1): which shard it shows and the Back stack.
// Greenhouse semantics (InfoModalContext + CropMutationInfoModal): opening from outside the sheet starts a new stack,
// a shard opened from inside the sheet swaps it in place and pushes, Back pops. Pure (no React, no DOM), so it serves
// any presentation (dialog, side sheet, peek) and is tested in node.

import { normalizeShardKey, resolveShardParam, type ShardRef } from "../links";

/** The sheet's sections, in reading order: `openShard(id, { section })` scrolls to one; the shard page uses them as anchors. */
export const SHEET_SECTIONS = ["overview", "rate", "recipes", "market", "line", "yours"] as const;
export type SheetSection = (typeof SHEET_SECTIONS)[number];

/** What focus returns to when the sheet closes (the label that opened it). Structural, so this module needs no DOM. */
export interface FocusTarget {
  focus: (options?: FocusOptions) => void;
  /** An element removed from the page meanwhile is skipped. */
  readonly isConnected?: boolean;
}

/** One shard shown by the sheet. */
export interface SheetEntry {
  /** What was asked for: a display id, slug, name or internal id (resolved leniently, `resolveShardParam`). */
  query: string;
  /** The display id it resolved to when opened; null when the shard list wasn't loaded yet or nothing matched (see `entryShardId`). */
  shardId: string | null;
  /** The section to bring into view, if any. */
  section: SheetSection | null;
  /** Unique per open, swap and section change: the shown entry changed (scroll to the top or the section, focus the body). */
  key: number;
}

export interface SheetState {
  isOpen: boolean;
  /** Oldest first; the last entry is the one shown. Empty while closed. */
  stack: readonly SheetEntry[];
  /** Where focus goes on close: the target given by the open that started this stack. */
  returnFocus: FocusTarget | null;
  /** Next entry key (keeps counting across closes, so keys never repeat). */
  nextKey: number;
}

export const INITIAL_SHEET_STATE: SheetState = { isOpen: false, stack: [], returnFocus: null, nextKey: 1 };

/** Back stack depth kept; older entries are dropped (a long browse inside the sheet can't grow it forever). */
export const MAX_SHEET_STACK = 50;

export type SheetAction =
  | {
      type: "open";
      query: string;
      /** The display id `query` resolves to, when the caller could resolve it (`resolveShardParam`); null otherwise. */
      shardId: string | null;
      section?: SheetSection | null;
      returnFocus?: FocusTarget | null;
      /** From inside the sheet: show it in place and push (Back returns). From outside (false): start a new stack. */
      swap?: boolean;
    }
  | { type: "back" }
  | { type: "close" };

/** Both name the same shard: by resolved id when both have one, else by the normalised query. */
const sameShard = (a: Pick<SheetEntry, "query" | "shardId">, b: Pick<SheetEntry, "query" | "shardId">): boolean =>
  a.shardId !== null && b.shardId !== null ? a.shardId === b.shardId : normalizeShardKey(a.query) === normalizeShardKey(b.query);

export const sheetReducer = (state: SheetState, action: SheetAction): SheetState => {
  switch (action.type) {
    case "open": {
      const query = action.query.trim();
      if (!query) return state;
      const entry: SheetEntry = { query, shardId: action.shardId, section: action.section ?? null, key: state.nextKey };
      const nextKey = state.nextKey + 1;
      // From outside (or while closed): a new stack, focus returns to whoever opened it.
      if (!action.swap || !state.isOpen || state.stack.length === 0) {
        return { isOpen: true, stack: [entry], returnFocus: action.returnFocus ?? null, nextKey };
      }
      // From inside: the shard already shown only moves to the section; anything else is pushed.
      const top = state.stack[state.stack.length - 1];
      if (sameShard(top, entry)) {
        if (entry.section === null || entry.section === top.section) return state;
        return { ...state, stack: [...state.stack.slice(0, -1), { ...top, section: entry.section, key: entry.key }], nextKey };
      }
      return { ...state, stack: [...state.stack, entry].slice(-MAX_SHEET_STACK), nextKey };
    }
    case "back":
      if (!state.isOpen || state.stack.length < 2) return state;
      return { ...state, stack: state.stack.slice(0, -1) };
    case "close":
      if (!state.isOpen) return state;
      return { ...INITIAL_SHEET_STATE, nextKey: state.nextKey };
  }
};

/** The entry shown, or null while closed. */
export const currentEntry = (state: SheetState): SheetEntry | null => (state.isOpen ? (state.stack[state.stack.length - 1] ?? null) : null);

/** The entry Back returns to, or null when there is none. */
export const previousEntry = (state: SheetState): SheetEntry | null => (state.isOpen ? (state.stack[state.stack.length - 2] ?? null) : null);

/**
 * The display id an entry shows: the id it was opened with, else its query resolved against `shards` (a sheet opened
 * from a deep link before the data loaded resolves once it has). Null: unknown, or the list isn't loaded yet.
 */
export const entryShardId = (entry: Pick<SheetEntry, "query" | "shardId">, shards: readonly ShardRef[]): string | null =>
  entry.shardId ?? resolveShardParam(entry.query, shards)?.id ?? null;
