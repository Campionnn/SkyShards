import type { MarketSettings } from "../../services/profitCalculator";
import type { Data, RecipeTree } from "../../types/types";
import type { TableId } from "./profitSettings";
import { TABLE_MODELS, chainsFor, type TableModel } from "./tableModels";
import { effectiveSort, filterRows, sortRowsBy } from "./tableState";
import type { Loaded, SortState } from "./types";

/*
 * What one tab shows, worked out without React: build the tab's rows (cached), filter, sort and
 * keep the first page. The profit worker (workers/profitWorker.ts) runs this, so the 130,000+
 * row tabs are never built or sorted on the main thread; only the rows on screen come back.
 */

/** Everything a tab's view depends on besides the market. */
export interface ViewQuery {
  tab: TableId;
  settings: MarketSettings;
  /** Search text as typed. */
  query: string;
  onlyProfitable: boolean;
  minVolume: number;
  /** Percent; 0 means no limit. */
  maxSpreadPercent: number;
  /** The saved sort, if any; the tab's default otherwise. */
  sort: SortState | undefined;
  /** How many of the sorted rows to send back. */
  limit: number;
}

export interface TableView<R> {
  tab: TableId;
  /** The sort that was applied (the saved one, or the tab's default). */
  sort: SortState;
  /** The first `limit` rows, filtered and sorted. */
  rows: R[];
  /** Rows before filtering. */
  total: number;
  /** Rows after filtering. */
  shown: number;
  /** The model's totals over all rows (before filtering), if it has any. */
  totals: Record<string, number> | null;
}

/** Rows kept per market: a few settings combinations of a few tabs (the fusion tabs hold 130,000+ rows each). */
const ROW_CACHE_SIZE = 4;

/** Built rows per market and settings, and lower-case shard names per data, reused between views. */
export class ViewCache {
  private rowsByMarket = new WeakMap<Loaded, Map<string, unknown[]>>();
  private namesByData = new WeakMap<Data, Map<string, string>>();

  rows<R>(loaded: Loaded, tab: TableId, settings: MarketSettings, build: () => R[]): R[] {
    let byKey = this.rowsByMarket.get(loaded);
    if (!byKey) this.rowsByMarket.set(loaded, (byKey = new Map()));
    const key = `${tab}|${settings.buyMode}|${settings.sellMode}|${settings.taxPercent}|${settings.marketShare}`;
    const cached = byKey.get(key);
    if (cached) return cached as R[];
    const rows = build();
    if (byKey.size >= ROW_CACHE_SIZE) byKey.delete(byKey.keys().next().value!);
    byKey.set(key, rows);
    return rows;
  }

  lowerNames(data: Data): ReadonlyMap<string, string> {
    let names = this.namesByData.get(data);
    if (!names) this.namesByData.set(data, (names = new Map(Object.entries(data.shards).map(([id, shard]) => [id, shard.name.toLowerCase()]))));
    return names;
  }
}

/** One tab's view: what ActiveTable used to work out on the main thread, the same way. */
export const computeView = (loaded: Loaded, request: ViewQuery, cache: ViewCache = new ViewCache()): TableView<unknown> => {
  const model = TABLE_MODELS[request.tab] as unknown as TableModel<{ volume: number }>;
  const rows = cache.rows(loaded, request.tab, request.settings, () => model.rows(loaded, request.settings));
  const filtered = filterRows(rows, model, {
    query: request.query.trim().toLowerCase(),
    lowerNames: cache.lowerNames(loaded.data),
    onlyProfitable: model.profitOf !== undefined && request.onlyProfitable,
    minVolume: request.minVolume,
    maxSpreadPercent: model.spreadOf ? request.maxSpreadPercent : 0,
  });
  const sort = effectiveSort(request.sort, (columnId) => Object.hasOwn(model.sortKeys, columnId), model.initialSort);
  const sortKey = model.sortKeys[sort.column];
  const sorted = sortRowsBy(filtered, sort.direction, (row) => sortKey(row, loaded.data));
  return {
    tab: request.tab,
    sort,
    rows: sorted.slice(0, request.limit),
    total: rows.length,
    shown: filtered.length,
    totals: model.totals ? model.totals(rows) : null,
  };
};

// ─── Worker protocol ───

/** Main thread → profit worker. Messages arrive in order, so a market is always there before its views. */
export type ProfitRequest =
  | { type: "market"; marketId: number; loaded: Loaded }
  /**
   * `channel` (default "table"): views on different channels don't replace each other (a page asks for its table, a
   * one-row headline and the best-path check at once); on one channel only the newest queued view is answered.
   */
  | { type: "view"; id: number; marketId: number; query: ViewQuery; channel?: string }
  | { type: "chainTree"; id: number; marketId: number; settings: MarketSettings; outputId: string };

/** Profit worker → main thread: one answer per view or chainTree request. */
export type ProfitResponse =
  | { type: "view"; id: number; view: TableView<unknown> }
  | { type: "chainTree"; id: number; tree: RecipeTree }
  /** A newer view request arrived before this one was worked on, so it was dropped. */
  | { type: "skipped"; id: number }
  | { type: "error"; id: number; message: string };

/**
 * The profit worker's logic. It keeps the latest market (and its cached rows); of the view
 * requests that pile up on one channel while it works, only the newest is answered (the others
 * are "skipped"), so typing in a setting never queues a rebuild per keystroke.
 */
export const createProfitServer = (post: (response: ProfitResponse) => void, schedule: (run: () => void) => void = (run) => setTimeout(run, 0)) => {
  let market: { id: number; loaded: Loaded } | null = null;
  // The newest queued view per channel, answered together on the next scheduled run.
  let pendingViews = new Map<string, Extract<ProfitRequest, { type: "view" }>>();
  let scheduled = false;
  const cache = new ViewCache();

  const marketFor = (id: number, marketId: number): Loaded | null => {
    if (market?.id === marketId) return market.loaded;
    post({ type: "error", id, message: `No market ${marketId}` });
    return null;
  };

  const answer = (id: number, work: () => ProfitResponse) => {
    try {
      post(work());
    } catch (error: unknown) {
      post({ type: "error", id, message: error instanceof Error ? error.message : String(error) });
    }
  };

  const flushViews = () => {
    const requests = [...pendingViews.values()];
    pendingViews = new Map();
    scheduled = false;
    for (const request of requests) {
      const loaded = marketFor(request.id, request.marketId);
      if (loaded) answer(request.id, () => ({ type: "view", id: request.id, view: computeView(loaded, request.query, cache) }));
    }
  };

  return {
    receive(request: ProfitRequest) {
      switch (request.type) {
        case "market":
          market = { id: request.marketId, loaded: request.loaded };
          break;
        case "view": {
          const channel = request.channel ?? "table";
          const queued = pendingViews.get(channel);
          if (queued) post({ type: "skipped", id: queued.id });
          pendingViews.set(channel, request);
          if (!scheduled) {
            scheduled = true;
            schedule(flushViews);
          }
          break;
        }
        case "chainTree": {
          const loaded = marketFor(request.id, request.marketId);
          if (loaded) answer(request.id, () => ({ type: "chainTree", id: request.id, tree: chainsFor(loaded, request.settings).treeFor(request.outputId) }));
          break;
        }
      }
    },
  };
};
