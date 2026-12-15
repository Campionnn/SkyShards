import { useRef } from "react";
import { cn, EmptyState, TabPanel, Tabs } from "../../../components/ui";
import { PAGE_TABS, type TabState } from "../../../components/profit/profitSettings";
import { useProfits, type AnyRow } from "../context";
import { OrderBookDialog } from "../book/OrderBookDialog";
import { MaxSpread, OnlyProfitable, SearchField, ViewSwitch } from "./FilterRow";
import { Freshness } from "./Freshness";
import { ColumnsButton, PhoneSort, ProfitTable, type ColumnMoves } from "./ProfitTable";
import { FilteredEmpty, HeadlineBone, LoadError, TableSkeleton } from "./ShellStates";
import { activeFilters, modelOf, TAB_LABELS, TAB_TEXT, viewFiltersOn } from "./text";
import { useProfitsViews } from "./useProfitsViews";
import { TABS_FADE, usePhoneTabs, useSlashSearch, useStickyBar } from "./useShellLayout";

// The Profits page around the table (approved mockup, research/profits-revamp/mockup/shell/NOTES.md). Top to bottom: h1 +
// freshness · the sticky bar (tabs + Columns, the table's filters; the table head sticks right under it) · the table · the
// order book dialog.

const NO_ROWS: AnyRow[] = [];
const TAB_ITEMS = PAGE_TABS.map((value) => ({ value, label: TAB_LABELS[value] }));

export const ProfitsShell = ({ moves }: { moves: ColumnMoves }) => {
  const api = useProfits();
  const { market, settings, update, tab, setTab, fusionsView, setFusionsView, table, updateTab, focus, setFocus, phone } = api;
  const views = useProfitsViews(api);
  const { query, onlyProfitable, relaxed, asked } = views;
  const loaded = market.loaded;

  // ─── The table ───
  const rows = views.table?.rows ?? NO_ROWS;
  const model = modelOf(table);
  // The focused shard's row (tables keyed by the shard: Farming, Flips, Inventory, Best path; the recipe tables have many
  // rows per shard, which the search already narrows to).
  const focusRow = focus ? (rows.find((row) => model.rowKey(row) === focus.id) ?? null) : null;
  const highlightKey = focusRow && focus ? focus.id : null;

  // ─── Filters ───
  const { maxSpreadPercent } = settings;
  const setQuery = (value: string) => {
    // Typing replaces a focused / linked shard's search.
    if (focus) setFocus(null);
    updateTab(table, { query: value });
  };
  // Changing a filter while focused leaves the focus, keeping its name in the search.
  const leaveFocus = (changes: Partial<TabState> = {}) => {
    if (!focus) {
      if (Object.keys(changes).length > 0) updateTab(table, changes);
      return;
    }
    setFocus(null);
    updateTab(table, { query: focus.name, ...changes });
  };
  const setOnlyProfitable = (value: boolean) => leaveFocus({ onlyProfitable: value });
  const setMaxSpread = (value: number) => {
    update({ maxSpreadPercent: value });
    if (relaxed) leaveFocus();
  };
  const filters = activeFilters(table, { query, ...asked });
  // Clear filters is per table (review round 1): the search (shared by both Fusions views) and the table's Only profitable.
  // Max spread and Min. volume are page-wide: named with their values, never reset from here.
  const canClear = viewFiltersOn(table, { query, onlyProfitable: asked.onlyProfitable });
  const clearFilters = () => {
    if (focus) setFocus(null);
    updateTab(table, { query: "", ...(model.profitOf ? { onlyProfitable: false } : {}) });
  };

  // ─── "/" focuses the search; the sticky bar; the phone tabs line ───
  const search = useRef<HTMLInputElement>(null);
  useSlashSearch(search);
  const scope = useRef<HTMLDivElement>(null);
  const tabsRow = useRef<HTMLDivElement>(null);
  const panelBar = useRef<HTMLDivElement>(null);
  const tabsHeight = useStickyBar({ scope, tabsRow, panelBar, phone });
  const tabsFade = usePhoneTabs(tabsRow, tab, phone);

  // ─── What the table area shows ───
  const error = market.failed && !loaded;
  const loading = !error && (!loaded || !views.table);
  const total = views.table?.total ?? 0;
  const matching = views.table?.shown ?? 0;
  const ready = !error && !loading && views.table !== null;
  const showTable = ready && matching > 0;

  // While a shard is focused, Only profitable and Max spread don't apply: shown off + disabled, the reason in a hint.
  const ignoredHint = relaxed && focus ? `Ignored while showing ${focus.name} · Show all rows` : undefined;
  const searchField = (
    <SearchField
      value={query}
      onChange={setQuery}
      placeholder={TAB_TEXT[table].search}
      inputRef={search}
      phone={phone}
      className={phone ? "min-w-0 flex-1" : "w-64"}
    />
  );
  const viewSwitch = tab === "fusions" && <ViewSwitch value={fusionsView} onChange={setFusionsView} compact={phone} />;
  const onlyProfitableChip = model.profitOf ? <OnlyProfitable pressed={onlyProfitable} onChange={setOnlyProfitable} ignored={ignoredHint} /> : null;
  const maxSpread = model.spreadOf ? <MaxSpread value={maxSpreadPercent} onChange={setMaxSpread} ignored={ignoredHint} /> : null;

  const body = error ? (
    <LoadError onRetry={market.refresh} />
  ) : loading ? (
    <TableSkeleton phone={phone} />
  ) : total === 0 ? (
    <EmptyState title={TAB_TEXT[table].empty} />
  ) : matching === 0 ? (
    <FilteredEmpty title={TAB_TEXT[table].empty} total={total} filters={filters} onClear={canClear ? clearFilters : undefined} />
  ) : (
    <ProfitTable rows={rows} highlightKey={highlightKey} paging={views.paging} emptyText={TAB_TEXT[table].empty} moves={moves} />
  );

  return (
    <>
      {/* Header row: h1 + freshness (wraps under the title when narrow). */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 className="text-hero text-fg">Profits</h1>
        <Freshness market={market} compact={phone} />
      </div>

      {/* The sticky bar's scope (its height is --prf-sticky-h here, where the table head sticks). */}
      <div ref={scope} className="mt-4 min-w-0" data-prf-scope>
        {/* Sticky: the tabs + Columns. */}
        <div ref={tabsRow} className="sticky top-0 z-(--z-bar) flex min-w-0 items-end gap-3 border-b border-line bg-surface-page" data-prf-tabs>
          <Tabs
            value={tab}
            onChange={setTab}
            items={TAB_ITEMS}
            idPrefix="prf"
            label="Profits tabs"
            scroll={phone}
            className={cn("min-w-0 flex-1 border-b-0", TABS_FADE[tabsFade])}
            tabClassName="pointer-coarse:min-h-11"
          />
          {!phone && !error && (
            <div className="shrink-0 pb-1">
              <ColumnsButton moves={moves} />
            </div>
          )}
        </div>

        <TabPanel idPrefix="prf" value={tab} className="block">
          {phone ? (
            <>
              {/* Phone: the view switch and the filters scroll away; the search stays under the tabs. */}
              {(viewSwitch || onlyProfitableChip || maxSpread) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2">
                  {viewSwitch}
                  {onlyProfitableChip}
                  {maxSpread}
                </div>
              )}
              <div ref={panelBar} className="sticky z-(--z-bar) bg-surface-page pt-2 pb-2" style={{ top: tabsHeight }} data-prf-bar>
                <div className="flex min-w-0 items-center gap-2">
                  {searchField}
                  {showTable && <PhoneSort />}
                </div>
              </div>
            </>
          ) : (
            <div ref={panelBar} className="sticky z-(--z-bar) bg-surface-page" style={{ top: tabsHeight }} data-prf-bar>
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-2">
                {viewSwitch}
                {searchField}
                {onlyProfitableChip}
                {maxSpread}
              </div>
            </div>
          )}

          <div className={cn("space-y-2", phone ? "pt-1" : "pt-2")}>
            {loading && <HeadlineBone />}
            {body}
          </div>
        </TabPanel>
      </div>

      <OrderBookDialog />
    </>
  );
};
