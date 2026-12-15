import { useMemo } from "react";
import type { TableView } from "../../../components/profit/tableView";
import { usePaging } from "../../../components/profit/usePaging";
import type { DataSort } from "../../../components/ui/dataTableRules";
import type { ChainRow, FusionRow } from "../../../services";
import type { AnyRow, ProfitsApi } from "../context";
import { HEADLINE } from "../order";
import { FUSION_PROFIT_SORT, PATH_SORT } from "./text";
import { useViewQuery, useWorkerView } from "./useWorkerView";

// The rows the shell shows, from the profit worker, each on its own channel: the table's page (its own sort, 25 rows +
// 25 per "Show 25 more", back to 25 on any change of the search, filters or sort), the headline's 1 row (the table's
// headline column, whatever the table is sorted by), and on Fusions → One fusion the best paths and the best fusion by
// Profit/h for the "Best path now" line (like with like: both at the best Bazaar price).
//
// A focused shard (a link's `?shard=`, "Best path for <Result>") is asked with its name as the search and without Only
// profitable, Max spread and Min. volume, so the row the player asked for is there even when those filters would hide it
// (owner, gate 3).

/** Paths the "Best path now" line looks through for one with more than one step. */
const PATH_ROWS = 10;

export interface ProfitsViews {
  /** The search the table is asked with (the focused shard's name while focused). */
  query: string;
  /** The table's saved Only profitable (what its chip shows). */
  onlyProfitable: boolean;
  sort: DataSort;
  /** Focused or linked: the table ignores Only profitable, Max spread and Min. volume. */
  relaxed: boolean;
  /** What the table is asked with (relaxed: the search only). */
  asked: { onlyProfitable: boolean; maxSpreadPercent: number; minVolume: number };
  /** The table's page (null until the first answer for this table). */
  table: TableView<AnyRow> | null;
  /** The first row by the table's headline column under the same filters. */
  best: AnyRow | null;
  /** Fusions → One fusion: the best path with more than one step, when its Profit/h beats the best fusion's Profit/h. */
  bestPath: ChainRow | null;
  paging: { shown: number; total: number; onMore: () => void; onLess: () => void };
}

type ViewsInput = Pick<ProfitsApi, "market" | "settings" | "table" | "tabState" | "sortOf" | "focus">;

export const useProfitsViews = ({ market, settings, table, tabState, sortOf, focus }: ViewsInput): ProfitsViews => {
  const { loaded, marketSettings } = market;
  const own = tabState(table);
  const relaxed = focus !== null;
  const query = focus ? focus.name : (own.query ?? "");
  const savedOnlyProfitable = own.onlyProfitable ?? true;
  const onlyProfitable = relaxed ? false : savedOnlyProfitable;
  const minVolume = relaxed ? 0 : settings.minVolume;
  const maxSpreadPercent = relaxed ? 0 : settings.maxSpreadPercent;
  const saved = sortOf(table);
  const sort = useMemo<DataSort>(() => ({ column: saved.column, direction: saved.direction }), [saved.column, saved.direction]);

  const { limit, showMore, showLess } = usePaging(
    `${table}|${query.trim().toLowerCase()}|${onlyProfitable}|${minVolume}|${maxSpreadPercent}|${sort.column}|${sort.direction}`,
  );

  const filters = { settings: marketSettings, query, onlyProfitable, minVolume, maxSpreadPercent };
  const tableQuery = useViewQuery({ tab: table, ...filters, sort, limit });
  // Inventory's headline is its worth sentence (from the table's totals): no extra view.
  const headQuery = useViewQuery(table === "inventory" ? null : { tab: table, ...filters, sort: { column: HEADLINE[table], direction: "desc" }, limit: 1 });
  const fusions = table === "fusions";
  const pathsOnlyProfitable = relaxed ? false : (tabState("chains").onlyProfitable ?? true);
  const pathsQuery = useViewQuery(fusions ? { tab: "chains", ...filters, onlyProfitable: pathsOnlyProfitable, sort: PATH_SORT, limit: PATH_ROWS } : null);
  const topFusionQuery = useViewQuery(fusions ? { tab: "fusions", ...filters, sort: FUSION_PROFIT_SORT, limit: 1 } : null);

  const view = useWorkerView<AnyRow>(loaded, tableQuery, "table");
  const head = useWorkerView<AnyRow>(loaded, headQuery, "headline");
  const paths = useWorkerView<ChainRow>(loaded, pathsQuery, "bestPath");
  const topFusion = useWorkerView<FusionRow>(loaded, topFusionQuery, "bestPathFusion");

  const best = table === "inventory" ? null : (head?.rows[0] ?? null);
  const path = fusions ? (paths?.rows.find((row) => row.depth > 1) ?? null) : null;
  const top = topFusion?.rows[0] ?? null;
  const bestPath = path && topFusion && path.profitPerHour > Math.max(0, top?.profitPerHour ?? 0) ? path : null;

  return {
    query,
    onlyProfitable: savedOnlyProfitable,
    sort,
    relaxed,
    asked: { onlyProfitable, maxSpreadPercent, minVolume },
    table: view,
    best,
    bestPath,
    paging: { shown: view?.rows.length ?? 0, total: view?.shown ?? 0, onMore: showMore, onLess: showLess },
  };
};
