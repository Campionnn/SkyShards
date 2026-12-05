import type { ColumnDef, SortDirection, SortState } from "./types";
import type { TableId } from "./profitSettings";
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

/** Sorts by the given column; rows stay as they are for a column that can't sort. */
export const sortRows = <R>(rows: R[], sort: SortState, columns: ColumnDef<R>[]) => {
  const sortValue = columns.find((column) => column.id === sort.column)?.sortValue;
  return sortValue ? sortRowsBy(rows, sort.direction, sortValue) : rows;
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

/** Key of a column in ProfitSettings.hiddenColumns. */
export const columnKey = (table: TableId, columnId: string) => `${table}:${columnId}`;

/** Columns of one table that are switched on, in their original order. */
export const visibleColumns = <R>(columns: ColumnDef<R>[], table: TableId, hidden: string[]) =>
  columns.filter((column) => column.alwaysVisible || !hidden.includes(columnKey(table, column.id)));

/**
 * A table's columns in the player's order. Saved ids that no longer exist are dropped; columns
 * missing from the saved order (added in a later build) go right after the column they follow
 * by default, or first if they are first by default.
 */
export const orderColumns = <R>(columns: ColumnDef<R>[], order: readonly string[] | undefined): ColumnDef<R>[] => {
  if (!order || order.length === 0) return columns;
  const byId = new Map(columns.map((column) => [column.id, column]));
  const result = order.filter((id, index) => byId.has(id) && order.indexOf(id) === index).map((id) => byId.get(id)!);
  const placed = new Set(result.map((column) => column.id));
  columns.forEach((column, index) => {
    if (placed.has(column.id)) return;
    const previous = index > 0 ? columns[index - 1].id : null;
    const at = previous === null ? 0 : result.findIndex((item) => item.id === previous) + 1;
    result.splice(at, 0, column);
    placed.add(column.id);
  });
  return result;
};

/** The ids in `ids` with `from` moved to where `to` is now (before it when moving left, after it when moving right). */
export const moveColumn = (ids: readonly string[], from: string, to: string): string[] => {
  const fromIndex = ids.indexOf(from);
  const toIndex = ids.indexOf(to);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return [...ids];
  const result = [...ids];
  result.splice(fromIndex, 1);
  result.splice(toIndex, 0, from);
  return result;
};
