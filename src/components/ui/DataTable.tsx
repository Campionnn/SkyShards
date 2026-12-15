import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ChevronDown, ChevronRight, ChevronUp, GripVertical } from "lucide-react";
import { cn } from "./cn";
import {
  ariaSortOf,
  fixedTableMinWidth,
  headKeyIndex,
  pagingActions,
  ROW_INTERACTIVE,
  SHORT_HEAD_LABEL,
  type DataColumn,
  type DataSort,
} from "./dataTableRules";
import { revealFocused, useDataTableSync, type DataTableSync } from "./dataTableSync";
import { InfoHint } from "./InfoHint";
import { KitButton } from "./kit";
import { rovingStop } from "./rovingFocus";

// The kit's data table (docs/design-system/components.md "DataTable"; promoted from the approved Profits mockup,
// research/profits-revamp/mockup/table/NOTES.md). Head + body in one wrapper:
// - The head is its own sticky layer (`stickyTop`, under the page's sticky bars), opaque, synced sideways with the body
//   (dataTableSync.ts: the body lays the columns out, the head copies the measured widths: 0 px apart at every width, with
//   hidden / moved columns and whatever the rows hold). A sideways wheel or swipe over the head scrolls the body.
// - One vertical scroll, the page's: the body box only scrolls sideways. Its first column sticks, opaque; a fade at the
//   right edge says more columns follow; a focused control off to the side scrolls into view, clear of the sticky column.
// - The head is ONE Tab stop (roving: ← / → / Home / End over the sort buttons and the column hints; Enter / Space sort or
//   open the hint). Sorted = `text-fg` + a `select` chevron + `aria-sort`. Drag a head onto another to move it there.
// - With `renderDetail`, a row opens in place (one at a time): its chevron (the keyboard and screen-reader control) or a
//   press anywhere on the row except its own controls; the detail spans the visible width; Escape closes it (also after a
//   press: the press moves focus to the row's chevron, a press in the detail to the detail).
// - S6 (the Shards page): column `width` (any one makes the table `table-fixed`), `groupHead` (a plain group head row before
//   a row that starts a group, `th scope="rowgroup"`, in the same table so the columns line up across groups), `rowLabel`
//   (the chevron's name: "Show details: Grove"), `onRowContextMenu` (right-click / Shift+F10 / the Menu key on the row).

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
  /** A group head before this row (it starts a group: "Common · 56"), or null. A plain row spanning the visible width. */
  groupHead?: (row: R, index: number) => ReactNode | null;
  /** The row's name for its chevron: "Show details: Grove" / "Hide details: Grove". Default "Show details". */
  rowLabel?: (row: R) => string;
  /** Right-click, Shift+F10 or the Menu key anywhere on the row but its fields (they keep the browser's copy / paste menu)
   *  and controls that handle it first (`preventDefault`): the row's object menu. */
  onRowContextMenu?: (row: R, event: MouseEvent<HTMLElement>) => void;
  className?: string;
}

/** More columns follow to the right: a fade over the right edge, shown by `data-more` on the scroller before it. */
const FADE = "pointer-events-none absolute inset-y-0 right-0 w-10 opacity-0 transition-opacity duration-(--duration-hover)";
// design-guard-ignore: the scroll-edge fade says more columns follow (patterns.md wide tables), an affordance, not decoration
const FADE_FILL = "bg-linear-to-l from-surface-page to-transparent";

/** A row's tint, per state. The sticky first cell is opaque, so it gets the tint as a layer under its content. */
const TINT = {
  open: "bg-surface-hover/40",
  highlight: "bg-select/5",
  none: "",
} as const;

/**
 * A wide, sortable table: head + body in one wrapper; see the header comment. Columns, rows, sort, order, paging and the
 * open row belong to the page (`nextSort`, `moveColumnId`, `shownColumns` in dataTableRules.ts).
 */
export function DataTable<R>({
  columns,
  rows,
  rowKey,
  label,
  sort,
  onSort,
  onMoveColumn,
  openKey: openKeyProp,
  onOpenChange,
  renderDetail,
  highlightKey = null,
  stickyTop,
  emptyText = "Nothing to show.",
  footer,
  groupHead,
  rowLabel,
  onRowContextMenu,
  className,
}: DataTableProps<R>) {
  const sync = useDataTableSync();
  const [ownOpenKey, setOwnOpenKey] = useState<string | null>(null);
  const openKey = renderDetail ? (openKeyProp === undefined ? ownOpenKey : openKeyProp) : null;
  const toggle = (key: string) => {
    const next = openKey === key ? null : key;
    if (openKeyProp === undefined) setOwnOpenKey(next);
    onOpenChange?.(next);
  };
  return (
    <div data-data-table className={cn("min-w-0", className)}>
      <DataTableHead
        label={label}
        columns={columns}
        sort={sort}
        onSort={onSort}
        onMoveColumn={onMoveColumn}
        expandable={renderDetail !== undefined}
        stickyTop={stickyTop}
        sync={sync}
      />
      <DataTableBody
        label={label}
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        sort={sort}
        openKey={openKey}
        onToggle={toggle}
        renderDetail={renderDetail}
        highlightKey={highlightKey}
        groupHead={groupHead}
        rowLabel={rowLabel}
        onRowContextMenu={onRowContextMenu}
        sync={sync}
      />
      {rows.length === 0 ? <div className="border-t border-line px-2 py-8 text-center text-body text-fg-muted">{emptyText}</div> : footer}
    </div>
  );
}

// ─── The head ───

interface HeadProps<R> {
  label: string;
  columns: readonly DataColumn<R>[];
  sort: DataSort | undefined;
  onSort: ((columnId: string) => void) | undefined;
  onMoveColumn: ((fromId: string, toId: string) => void) | undefined;
  /** Rows open: the first column leaves room for their chevron. */
  expandable: boolean;
  stickyTop: string | undefined;
  sync: DataTableSync;
}

function DataTableHead<R>({ label, columns, sort, onSort, onMoveColumn, expandable, stickyTop, sync }: HeadProps<R>) {
  const { head, layout, setHeadMins, syncFrom, body } = sync;
  const row = useRef<HTMLTableRowElement>(null);

  // One Tab stop over the sort buttons and the hints, in visual order: the last focused keeps tabIndex 0 (the first while
  // none was), the rest -1.
  const items = columns.flatMap((column) => [...(column.sortable && onSort ? [`${column.id}:sort`] : []), ...(column.help ? [`${column.id}:hint`] : [])]);
  const [active, setActive] = useState<string | null>(null);
  const stop = rovingStop(items, active);
  const elements = useRef(new Map<string, HTMLElement>());
  const refs = useRef(new Map<string, (node: HTMLElement | null) => void>());
  const refFor = (id: string) => {
    let ref = refs.current.get(id);
    if (!ref) {
      ref = (node) => {
        if (node) elements.current.set(id, node);
        else elements.current.delete(id);
      };
      refs.current.set(id, ref);
    }
    return ref;
  };
  const itemOf = (node: EventTarget) => {
    for (const [id, element] of elements.current) if (element === node) return id;
    return null;
  };

  // The narrowest each column may be: its label's longest word + hint + chevron (an invisible min-content copy), plus the
  // cell's padding. The body keeps every column at least this wide, so a label wraps but is never cut.
  useLayoutEffect(() => {
    const cells = row.current?.querySelectorAll<HTMLElement>("th[data-col]") ?? [];
    const mins: Record<string, number> = {};
    for (const cell of cells) {
      const content = cell.querySelector<HTMLElement>("[data-head-min]");
      if (!content) continue;
      const style = getComputedStyle(cell);
      mins[cell.dataset.col!] = Math.ceil(content.getBoundingClientRect().width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight));
    }
    setHeadMins(mins);
  });

  // Once the head has taken the body's new widths, line its sideways position up again: the body syncs while it measures,
  // when the head may still have the old (narrower) table and can't scroll that far yet (verifier P2: the head trailed the
  // body until the next scroll event after the rows changed width).
  useLayoutEffect(() => {
    if (layout) syncFrom("body");
  }, [layout, syncFrom]);

  // A sideways wheel / trackpad swipe over the head scrolls the body (the head has no scrollbar); vertical wheels keep
  // scrolling the page.
  useEffect(() => {
    const node = head.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      const scroller = body.current;
      if (!scroller) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientWidth : 1;
      const dx = event.deltaX !== 0 ? event.deltaX : event.shiftKey ? event.deltaY : 0;
      if (dx === 0 || (Math.abs(dx) < Math.abs(event.deltaY) && !event.shiftKey)) return;
      event.preventDefault();
      scroller.scrollLeft += dx * unit;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [head, body]);

  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const id = itemOf(event.target);
    if (id === null) return;
    const next = headKeyIndex(event.key, items.indexOf(id), items.length);
    if (next === null) return;
    event.preventDefault();
    elements.current.get(items[next])?.focus();
  };
  const firstWidth = layout?.widths[columns[0]?.id] ?? 0;
  const onFocus = (event: FocusEvent<HTMLTableRowElement>) => {
    const id = itemOf(event.target);
    if (id === null) return;
    if (id !== active) setActive(id);
    revealFocused(head.current, event.target, firstWidth);
  };

  // Drag a head onto another (mouse; the keyboard path is the Columns menu). The dragged column also in a ref: a dragover
  // can arrive before the dragstart's render.
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const dragging = useRef<string | null>(null);
  const dragIndex = dragId ? columns.findIndex((column) => column.id === dragId) : -1;
  const endDrag = () => {
    dragging.current = null;
    setDragId(null);
    setOverId(null);
  };
  const dragProps = (id: string) =>
    onMoveColumn
      ? {
          draggable: true,
          title: "Drag to move this column.",
          onDragStart: (event: DragEvent) => {
            dragging.current = id;
            setDragId(id);
            event.dataTransfer.effectAllowed = "move";
            // Firefox only starts a drag when some data is set.
            event.dataTransfer.setData("text/plain", id);
          },
          onDragOver: (event: DragEvent) => {
            if (!dragging.current) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (overId !== id) setOverId(id);
          },
          onDrop: (event: DragEvent) => {
            event.preventDefault();
            const from = dragging.current;
            if (from && from !== id) onMoveColumn(from, id);
            endDrag();
          },
          onDragEnd: endDrag,
        }
      : {};

  const fixed = layout !== null && columns.every((column) => layout.widths[column.id] !== undefined);

  return (
    <div data-table-head className="sticky z-(--z-bar) bg-surface-page" style={{ top: stickyTop ?? "0px" }}>
      <div
        ref={head}
        onScroll={() => syncFrom("head")}
        // Focus moving to a head cell behind the sticky first column scrolls it clear of that column.
        style={{ scrollPaddingLeft: fixed ? firstWidth : undefined }}
        className="peer/head group/scroll scrollbar-none overflow-hidden"
      >
        <table
          aria-label={label}
          className={cn("border-separate border-spacing-0", fixed ? "table-fixed" : "w-full")}
          style={{ width: fixed ? layout.tableWidth : undefined }}
        >
          {fixed && (
            <colgroup>
              {columns.map((column) => (
                <col key={column.id} style={{ width: layout.widths[column.id] }} />
              ))}
            </colgroup>
          )}
          <thead>
            <tr ref={row} onKeyDown={onKeyDown} onFocus={onFocus}>
              {columns.map((column, index) => {
                const first = index === 0;
                const right = (column.align ?? "right") === "right";
                const sorted = sort?.column === column.id;
                const Chevron = sorted && sort.direction === "asc" ? ChevronUp : ChevronDown;
                const target = overId === column.id && dragId !== null && dragId !== column.id;
                // A long label may wrap at its spaces ("REAL / PROFIT/H") when its column is narrower than it; short ones
                // ("Buy at", "Spread %") never wrap: one word per line reads badly.
                const short = column.label.length <= SHORT_HEAD_LABEL;
                const sortId = `${column.id}:sort`;
                const hintId = `${column.id}:hint`;
                const labelPart =
                  column.sortable && onSort ? (
                    <button
                      ref={refFor(sortId)}
                      type="button"
                      tabIndex={stop === sortId ? 0 : -1}
                      onClick={() => onSort(column.id)}
                      className={cn(
                        "hit-area focus-ring inline-flex min-h-6 cursor-pointer items-end gap-0.5 rounded-inner py-0.5 text-label uppercase transition-colors duration-(--duration-hover)",
                        right ? "text-right" : "text-left",
                        sorted ? "text-fg" : "text-fg-meta hover:text-fg-body",
                      )}
                    >
                      <span className={cn(short && "whitespace-nowrap")}>{column.label}</span>
                      {sorted && <Chevron aria-hidden className="mb-px size-3 shrink-0 text-select" />}
                    </button>
                  ) : (
                    <span
                      className={cn(
                        "inline-flex min-h-6 items-end py-0.5 text-label text-fg-meta uppercase",
                        right ? "text-right" : "text-left",
                        short && "whitespace-nowrap",
                      )}
                    >
                      {column.label}
                    </span>
                  );
                return (
                  <th
                    key={column.id}
                    data-col={column.id}
                    scope="col"
                    aria-sort={ariaSortOf(sort, column.id)}
                    data-no-reveal={first || undefined}
                    {...dragProps(column.id)}
                    className={cn(
                      "group/th h-8 border-b border-line px-2 py-1 align-bottom font-normal",
                      onMoveColumn && "cursor-grab active:cursor-grabbing",
                      right ? "text-right" : "text-left",
                      first
                        ? cn(
                            "sticky left-0 z-(--z-sticky) border-r border-r-transparent bg-surface-page group-data-[scrolled=true]/scroll:border-r-line",
                            expandable && "pl-8",
                          )
                        : "relative",
                      dragId === column.id && "opacity-40",
                    )}
                  >
                    {/* Where a dragged column lands: a 2 px select line on that side. */}
                    {target && (
                      <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 w-0.5 bg-select", index > dragIndex ? "right-0" : "left-0")} />
                    )}
                    {onMoveColumn && (
                      <GripVertical
                        aria-hidden
                        className={cn(
                          "pointer-events-none absolute top-1/2 size-3 -translate-y-1/2 text-fg-meta opacity-0 transition-opacity duration-(--duration-hover) group-hover/th:opacity-100",
                          first && expandable ? "left-3" : "left-0.5",
                        )}
                      />
                    )}
                    {/* The column's minimum: an invisible min-content copy of its label, chevron and hint. */}
                    <span
                      aria-hidden
                      data-head-min
                      className="pointer-events-none invisible absolute top-0 left-0 inline-flex w-min items-end gap-1 text-label uppercase"
                    >
                      <span className="inline-flex items-end gap-0.5">
                        <span className={cn(short && "whitespace-nowrap")}>{column.label}</span>
                        {sorted && <span className="size-3 shrink-0" />}
                      </span>
                      {column.help && <span className="size-3.5 shrink-0" />}
                    </span>
                    {/* The hint after the label in every column: a wrapped label's lines then hug it. */}
                    <span data-head-content className="inline-flex max-w-full items-end gap-1 align-bottom">
                      {labelPart}
                      {column.help && (
                        <InfoHint ref={refFor(hintId)} tabIndex={stop === hintId ? 0 : -1} title={column.label} width={280} label={`About ${column.label}`}>
                          {column.help}
                        </InfoHint>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
        </table>
      </div>
      <span aria-hidden className={cn(FADE, FADE_FILL, "peer-data-[more=true]/head:opacity-100")} />
    </div>
  );
}

// ─── The body ───

interface BodyProps<R> {
  label: string;
  columns: readonly DataColumn<R>[];
  rows: readonly R[];
  rowKey: (row: R) => string;
  sort: DataSort | undefined;
  openKey: string | null;
  onToggle: (key: string) => void;
  renderDetail: ((row: R) => ReactNode) | undefined;
  highlightKey: string | null;
  groupHead: ((row: R, index: number) => ReactNode | null) | undefined;
  rowLabel: ((row: R) => string) | undefined;
  onRowContextMenu: ((row: R, event: MouseEvent<HTMLElement>) => void) | undefined;
  sync: DataTableSync;
}

function DataTableBody<R>({
  label,
  columns,
  rows,
  rowKey,
  sort,
  openKey,
  onToggle,
  renderDetail,
  highlightKey,
  groupHead,
  rowLabel,
  onRowContextMenu,
  sync,
}: BodyProps<R>) {
  const { body, layout, headMins, setLayout, syncFrom } = sync;
  const table = useRef<HTMLTableElement>(null);
  const expandable = renderDetail !== undefined;
  // Fixed widths: the columns without one share the rest, each at least FLEX_COLUMN_MIN (else the body scrolls sideways).
  const fixedMin = fixedTableMinWidth(columns);
  const chevronOf = (key: string) => table.current?.querySelector<HTMLButtonElement>(`button[data-row-toggle="${CSS.escape(key)}"]`);

  const measure = useCallback(() => {
    const scroller = body.current;
    const node = table.current;
    if (!scroller || !node) return;
    const widths: Record<string, number> = {};
    for (const cell of node.querySelectorAll<HTMLElement>("thead th[data-col]")) widths[cell.dataset.col!] = cell.getBoundingClientRect().width;
    setLayout({ widths, tableWidth: node.getBoundingClientRect().width, viewWidth: scroller.clientWidth });
    syncFrom("body");
  }, [body, setLayout, syncFrom]);

  // After every render (rows, columns, the open row) and whenever a column or the box changes size (fonts, the window).
  useLayoutEffect(measure);
  const columnIds = columns.map((column) => column.id).join("|");
  useEffect(() => {
    const scroller = body.current;
    const node = table.current;
    if (!scroller || !node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(node);
    for (const cell of node.querySelectorAll("thead th[data-col]")) observer.observe(cell);
    return () => observer.disconnect();
  }, [body, measure, columnIds]);

  /** Escape on the open row (or inside its detail) closes it; focus goes back to its chevron. */
  const closeOnEscape = (key: string) => (event: KeyboardEvent<HTMLTableRowElement>) => {
    // Not from a portal (a popover or dialog opened in the detail closes on its own Escape).
    if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    onToggle(key);
    chevronOf(key)?.focus({ preventScroll: true });
  };
  const firstWidth = layout?.widths[columns[0]?.id] ?? 0;

  return (
    <div data-table-body className="relative">
      <div
        ref={body}
        onScroll={() => syncFrom("body")}
        onFocus={(event) => revealFocused(body.current, event.target, firstWidth)}
        // A focused cell behind the sticky first column scrolls clear of it.
        style={{ scrollPaddingLeft: layout ? firstWidth : undefined }}
        className="peer/body group/scroll relative overflow-x-auto overflow-y-hidden overscroll-x-contain"
      >
        <table
          ref={table}
          aria-label={label}
          className={cn("w-full border-separate border-spacing-0 text-body", fixedMin !== undefined && "table-fixed")}
          style={fixedMin === undefined ? undefined : { minWidth: fixedMin }}
        >
          <thead>
            {/* Invisible (zero height): the column names for screen readers, and each column's minimum (its head label). */}
            <tr>
              {columns.map((column) => (
                <th
                  key={column.id}
                  data-col={column.id}
                  scope="col"
                  aria-sort={ariaSortOf(sort, column.id)}
                  className="relative h-0 p-0"
                  style={column.width === undefined ? undefined : { width: column.width }}
                >
                  <div aria-hidden className="h-0" style={{ width: headMins?.[column.id] }} />
                  <span className="sr-only">{column.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => {
              const key = rowKey(row);
              const open = openKey === key;
              const highlighted = highlightKey === key;
              const tint = open ? TINT.open : highlighted ? TINT.highlight : TINT.none;
              const head = groupHead?.(row, rowIndex) ?? null;
              return (
                <Fragment key={key}>
                  {head !== null && (
                    <tr data-group-head>
                      <th colSpan={columns.length} scope="rowgroup" className="border-t border-line p-0 text-left font-normal">
                        {/* Like an opened row's detail: it stays in the visible part when the table scrolls sideways. */}
                        <div data-no-reveal className="sticky left-0 px-2 pt-3 pb-1" style={{ width: layout?.viewWidth }}>
                          {head}
                        </div>
                      </th>
                    </tr>
                  )}
                  <tr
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
                    // A press anywhere on the row opens / closes it (patterns §3); its own controls keep their press, a text
                    // selection doesn't count, and the chevron stays the keyboard and screen-reader control. The press moves
                    // focus to the chevron (no ring after a mouse press), so Escape closes the row then too.
                    onClick={
                      expandable
                        ? (event) => {
                            const target = event.target as Element;
                            if (!event.currentTarget.contains(target) || target.closest(ROW_INTERACTIVE)) return;
                            if (window.getSelection()?.toString()) return;
                            onToggle(key);
                            chevronOf(key)?.focus({ preventScroll: true });
                          }
                        : undefined
                    }
                    className={cn("group/row", expandable && "cursor-pointer")}
                  >
                    {columns.map((column, index) => {
                      const right = (column.align ?? "right") === "right";
                      if (index === 0)
                        return (
                          <td
                            key={column.id}
                            data-no-reveal
                            className={cn(
                              "sticky left-0 z-(--z-sticky) border-t border-r border-t-line border-r-transparent bg-surface-page py-1 pr-2 whitespace-nowrap group-data-[scrolled=true]/scroll:border-r-line",
                              expandable ? "pl-1" : "pl-2",
                              right ? "text-right" : "text-left",
                            )}
                          >
                            {/* The sticky cell is opaque: its tint and hover are a layer under the content (-right-px: under
                                its edge line too). */}
                            <span
                              aria-hidden
                              className={cn(
                                "pointer-events-none absolute inset-y-0 left-0 -right-px transition-colors duration-(--duration-hover)",
                                tint || "group-hover/row:bg-surface-hover/50",
                              )}
                            />
                            {highlighted && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-select" />}
                            <span className={cn("relative flex items-center gap-1", right && "justify-end")}>
                              {expandable && (
                                <button
                                  type="button"
                                  data-row-toggle={key}
                                  onClick={() => onToggle(key)}
                                  aria-expanded={open}
                                  aria-label={`${open ? "Hide details" : "Show details"}${rowLabel ? `: ${rowLabel(row)}` : ""}`}
                                  className="hit-area focus-ring grid size-6 shrink-0 cursor-pointer place-items-center rounded-inner text-fg-meta transition-colors duration-(--duration-hover) hover:bg-surface-hover hover:text-fg"
                                >
                                  <ChevronRight
                                    aria-hidden
                                    className={cn("size-4 transition-transform duration-(--duration-ink) ease-snappy", open && "rotate-90")}
                                  />
                                </button>
                              )}
                              {column.render(row)}
                            </span>
                          </td>
                        );
                      return (
                        <td
                          key={column.id}
                          className={cn(
                            "border-t border-line px-2 py-1 whitespace-nowrap tabular-nums transition-colors duration-(--duration-hover)",
                            right ? "text-right" : "text-left",
                            tint || "group-hover/row:bg-surface-hover/50",
                          )}
                        >
                          {column.render(row)}
                        </td>
                      );
                    })}
                  </tr>
                  {open && renderDetail && (
                    <tr data-row-detail={key} onKeyDown={closeOnEscape(key)}>
                      <td colSpan={columns.length} className="border-t border-line bg-surface-panel p-0">
                        {/* The table may be wider than the box: the detail stays in the visible part (above the fade). A press
                            in it focuses it (tabIndex -1, never a Tab stop), so Escape closes the row after a press too. */}
                        <div
                          data-no-reveal
                          tabIndex={-1}
                          className="sticky left-0 z-(--z-sticky) min-w-0 bg-surface-panel px-3 py-3 outline-none"
                          style={{ width: layout?.viewWidth }}
                        >
                          {renderDetail(row)}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <span aria-hidden className={cn(FADE, FADE_FILL, "peer-data-[more=true]/body:opacity-100")} />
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
  /** "Show all N" after "Show N more" (when it shows more than that would). */
  onAll?: () => void;
  /** The "Showing N of M" text (default true). False when the page's count line already says it: the buttons sit right. */
  count?: boolean;
  className?: string;
}

/** The paging line under a table or list, today's texts: "Showing N of M" · "Show less" · "Show N more" (· "Show all M").
 *  Fixed height, so the page doesn't jump when a button comes or goes. */
export const PagingFooter = ({ shown, total, onMore, onLess, pageSize, size = "sm", onAll, count = true, className }: PagingFooterProps) => {
  const { more, less } = pagingActions(shown, total, pageSize);
  return (
    <div
      className={cn(
        "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-1.5 text-secondary text-fg-muted tabular-nums",
        count ? "justify-between" : "justify-end",
        className,
      )}
    >
      {count && (
        <span>
          Showing {shown} of {total}
        </span>
      )}
      <span className={cn("flex items-center gap-2", onAll && "flex-wrap justify-end")}>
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
        {onAll && total - shown > more && (
          <KitButton variant="neutral" size={size} onClick={onAll}>
            Show all {total}
          </KitButton>
        )}
      </span>
    </div>
  );
};
