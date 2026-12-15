import { useMemo, useRef } from "react";
import type { TableId } from "../../components/profit/profitSettings";
import { moveColumnBy, moveColumnId, shownColumns } from "../../components/ui/dataTableRules";
import { profitColumns } from "./columns";
import { ProfitsContext, type ProfitColumn, type ProfitsApi } from "./context";
import { orderColumnsFor } from "./shell/pageState";
import type { ColumnMoves } from "./shell/ProfitTable";
import { ProfitsShell } from "./shell/ProfitsShell";
import { useProfitsMarket } from "./shell/useProfitsMarket";
import { useProfitsState } from "./shell/useProfitsState";
import { useContentWidth } from "./shell/useShellLayout";

// The Profits page (/profits, P6.4 build of the approved mockup; docs/revamp/profits-revamp.md §3–§4). It owns the state
// (shell/useProfitsState: saved settings, tab, URL, open row, order book, focus), the market (shell/useProfitsMarket) and
// the columns in the player's order, and provides them to the shell, the columns, the opened rows and the order book
// through ProfitsContext (context.ts).

type Arranged = { ordered: ProfitColumn[]; visible: ProfitColumn[] };

export const ProfitsPage = () => {
  const page = useRef<HTMLDivElement>(null);
  const { phone, width } = useContentWidth(page);
  const state = useProfitsState();
  const market = useProfitsMarket(state.settings);
  const { loaded } = market;
  const { openBook, hiddenOf, orderOf, orderNow, setOrder, table } = state;

  // Each table's columns (columns.tsx, today's order), built once per market…
  const columnsFor = useMemo(() => {
    const built = new Map<TableId, ProfitColumn[]>();
    return (id: TableId) => {
      let columns = built.get(id);
      if (!columns) built.set(id, (columns = profitColumns(id, loaded, openBook)));
      return columns;
    };
  }, [loaded, openBook]);
  // …then in the player's order (or order.ts) with the shown ones (hidden dropped), once per settings change.
  const columnsOf = useMemo(() => {
    const arranged = new Map<TableId, Arranged>();
    return (id: TableId): Arranged => {
      let result = arranged.get(id);
      if (!result) {
        const ordered = orderColumnsFor(id, columnsFor(id), orderOf(id));
        arranged.set(id, (result = { ordered, visible: shownColumns(ordered, hiddenOf(id)) }));
      }
      return result;
    };
  }, [columnsFor, orderOf, hiddenOf]);

  // Column moves start from the settings as they are now (C5), not from the order of the last render.
  const moves = useMemo<ColumnMoves>(() => {
    const idsNow = () => orderColumnsFor(table, columnsFor(table), orderNow(table)).map((column) => column.id);
    return {
      move: (fromId, toId) => setOrder(table, moveColumnId(idsNow(), fromId, toId)),
      moveBy: (columnId, by) => setOrder(table, moveColumnBy(idsNow(), columnId, by)),
    };
  }, [columnsFor, orderNow, setOrder, table]);

  const api: ProfitsApi = { ...state, market, columnsOf, phone };

  return (
    <div ref={page} className="@container/prf min-w-0 pb-2" data-prf-page>
      <ProfitsContext.Provider value={api}>
        <ProfitsShell moves={moves} width={width} />
      </ProfitsContext.Provider>
    </div>
  );
};
