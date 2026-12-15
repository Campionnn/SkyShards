import type { ReactNode } from "react";

// The kit's data table and phone list (docs/design-system/components.md "DataTable"): DataTable.tsx (+ PagingFooter),
// DataList.tsx, ColumnsMenu.tsx, SortMenu.tsx. Their shared types and React-free rules live here (unit-tested in
// dataTableRules.test.ts); the page owns the data: sorting the rows, the column order, the hidden set, the paging.

export type DataSortDirection = "asc" | "desc";

/** The sorted column and its direction. */
export interface DataSort {
  column: string;
  direction: DataSortDirection;
}

/** One column of a DataTable (and the Columns menu, the sort menu, the phone list's value label). */
export interface DataColumn<R> {
  /** Unique in its table: what the sort, the order and the hidden set store. */
  id: string;
  /** The head's label (shown uppercase); also its name in the Columns and sort menus. */
  label: string;
  /** The column's explanation: an InfoHint ("About <label>") after the label in the head. */
  help?: ReactNode;
  /** Default "right" (numbers, `tabular-nums`); name and text columns pass "left". */
  align?: "left" | "right";
  /** Its head sorts the table (with the table's `onSort`). */
  sortable?: boolean;
  /** Always shown: the Columns menu can't hide it (name columns). Whatever column is first is locked too. */
  locked?: boolean;
  /** A fixed width (CSS: "7.5rem"). Any column with one makes the table `table-fixed`: the columns without one share
   *  what's left, and nothing moves when a cell's content changes (the Shards page). Default: the content decides. */
  width?: string;
  render: (row: R) => ReactNode;
}

/** A column without its cells: what the Columns and sort menus need (any `DataColumn<R>` is one). */
export type DataColumnInfo = Omit<DataColumn<never>, "render">;

/** What one phone list row shows (DataList's `renderRow`). */
export interface DataListRowParts {
  /** The name: keeps its own taps (a ShardLabel button) over the row's toggle. */
  title: ReactNode;
  /** Short facts under the name ("Volume/h 1.2K"); the list wraps them. */
  facts: ReactNode[];
  /** The number at the right: usually the sorted column's value… */
  value: ReactNode;
  /** …and its label under it ("Real profit/h"). */
  valueLabel: ReactNode;
}

/** Rows per page of the paging footer ("Show 25 more"), as today's Profits tables. */
export const DATA_PAGE_SIZE = 25;

/** Pressing a head: a new column starts descending; pressing the sorted column flips it (today's rule). */
export const nextSort = (current: DataSort | undefined, columnId: string): DataSort => ({
  column: columnId,
  direction: current?.column === columnId && current.direction === "desc" ? "asc" : "desc",
});

export const ariaSortOf = (sort: DataSort | undefined, columnId: string): "ascending" | "descending" | undefined =>
  sort?.column === columnId ? (sort.direction === "asc" ? "ascending" : "descending") : undefined;

export const sortArrow = (direction: DataSortDirection) => (direction === "asc" ? "↑" : "↓");

/** The phone sort chip's accessible name: "Sort: Real profit/h, descending". */
export const sortMenuLabel = (label: string, direction: DataSortDirection) => `Sort: ${label}, ${direction === "asc" ? "ascending" : "descending"}`;

/** Whether the Columns menu may hide a column (`index` in the full order): never the locked ones or the first. */
export const isColumnLocked = (column: Pick<DataColumnInfo, "locked">, index: number) => index === 0 || column.locked === true;

/** The columns a table shows: every locked one (and the first) plus those not in `hidden`, in order. */
export const shownColumns = <C extends Pick<DataColumnInfo, "id" | "locked">>(columns: readonly C[], hidden: ReadonlySet<string>): C[] =>
  columns.filter((column, index) => isColumnLocked(column, index) || !hidden.has(column.id));

/** The ids with `from` moved to where `to` is now (before it when moving left, after it when moving right): a head drop. */
export const moveColumnId = (ids: readonly string[], from: string, to: string): string[] => {
  const fromIndex = ids.indexOf(from);
  const toIndex = ids.indexOf(to);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return [...ids];
  const result = [...ids];
  result.splice(fromIndex, 1);
  result.splice(toIndex, 0, from);
  return result;
};

/** The ids with `id` swapped with its neighbour on the `by` side (the Columns menu's ‹ ›); unchanged at an end. */
export const moveColumnBy = (ids: readonly string[], id: string, by: -1 | 1): string[] => {
  const at = ids.indexOf(id);
  const target = ids[at + by];
  return at < 0 || target === undefined ? [...ids] : moveColumnId(ids, id, target);
};

/** The head's roving keys (one Tab stop over its sort buttons and hints): the index `key` moves to, or null. */
export const headKeyIndex = (key: string, at: number, count: number): number | null => {
  if (count <= 0 || at < 0) return null;
  const next = key === "ArrowRight" ? at + 1 : key === "ArrowLeft" ? at - 1 : key === "Home" ? 0 : key === "End" ? count - 1 : null;
  return next === null ? null : Math.max(0, Math.min(next, count - 1));
};

/** Room kept between a focused control and the scroll box's edges (the right one carries the fade). */
export const REVEAL_MARGIN = 16;

/**
 * How far to scroll a box sideways so a focused control is wholly in view, clear of the sticky first column (`sticky` px
 * from the box's left): negative = left, 0 = already in view. Chrome's own focus scrolling leaves a half-visible control.
 */
export const revealDelta = (box: { left: number; right: number }, target: { left: number; right: number }, sticky: number, margin = REVEAL_MARGIN) => {
  const left = box.left + sticky;
  if (target.left < left) return -(left - target.left + margin);
  if (target.right > box.right) return target.right - box.right + margin;
  return 0;
};

/** Widths by column id (px, as measured). */
export type ColumnWidths = Readonly<Record<string, number>>;

/** What the body measured: the head copies it so both halves line up. */
export interface DataTableLayout {
  /** Each visible column's width in the body. */
  widths: ColumnWidths;
  /** The body table's width (≥ the visible width). */
  tableWidth: number;
  /** The body's visible width (an opened row's detail spans it). */
  viewWidth: number;
}

const close = (a: number, b: number) => Math.abs(a - b) < 0.05;

/** Same ids, same widths (measuring the same layout twice must compare equal, or measuring would loop). */
export const sameWidths = (a: ColumnWidths | null, b: ColumnWidths) => {
  if (!a) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => key in a && close(a[key], b[key]));
};

export const sameLayout = (a: DataTableLayout | null, b: DataTableLayout) =>
  !!a && close(a.tableWidth, b.tableWidth) && close(a.viewWidth, b.viewWidth) && sameWidths(a.widths, b.widths);

/** The paging footer's buttons: how many "Show N more" adds (0 = none) and whether "Show less" shows. */
export const pagingActions = (shown: number, total: number, pageSize = DATA_PAGE_SIZE) => ({
  more: Math.max(0, Math.min(pageSize, total - shown)),
  less: shown > pageSize,
});

/** What takes its own press inside a row: a press there doesn't open or close the row. */
export const ROW_INTERACTIVE = "button, a, input, select, textarea, label, summary, [role=button], [role=menuitem], [role=link], [data-row-ignore]";

/** In a table with fixed column `width`s, each column without one keeps at least this much: when the box is narrower than
 *  the fixed columns plus this, the body scrolls sideways instead of squeezing the name column to nothing. */
export const FLEX_COLUMN_MIN = "10rem";

/** The `min-width` of a table with fixed column widths (CSS), or undefined when no column has one. */
export const fixedTableMinWidth = (columns: readonly { width?: string }[]) =>
  columns.some((column) => column.width !== undefined) ? `calc(${columns.map((column) => column.width ?? FLEX_COLUMN_MIN).join(" + ")})` : undefined;

/** Labels up to this many characters never wrap in the head ("Buy at", "Spread %"); longer ones wrap at their spaces. */
export const SHORT_HEAD_LABEL = 10;
