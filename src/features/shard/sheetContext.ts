import { createContext, useCallback, useContext, useMemo, useReducer, useRef } from "react";
import { useShards } from "../../hooks/useShards";
import { resolveShardParam } from "../links";
import {
  INITIAL_SHEET_STATE,
  currentEntry,
  entryShardId,
  previousEntry,
  sheetReducer,
  type FocusTarget,
  type SheetEntry,
  type SheetSection,
} from "./sheetState";

// The ShardSheet's API for the whole app (connected-site S-SHEET-01). Any shard label calls `useShardSheet().openShard(id)`;
// the provider (mounted once at the app root with the UI, later) gets its value from `useShardSheetController()`.
// No JSX here, so react-refresh keeps working for the component files.

export interface OpenShardOptions {
  /** Bring this section into view. */
  section?: SheetSection;
  /** Focus returns here on close (the label that opened it). Default: `anchor`. */
  returnFocus?: FocusTarget | null;
  /**
   * The shard name it was opened from: on a wide screen the peek opens at it (and it is tinted meanwhile). Without
   * one (search, links), or on a phone, the dialog opens.
   */
  anchor?: HTMLElement | null;
}

export interface ShardSheetApi {
  /** False for the stand-in `useShardSheet` returns without a provider: labels can render static then. */
  available: boolean;
  isOpen: boolean;
  /** The entry shown (null while closed). Its `key` changes on every open, swap, Back and section change. */
  current: SheetEntry | null;
  /** The shown shard's display id once the shard list is loaded and the query matched; null otherwise (`useShardSheetData` says which). */
  currentShardId: string | null;
  /** What Back returns to ("Back to Ghost"), or null. */
  previous: SheetEntry | null;
  canGoBack: boolean;
  stack: readonly SheetEntry[];
  /** From outside the sheet: shows the shard and starts a new Back stack. Ids, slugs, names and internal ids all work. */
  openShard: (shardIdOrSlug: string, options?: OpenShardOptions) => void;
  /** From inside the sheet: shows another shard in place and pushes (Back returns). Opens normally while closed. */
  swapShard: (shardIdOrSlug: string, options?: OpenShardOptions) => void;
  back: () => void;
  /** Closes and returns focus to the label that opened it (if it is still on the page). */
  close: () => void;
}

const noop = () => {};

/** What `useShardSheet` returns when no provider is mounted (Greenhouse's `useOptionalOpenInfo` → null): every call does nothing. */
export const NO_SHARD_SHEET: ShardSheetApi = {
  available: false,
  isOpen: false,
  current: null,
  currentShardId: null,
  previous: null,
  canGoBack: false,
  stack: [],
  openShard: noop,
  swapShard: noop,
  back: noop,
  close: noop,
};

export const ShardSheetContext = createContext<ShardSheetApi | null>(null);

/** The app's sheet, or `NO_SHARD_SHEET` outside a provider (tests, isolated renders). */
export const useShardSheet = (): ShardSheetApi => useContext(ShardSheetContext) ?? NO_SHARD_SHEET;

/**
 * The API for content shown inside the sheet: `openShard` swaps in place (Back returns) instead of starting over.
 * The sheet wraps its body in a provider with this value (memoise it on `api`).
 */
export const insideSheet = (api: ShardSheetApi): ShardSheetApi => ({ ...api, openShard: api.swapShard });

/**
 * Focus after the closing render (the dialog or sheet has let go of it by then), unless `stillWanted` says otherwise by
 * then: an outside press that closed the peek may be the press that opens another one.
 */
const focusLater = (target: FocusTarget, stillWanted: () => boolean) => {
  if (target.isConnected === false) return;
  const focus = () => {
    if (stillWanted() && target.isConnected !== false) target.focus({ preventScroll: true });
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(focus);
  else focus();
};

/** The provider's value: the reducer (sheetState.ts) plus lenient id resolution against the shard list. */
export const useShardSheetController = (): ShardSheetApi => {
  const { shards } = useShards();
  const [state, dispatch] = useReducer(sheetReducer, INITIAL_SHEET_STATE);
  /** Counts opens, so a focus return scheduled by a close is dropped when the sheet opened again meanwhile. */
  const opens = useRef(0);

  const open = useCallback(
    (query: string, options: OpenShardOptions | undefined, swap: boolean) => {
      opens.current++;
      dispatch({
        type: "open",
        query,
        shardId: resolveShardParam(query, shards)?.id ?? null,
        section: options?.section ?? null,
        returnFocus: options?.returnFocus ?? options?.anchor ?? null,
        swap,
      });
    },
    [shards],
  );
  const openShard = useCallback((query: string, options?: OpenShardOptions) => open(query, options, false), [open]);
  const swapShard = useCallback((query: string, options?: OpenShardOptions) => open(query, options, true), [open]);
  const back = useCallback(() => dispatch({ type: "back" }), []);
  const { returnFocus, isOpen } = state;
  const close = useCallback(() => {
    if (!isOpen) return;
    dispatch({ type: "close" });
    const at = opens.current;
    if (returnFocus) focusLater(returnFocus, () => opens.current === at);
  }, [isOpen, returnFocus]);

  return useMemo(() => {
    const current = currentEntry(state);
    const previous = previousEntry(state);
    return {
      available: true,
      isOpen: state.isOpen,
      current,
      currentShardId: current ? entryShardId(current, shards) : null,
      previous,
      canGoBack: previous !== null,
      stack: state.stack,
      openShard,
      swapShard,
      back,
      close,
    };
  }, [state, shards, openShard, swapShard, back, close]);
};
