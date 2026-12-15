import type { SortDirection, SortState } from "./types";
import type { TableModel } from "./tableModels";

/* Table helpers without React, so the profit worker can use them too. */

export const PAGE_SIZE = 25;

/** Clicking a column: a new column starts descending; clicking the active column flips the direction. */
export const toggleSort = (current: SortState, column: string): SortState => ({
  column,
  direction: current.column === column && current.direction === "desc" ? "asc" : "desc",
});

/** A tab's saved sort, or its default (descending by `initial`) when none is saved or the saved column can't sort (any more). */
export const effectiveSort = (saved: SortState | undefined, sortable: (columnId: string) => boolean, initial: string): SortState =>
  saved && sortable(saved.column) ? saved : { column: initial, direction: "desc" };

/** Compares names like localeCompare, but set up once instead of on every comparison. */
const nameCollator = new Intl.Collator();

/** Sorts by a sort key. Each row's key is worked out once, not on every comparison. */
export const sortRowsBy = <R>(rows: R[], direction: SortDirection, sortKey: (row: R) => number | string): R[] => {
  const factor = direction === "asc" ? 1 : -1;
  return rows
    .map((row) => ({ row, key: sortKey(row) }))
    .sort((a, b) => (typeof a.key === "string" ? nameCollator.compare(a.key, b.key as string) : a.key - (b.key as number)) * factor)
    .map(({ row }) => row);
};

export interface RowFilters {
  /** Lower-case search text; empty matches everything. */
  query: string;
  /** Lower-case shard names by id. */
  lowerNames: ReadonlyMap<string, string>;
  onlyProfitable: boolean;
  minVolume: number;
  /** Percent; 0 means no limit. */
  maxSpreadPercent: number;
}

/** The rows a tab shows. Filters a tab doesn't have (no profitOf / spreadOf) don't apply to it. */
export const filterRows = <R extends { volume: number }>(
  rows: R[],
  config: Pick<TableModel<R>, "profitOf" | "spreadOf" | "shardIdsOf" | "ignoreMinVolume">,
  filters: RowFilters,
): R[] => {
  const { profitOf, spreadOf, shardIdsOf } = config;
  const { query, lowerNames, onlyProfitable, minVolume, maxSpreadPercent } = filters;
  const maxSpread = spreadOf && maxSpreadPercent > 0 ? maxSpreadPercent / 100 : Infinity;
  const matches = (row: R) => !query || shardIdsOf(row).some((id) => lowerNames.get(id)?.includes(query));
  return rows.filter(
    (row) =>
      (!onlyProfitable || !profitOf || profitOf(row) > 0) &&
      (config.ignoreMinVolume || row.volume >= minVolume) &&
      (!spreadOf || spreadOf(row) <= maxSpread) &&
      matches(row),
  );
};

/** A fill time: "instant", minutes, hours or days; a dash when that side doesn't trade. */
export const formatHours = (hours: number) => {
  if (!Number.isFinite(hours)) return "–";
  if (hours === 0) return "instant";
  const minutes = hours * 60;
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours / 24)}d`;
};

/** Infinity can't be subtracted when sorting, so "never" sorts as the largest number. */
export const sortableHours = (hours: number) => (Number.isFinite(hours) ? hours : Number.MAX_VALUE);
