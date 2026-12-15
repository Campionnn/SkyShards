import { createContext, useContext } from "react";
import type { DataColumn, DataSort } from "../../components/ui/dataTableRules";
import type { FusionsView, PageTab, ProfitSettings, TabState, TableId } from "../../components/profit/profitSettings";
import type { Loaded } from "../../components/profit/types";
import type { ChainRow, FarmFusionRow, FarmingRow, FlipRow, FusionRow, InventoryRow, MarketSettings } from "../../services";

// The Profits page's contract (P6.4 build, docs/revamp/profits-revamp.md §4): shell/ (the page, its state, the market load,
// settings, the sticky bar, headlines, states) provides it through ProfitsContext; columns.tsx, detail/ and book/ read it.

/** Any row of any table. */
export type AnyRow = FarmingRow | FusionRow | ChainRow | FlipRow | FarmFusionRow | InventoryRow;
export type ProfitColumn = DataColumn<AnyRow>;

/** The loaded market and how fresh it is. */
export interface ProfitsMarket {
  loaded: Loaded | null;
  /** The last load failed (the rows, if any, are the previous prices). */
  failed: boolean;
  refreshing: boolean;
  /** Drops the cached Bazaar and loads it again. */
  refresh: () => void;
  /** The last Refresh brought back the snapshot already shown ("Already the newest prices"). */
  unchanged: boolean;
  /** The mayor or minister whose perk quadruples the tax, or null. */
  mayorTaxSource: string | null;
  taxMultiplier: number;
  effectiveTax: number;
  /** What the worker computes with: modes, effective tax, market share. */
  marketSettings: MarketSettings;
}

export interface ProfitsApi {
  market: ProfitsMarket;
  /** Saved settings (`profit_page_settings`); `update` merges and saves. */
  settings: ProfitSettings;
  update: (changes: Partial<ProfitSettings>) => void;
  tab: PageTab;
  setTab: (tab: PageTab) => void;
  fusionsView: FusionsView;
  setFusionsView: (view: FusionsView) => void;
  /** The table shown: the tab, or "chains" for Fusions → Best path. */
  table: TableId;
  /** A table's search / Only profitable / sort (the search is shared by fusions + chains). */
  tabState: (table: TableId) => TabState;
  updateTab: (table: TableId, changes: Partial<TabState>) => void;
  /** A table's sort: the saved one if its column still sorts, else the table's default. */
  sortOf: (table: TableId) => DataSort;
  /** A table's columns in the player's or the default order (`ordered`) and the shown ones (`visible`). */
  columnsOf: (table: TableId) => { ordered: ProfitColumn[]; visible: ProfitColumn[] };
  hiddenOf: (table: TableId) => ReadonlySet<string>;
  setHidden: (table: TableId, hidden: ReadonlySet<string>) => void;
  /** The player's column order (undefined = the default, order.ts). */
  orderOf: (table: TableId) => readonly string[] | undefined;
  setOrder: (table: TableId, order: readonly string[] | undefined) => void;
  /** The open row of the shown table (one at a time). */
  openKey: string | null;
  setOpenKey: (key: string | null) => void;
  /** The order book dialog's shard. */
  bookShardId: string | null;
  openBook: (shardId: string) => void;
  closeBook: () => void;
  /**
   * A shard shown even when the filters would hide it (owner, gate 3): from a link (`?shard=`), "Best path for <Result>"
   * or "Best path now · Show". Null when none.
   */
  focus: { id: string; name: string } | null;
  setFocus: (shardId: string | null) => void;
  /** The phone layout (< 48 rem of content). */
  phone: boolean;
}

export const ProfitsContext = createContext<ProfitsApi | null>(null);

export const useProfits = (): ProfitsApi => {
  const api = useContext(ProfitsContext);
  if (!api) throw new Error("useProfits outside the Profits page");
  return api;
};
