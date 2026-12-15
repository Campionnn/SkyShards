import { useCallback, useMemo } from "react";
import { ColumnsMenu, DataList, DataTable, PagingFooter, SortMenu } from "../../../components/ui";
import { nextSort } from "../../../components/ui/dataTableRules";
import { useProfits, type AnyRow } from "../context";
import { RowDetail } from "../detail/RowDetail";
import { hasCustomOrder } from "./pageState";
import { phoneRowParts } from "./phoneRow";
import { modelOf, tableLabel } from "./text";
import type { ProfitsViews } from "./useProfitsViews";

// The shown table on the kit (approved mockup, spec §3 / §2): desktop = DataTable (the head sticks under the page's sticky
// bar at --prf-sticky-h, rows open in place with RowDetail, sort, drag a head to move its column, the paging footer); phone =
// DataList (rank, name, two facts, the sorted value) with the same paging. Columns come from the page (`columnsOf`: the
// player's or the default order, hidden ones dropped); moves are built from the current settings (C5) by the page.

/** Column moves, worked out from the settings as they are when the player moves (not from a render-time copy). */
export interface ColumnMoves {
  /** A head dropped on another. */
  move: (fromId: string, toId: string) => void;
  /** The Columns menu's ‹ / ›. */
  moveBy: (columnId: string, by: -1 | 1) => void;
}

export const ProfitTable = ({
  rows,
  highlightKey,
  paging,
  emptyText,
  moves,
}: {
  rows: readonly AnyRow[];
  highlightKey: string | null;
  paging: ProfitsViews["paging"];
  emptyText: string;
  moves: ColumnMoves;
}) => {
  const { table, columnsOf, sortOf, updateTab, openKey, setOpenKey, phone, market } = useProfits();
  const { ordered, visible } = columnsOf(table);
  const sort = sortOf(table);
  const rowKey = useMemo(() => modelOf(table).rowKey, [table]);
  const label = tableLabel(table);
  const renderDetail = useCallback((row: AnyRow) => <RowDetail table={table} row={row} />, [table]);
  const onSort = (columnId: string) => updateTab(table, { sort: nextSort(sort, columnId) });
  const footer = <PagingFooter shown={paging.shown} total={paging.total} onMore={paging.onMore} onLess={paging.onLess} size={phone ? "touch" : "sm"} />;

  if (phone)
    return (
      <DataList
        label={label}
        rows={rows}
        rowKey={rowKey}
        rank={1}
        renderRow={(row) => phoneRowParts(table, ordered, row, market.loaded, sort.column)}
        openKey={openKey}
        onOpenChange={setOpenKey}
        renderDetail={renderDetail}
        highlightKey={highlightKey}
        emptyText={emptyText}
        footer={footer}
      />
    );
  return (
    <DataTable
      label={label}
      columns={visible}
      rows={rows}
      rowKey={rowKey}
      sort={sort}
      onSort={onSort}
      onMoveColumn={moves.move}
      openKey={openKey}
      onOpenChange={setOpenKey}
      renderDetail={renderDetail}
      highlightKey={highlightKey}
      stickyTop="var(--prf-sticky-h, 0px)"
      emptyText={emptyText}
      footer={footer}
    />
  );
};

/** The phone list's sort chip ("Real/h ↓", a menu of the sortable columns; the current one flips). */
export const PhoneSort = () => {
  const { table, columnsOf, sortOf, updateTab } = useProfits();
  const sort = sortOf(table);
  return <SortMenu columns={columnsOf(table).ordered} sort={sort} onSort={(columnId) => updateTab(table, { sort: nextSort(sort, columnId) })} />;
};

/** The Columns menu beside the tabs (desktop): show / hide and move the shown table's columns. */
export const ColumnsButton = ({ moves }: { moves: ColumnMoves }) => {
  const { table, columnsOf, hiddenOf, setHidden, setOrder, settings } = useProfits();
  const { ordered } = columnsOf(table);
  if (ordered.length === 0) return null;
  return (
    <ColumnsMenu
      title={tableLabel(table)}
      columns={ordered}
      hidden={hiddenOf(table)}
      onHiddenChange={(hidden) => setHidden(table, hidden)}
      onMove={moves.moveBy}
      // This table's hidden columns only (today's button cleared every tab's).
      onShowAll={() => setHidden(table, new Set())}
      onReset={() => setOrder(table, undefined)}
      customOrder={hasCustomOrder(settings.columnOrder, table)}
    />
  );
};
