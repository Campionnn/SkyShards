import { Fragment, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./cn";
import type { DataListRowParts } from "./dataTableRules";

// The kit's phone list (docs/design-system/components.md "DataList"; the approved Profits mockup's phone rows): a table's
// rows on a phone (< 48 rem) as list rows — rank, the name (its own button keeps its taps), facts, the number the list is
// sorted by with its label at the right. A tap anywhere else on the row (≥ 56 px) opens it in place, the detail stacked
// under it; one open row; Escape closes it (also after a tap in the detail: it takes focus). Pair it with a SortMenu (the
// sort chip) and a PagingFooter (`footer`). S6 (the Shards page): `groupHead` (a plain head item before a row that starts a
// group), `rowLabel` (the toggle's name: "Show details: Grove"), `onRowContextMenu` (long press / right-click / Shift+F10).

export interface DataListProps<R> {
  rows: readonly R[];
  rowKey: (row: R) => string;
  /** The list's accessible name ("Farming"). */
  label: string;
  /** 1-based rank of the first row: shows rank numbers (a ranked list). Omitted: no ranks. */
  rank?: number;
  /** What a row shows: the name, its facts, the number at the right and its label. */
  renderRow: (row: R) => DataListRowParts;
  /** The open row (controlled; one at a time). Omitted: the list keeps it itself. */
  openKey?: string | null;
  onOpenChange?: (key: string | null) => void;
  /** An opened row's detail, under it. Without it rows don't open. */
  renderDetail?: (row: R) => ReactNode;
  /** A row to point at (a linked shard): the select tint and a bar on its left edge. */
  highlightKey?: string | null;
  /** Shown when there are no rows. */
  emptyText?: ReactNode;
  /** Under the rows (a PagingFooter with `size="touch"`); not shown while there are no rows. */
  footer?: ReactNode;
  /** A group head before this row (it starts a group: "Common · 56"), or null. */
  groupHead?: (row: R, index: number) => ReactNode | null;
  /** The row's name for its toggle: "Show details: Grove" / "Hide details: Grove". Default "Show details". */
  rowLabel?: (row: R) => string;
  /** A long press, right-click or Shift+F10 on the row but its fields (they keep the browser's copy / paste menu) and
   *  controls that handle it first (`preventDefault`): the row's object menu. */
  onRowContextMenu?: (row: R, event: MouseEvent<HTMLElement>) => void;
  className?: string;
}

/** A ranked list of table rows for phones; see the header comment. */
export function DataList<R>({
  rows,
  rowKey,
  label,
  rank,
  renderRow,
  openKey: openKeyProp,
  onOpenChange,
  renderDetail,
  highlightKey = null,
  emptyText = "Nothing to show.",
  footer,
  groupHead,
  rowLabel,
  onRowContextMenu,
  className,
}: DataListProps<R>) {
  const [ownOpenKey, setOwnOpenKey] = useState<string | null>(null);
  const openKey = openKeyProp === undefined ? ownOpenKey : openKeyProp;
  const opens = renderDetail !== undefined;
  const toggle = (key: string) => {
    const next = openKey === key ? null : key;
    if (openKeyProp === undefined) setOwnOpenKey(next);
    onOpenChange?.(next);
  };
  const closeOnEscape = (key: string) => (event: KeyboardEvent<HTMLLIElement>) => {
    // Not from a portal (a peek or popover opened from the row closes on its own Escape).
    if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    toggle(key);
    event.currentTarget.querySelector<HTMLButtonElement>("button[data-row-toggle]")?.focus({ preventScroll: true });
  };

  if (rows.length === 0) return <div className={cn("border-t border-line px-2 py-8 text-center text-body text-fg-muted", className)}>{emptyText}</div>;
  const ranked = rank !== undefined;
  return (
    <div data-data-list className={cn("min-w-0", className)}>
      <ul aria-label={label}>
        {rows.map((row, index) => {
          const key = rowKey(row);
          const open = opens && openKey === key;
          const highlighted = highlightKey === key;
          const parts = renderRow(row);
          const head = groupHead?.(row, index) ?? null;
          return (
            <Fragment key={key}>
              {head !== null && (
                <li data-group-head className="border-t border-line px-2 pt-3 pb-1">
                  {head}
                </li>
              )}
              <li
                data-row-key={key}
                onKeyDown={open ? closeOnEscape(key) : undefined}
                onContextMenu={
                  onRowContextMenu
                    ? (event) => {
                        // A field keeps the browser's own menu (copy / paste); a name opens its own (handled first).
                        if (event.defaultPrevented || (event.target as Element).closest("input, textarea")) return;
                        onRowContextMenu(row, event);
                      }
                    : undefined
                }
                className={cn("border-t border-line", open && "bg-surface-panel")}
              >
                <div className="relative">
                  {/* The whole row opens it; the name sits above this button and keeps its own taps. */}
                  {opens && (
                    <button
                      type="button"
                      data-row-toggle={key}
                      aria-expanded={open}
                      onClick={() => toggle(key)}
                      className={cn(
                        "focus-ring-inset absolute inset-0 cursor-pointer transition-colors duration-(--duration-hover)",
                        open ? "bg-surface-hover/40" : highlighted ? "bg-select/5 active:bg-surface-hover/50" : "active:bg-surface-hover/50",
                      )}
                    >
                      <span className="sr-only">
                        {open ? "Hide details" : "Show details"}
                        {rowLabel ? `: ${rowLabel(row)}` : ""}
                      </span>
                    </button>
                  )}
                  {!opens && highlighted && <span aria-hidden className="pointer-events-none absolute inset-0 bg-select/5" />}
                  {highlighted && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-select" />}
                  <div
                    className={cn(
                      "pointer-events-none relative grid min-h-14 items-center gap-x-2 py-1.5 pr-1",
                      ranked
                        ? opens
                          ? "grid-cols-[1.5rem_minmax(0,1fr)_auto_1rem]"
                          : "grid-cols-[1.5rem_minmax(0,1fr)_auto]"
                        : opens
                          ? "grid-cols-[minmax(0,1fr)_auto_1rem] pl-2"
                          : "grid-cols-[minmax(0,1fr)_auto] pl-2",
                    )}
                  >
                    {ranked && <span className="self-start pt-0.5 text-right text-secondary text-fg-meta tabular-nums">{rank + index}</span>}
                    <div className="min-w-0">
                      <div className="pointer-events-auto inline-flex max-w-full min-w-0">{parts.title}</div>
                      {parts.facts.length > 0 && (
                        <div className="mt-0.5 flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-secondary tabular-nums">
                          {parts.facts.map((fact, at) => (
                            <Fragment key={at}>{fact}</Fragment>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-body whitespace-nowrap">{parts.value}</div>
                      <div className="text-meta whitespace-nowrap text-fg-meta">{parts.valueLabel}</div>
                    </div>
                    {opens && (
                      <ChevronDown
                        aria-hidden
                        className={cn("size-4 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy", open && "rotate-180")}
                      />
                    )}
                  </div>
                </div>
                {/* A tap in the detail focuses it (tabIndex -1, never a Tab stop), so Escape closes the row then too. */}
                {open && renderDetail && (
                  <div tabIndex={-1} className="px-1 pt-1 pb-4 outline-none">
                    {renderDetail(row)}
                  </div>
                )}
              </li>
            </Fragment>
          );
        })}
      </ul>
      {footer}
    </div>
  );
}
