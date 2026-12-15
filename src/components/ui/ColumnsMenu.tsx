import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Columns3 } from "lucide-react";
import { LinkButton } from "./Card";
import { cn } from "./cn";
import { isColumnLocked, shownColumns, type DataColumnInfo } from "./dataTableRules";
import { Checkbox, IconButton, KitButton } from "./kit";
import { Popover } from "./Popover";

// A table's Columns menu (docs/design-system/components.md "ColumnsMenu"; the approved Profits mockup): the "Columns"
// button (+ "13 of 14" while some are hidden) opening a Popover with a checkbox per column (locked columns and the first
// always on), Move left / Move right per column, "Show all columns" and "Reset order". Escape / an outside press close it
// and focus returns to the button. Buttons with nothing to do are aria-disabled (not disabled), so a press never drops the
// keyboard focus; after a move the focus stays on the moved column's arrow.

export interface ColumnsMenuProps {
  /** The table's name ("Fusions · Best path"): the popover's heading. */
  title: string;
  /** Every column in the player's order, hidden ones too. */
  columns: readonly DataColumnInfo[];
  hidden: ReadonlySet<string>;
  onHiddenChange: (hidden: ReadonlySet<string>) => void;
  /** Swap a column with its neighbour (‹ = -1, › = 1): `moveColumnBy`. */
  onMove: (columnId: string, by: -1 | 1) => void;
  /** "Show all columns". */
  onShowAll: () => void;
  /** "Reset order": back to the default order. */
  onReset: () => void;
  /** The player has an order of their own ("Reset order" does something). */
  customOrder: boolean;
  /** Open state (controlled, e.g. from the URL). Omitted: the menu keeps it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

const OFF = "aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent";

export const ColumnsMenu = ({
  title,
  columns,
  hidden,
  onHiddenChange,
  onMove,
  onShowAll,
  onReset,
  customOrder,
  open: openProp,
  onOpenChange,
  className,
}: ColumnsMenuProps) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOwnOpen(next);
    onOpenChange?.(next);
  };
  const list = useRef<HTMLUListElement>(null);
  /** The move button to keep focused after its column moved (React may re-insert the row, which drops focus). */
  const refocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    list.current?.querySelector<HTMLButtonElement>(`[data-move="${CSS.escape(refocus.current)}"]`)?.focus();
    refocus.current = null;
  });

  const shownCount = shownColumns(columns, hidden).length;
  const anyHidden = shownCount < columns.length;
  const firstFree = columns.findIndex((column, index) => !isColumnLocked(column, index));
  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onHiddenChange(next);
  };
  const move = (id: string, by: -1 | 1) => {
    refocus.current = `${id}:${by}`;
    onMove(id, by);
  };

  return (
    <>
      <KitButton ref={setAnchor} variant="ghost" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} className={className}>
        <Columns3 aria-hidden />
        Columns
        {anyHidden && (
          <span className="text-fg-meta tabular-nums">
            {shownCount} of {columns.length}
          </span>
        )}
      </KitButton>
      {/* A column: when the window is short (the popover gets a max height), the list scrolls and the footer stays. */}
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label={`Columns: ${title}`} width={288} align="end" className="flex flex-col">
        <div className="flex min-h-0 flex-1 flex-col p-1">
          <div className="shrink-0 px-1.5 pt-0.5 text-body font-semibold text-fg">{title}</div>
          <p className="shrink-0 px-1.5 pt-0.5 pb-1.5 text-meta text-fg-meta">Tick to show, use the arrows (or drag a column header) to change the order.</p>
          <ul ref={list} className="scrollbar-dark min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {columns.map((column, index) => {
              const locked = isColumnLocked(column, index);
              const first = index === 0;
              const last = index === columns.length - 1;
              return (
                <li key={column.id} className="flex items-center gap-0.5 rounded-inner pr-0.5 hover:bg-surface-hover/50">
                  <label className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 px-1.5 text-body text-fg-body has-disabled:cursor-default pointer-coarse:h-11">
                    <Checkbox
                      checked={locked || !hidden.has(column.id)}
                      disabled={locked}
                      onChange={() => toggle(column.id)}
                      // The first focus: the first checkbox that can change (not a locked name or its aria-disabled arrow).
                      data-autofocus={index === firstFree || undefined}
                    />
                    <span className="truncate">{column.label}</span>
                  </label>
                  <IconButton
                    aria-label={`Move ${column.label} left`}
                    aria-disabled={first || undefined}
                    data-move={`${column.id}:-1`}
                    onClick={() => !first && move(column.id, -1)}
                    className={cn("size-6", OFF)}
                  >
                    <ChevronLeft />
                  </IconButton>
                  <IconButton
                    aria-label={`Move ${column.label} right`}
                    aria-disabled={last || undefined}
                    data-move={`${column.id}:1`}
                    onClick={() => !last && move(column.id, 1)}
                    className={cn("size-6", OFF)}
                  >
                    <ChevronRight />
                  </IconButton>
                </li>
              );
            })}
          </ul>
          <div className="mt-1 flex shrink-0 items-center gap-4 border-t border-line px-1.5 pt-2 pb-1">
            <LinkButton aria-disabled={!anyHidden || undefined} onClick={() => anyHidden && onShowAll()} className={OFF}>
              Show all columns
            </LinkButton>
            <LinkButton aria-disabled={!customOrder || undefined} onClick={() => customOrder && onReset()} className={OFF}>
              Reset order
            </LinkButton>
          </div>
        </div>
      </Popover>
    </>
  );
};
