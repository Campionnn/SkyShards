import type { ReactNode } from "react";
import { cn } from "./cn";
import { pagingActions, type DataColumn, type DataSort } from "./dataTableRules";
import { KitButton } from "./kit";

// The kit's data table (docs/design-system/components.md "DataTable"; promoted from the approved Profits mockup,
// research/profits-revamp/mockup/table/NOTES.md). STEP 1 skeleton: the API is final, the measured behaviour (head as its
// own sticky layer synced sideways with the body, sticky first column, roving head, drag reorder, rows that open in place)
// lands in step 2.

export interface DataTableProps<R> {
  /** The columns shown, in order (the page drops hidden ones: `shownColumns`). The first one sticks on the left. */
  columns: readonly DataColumn<R>[];
  /** The rows shown, sorted and paged by the page. */
  rows: readonly R[];
  rowKey: (row: R) => string;
  /** The table's accessible name ("Farming", "Fusions · Best path"). */
  label: string;
  sort?: DataSort;
  /** A sortable head pressed: the page sorts (`nextSort`). Without it no head sorts. */
  onSort?: (columnId: string) => void;
  /** A head dropped on another: move `fromId` to where `toId` is (`moveColumnId`). Without it heads don't drag. */
  onMoveColumn?: (fromId: string, toId: string) => void;
  /** The open row (controlled; one at a time). Omitted: the table keeps it itself. */
  openKey?: string | null;
  onOpenChange?: (key: string | null) => void;
  /** An opened row's detail (spans the visible width). Without it rows don't open. */
  renderDetail?: (row: R) => ReactNode;
  /** A row to point at (a linked shard): the select tint and a bar on its left edge. */
  highlightKey?: string | null;
  /** CSS value for the head's sticky top, under the page's own sticky bars ("var(--prf-sticky-h)"). Default 0px. */
  stickyTop?: string;
  /** Shown under the head when there are no rows. */
  emptyText?: ReactNode;
  /** Under the rows (a PagingFooter); not shown while there are no rows. */
  footer?: ReactNode;
  className?: string;
}

/**
 * A wide, sortable table: head + body in one wrapper. The head sticks at `stickyTop` (its own layer, synced sideways with
 * the body); the body scrolls sideways in its own box (the page is the only vertical scroller); the first column sticks.
 * Columns, rows, sort, order and the open row belong to the page.
 */
export function DataTable<R>({ columns, rows, rowKey, label, emptyText = "Nothing to show.", footer, className }: DataTableProps<R>) {
  return (
    <div data-data-table className={cn("min-w-0", className)}>
      <div className="overflow-x-auto">
        <table aria-label={label} className="w-full border-separate border-spacing-0 text-body">
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className={cn(
                    "border-b border-line px-2 py-1 align-bottom text-label font-normal text-fg-meta uppercase",
                    (column.align ?? "right") === "right" ? "text-right" : "text-left",
                  )}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td
                    key={column.id}
                    className={cn(
                      "border-t border-line px-2 py-1 whitespace-nowrap tabular-nums",
                      (column.align ?? "right") === "right" ? "text-right" : "text-left",
                    )}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? <div className="border-t border-line px-2 py-8 text-center text-body text-fg-muted">{emptyText}</div> : footer}
    </div>
  );
}

export interface PagingFooterProps {
  /** Rows shown now. */
  shown: number;
  /** Rows there are. */
  total: number;
  onMore: () => void;
  onLess: () => void;
  /** Rows added by "Show N more" (and kept by "Show less"). Default 25. */
  pageSize?: number;
  /** "touch": 44 px buttons (the phone list). Default "sm". */
  size?: "sm" | "touch";
  className?: string;
}

/** The paging line under a table or list, today's texts: "Showing N of M" · "Show less" · "Show N more". Fixed height, so
 *  the page doesn't jump when a button comes or goes. */
export const PagingFooter = ({ shown, total, onMore, onLess, pageSize, size = "sm", className }: PagingFooterProps) => {
  const { more, less } = pagingActions(shown, total, pageSize);
  return (
    <div
      className={cn(
        "flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line py-1.5 text-secondary text-fg-muted tabular-nums",
        className,
      )}
    >
      <span>
        Showing {shown} of {total}
      </span>
      <span className="flex items-center gap-2">
        {less && (
          <KitButton variant="ghost" size={size} onClick={onLess}>
            Show less
          </KitButton>
        )}
        {more > 0 && (
          <KitButton variant="neutral" size={size} onClick={onMore}>
            Show {more} more
          </KitButton>
        )}
      </span>
    </div>
  );
};
