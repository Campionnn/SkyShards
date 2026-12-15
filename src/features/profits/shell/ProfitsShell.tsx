import { useEffect, useRef, useState } from "react";
import { cn, EmptyState, TabPanel, Tabs } from "../../../components/ui";
import { InventoryManagementModal } from "../../../components/modals/InventoryManagementModal";
import { PAGE_TABS, type TabState } from "../../../components/profit/profitSettings";
import { setDisabledShards, setInventory, setOwnedAttributes, useYou } from "../../profile";
import { useProfits, type AnyRow } from "../context";
import { OrderBookDialog } from "../book/OrderBookDialog";
import { InventoryButton, MaxSpread, OnlyProfitable, SearchField, ViewSwitch } from "./FilterRow";
import { CreditLine, Freshness } from "./Freshness";
import { BestNow, BestPathNow, FocusNote, HiddenRows, InventoryWorth, TabHint } from "./Headline";
import { MarketBar, MarketButton } from "./MarketBar";
import { ColumnsButton, PhoneSort, ProfitTable, type ColumnMoves } from "./ProfitTable";
import { FilteredEmpty, HeadlineBone, LoadError, NoInventory, TableSkeleton } from "./ShellStates";
import { activeFilters, filtersHiding, globalFilters, modelOf, TAB_LABELS, TAB_TEXT, viewFiltersOn } from "./text";
import { useProfitsViews } from "./useProfitsViews";
import { TABS_FADE, usePhoneTabs, useSlashSearch, useStickyBar } from "./useShellLayout";

// The Profits page around the table (approved mockup, research/profits-revamp/mockup/shell/NOTES.md). Top to bottom: h1 +
// freshness · the market bar (phone: one Market button + sheet) · the sticky bar (tabs + Columns, the table's filters; the
// table head sticks right under it) · the headline lines · the table · the credit line; the order book and Manage
// Inventory dialogs.

const NO_ROWS: AnyRow[] = [];
const TAB_ITEMS = PAGE_TABS.map((value) => ({ value, label: TAB_LABELS[value] }));
/** Below this content width the hidden-rows line is shortened (judge P2-10, audit P2-2: "Best now …" stays on one line). */
const SHORT_HIDDEN_LINE = 1000;

export const ProfitsShell = ({ moves, width }: { moves: ColumnMoves; width: number }) => {
  const api = useProfits();
  const { market, settings, update, tab, setTab, fusionsView, setFusionsView, table, updateTab, focus, setFocus, setOpenKey, phone } = api;
  const views = useProfitsViews(api);
  const { query, onlyProfitable, relaxed, asked, best, bestPath } = views;
  const loaded = market.loaded;

  // ─── The table ───
  const rows = views.table?.rows ?? NO_ROWS;
  const model = modelOf(table);
  // The focused shard's row (tables keyed by the shard: Farming, Flips, Inventory, Best path; the recipe tables have many
  // rows per shard, which the search already narrows to).
  const focusRow = focus ? (rows.find((row) => model.rowKey(row) === focus.id) ?? null) : null;
  const highlightKey = focusRow && focus ? focus.id : null;

  // ─── Filters ───
  const search = useRef<HTMLInputElement>(null);
  const { maxSpreadPercent, minVolume } = settings;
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
  const globals = globalFilters(table, asked);
  // Clear filters is per table (review round 1): the search (shared by both Fusions views) and the table's Only profitable.
  // Max spread and Min. volume are page-wide: named with their values, never reset from here.
  const canClear = viewFiltersOn(table, { query, onlyProfitable: asked.onlyProfitable });
  // The link pressed goes away with what it cleared: focus moves to the search (not to the page).
  const clearFilters = () => {
    if (focus) setFocus(null);
    updateTab(table, { query: "", ...(model.profitOf ? { onlyProfitable: false } : {}) });
    search.current?.focus({ preventScroll: true });
  };
  // "Show all rows": out of the focus, and its search gone.
  const showAllRows = () => {
    setFocus(null);
    updateTab(table, { query: "" });
    search.current?.focus({ preventScroll: true });
  };

  // ─── Inventory (the You store; the same dialog as today, with the import entry) ───
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const inventory = useYou((you) => you.inventory);
  const ownedAttributes = useYou((you) => you.ownedAttributes);
  const disabledShards = useYou((you) => you.disabledShards);
  const hasInventory = inventory.size > 0;

  // ─── "/" focuses the search; the sticky bar; the phone tabs line ───
  useSlashSearch(search);
  const scope = useRef<HTMLDivElement>(null);
  const tabsRow = useRef<HTMLDivElement>(null);
  const panelBar = useRef<HTMLDivElement>(null);
  const tabsHeight = useStickyBar({ scope, tabsRow, panelBar, phone });
  const tabsFade = usePhoneTabs(tabsRow, tab, phone);

  // ─── What the table area shows ───
  const error = market.failed && !loaded;
  const noInventory = !error && table === "inventory" && loaded !== null && !hasInventory;
  const loading = !error && !noInventory && (!loaded || !views.table);
  const total = views.table?.total ?? 0;
  const matching = views.table?.shown ?? 0;
  const ready = !error && !noInventory && !loading && views.table !== null;
  const showTable = ready && matching > 0;
  const hidden = ready ? total - matching : 0;
  const shortHidden = phone || width < SHORT_HIDDEN_LINE;

  // "Best path now · Show": Fusions → Best path with that result focused (shown by name with the filters relaxed) and open;
  // the player's own search is left alone, so going back to One fusion shows what it showed before (verifier P2). The
  // keyboard focus goes to that row's toggle once it is there (the Show link is gone with its line).
  const focusRowToggle = useRef<string | null>(null);
  const showBestPath = () => {
    if (!bestPath) return;
    setFusionsView("path");
    setOpenKey(bestPath.outputId);
    setFocus(bestPath.outputId);
    focusRowToggle.current = bestPath.outputId;
  };
  useEffect(() => {
    const key = focusRowToggle.current;
    const toggle = key ? scope.current?.querySelector<HTMLElement>(`button[data-row-toggle="${CSS.escape(key)}"]`) : null;
    if (!toggle) return;
    focusRowToggle.current = null;
    toggle.focus();
  });

  // ─── Pieces ───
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
  const inventoryButton = table === "inventory" && hasInventory && <InventoryButton hasInventory onClick={() => setInventoryOpen(true)} />;
  // No filters over nothing to filter: Inventory without one (only the empty state and its action, no Columns), or a first
  // load that failed (verifier P2-4: the search box sat over the error).
  const filtersShown = !noInventory && !error;

  // Shown only when a path's Profit/h beats the best fusion's Profit/h (useProfitsViews). Hidden while a shard is focused:
  // the focus note takes that line, and the player asked for one shard.
  const pathLine = table === "fusions" && !relaxed && bestPath && loaded && showTable && <BestPathNow chain={bestPath} loaded={loaded} onShow={showBestPath} />;

  // Focused / linked: which of the player's filters the shown row(s) would fall under, and how to get back.
  const playerFilters = { onlyProfitable, maxSpreadPercent, minVolume };
  const hiding = !relaxed
    ? []
    : focusRow
      ? filtersHiding(table, focusRow, playerFilters)
      : [...new Set(rows.flatMap((row) => filtersHiding(table, row, playerFilters)))];
  const focusNote = relaxed && showTable && <FocusNote hiding={hiding} many={focusRow === null} onShowAll={showAllRows} />;

  // Only over rows: when the filters hide every row, the empty state says it all (one signal).
  const bestLine = loaded && views.table && (
    <p className="flex min-h-7 max-w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-body text-fg-muted" data-prf-best>
      {table === "inventory" && views.table.totals && views.table.totals.rows > 0 ? (
        <InventoryWorth totals={views.table.totals} hint={<TabHint table={table} />} />
      ) : table !== "inventory" && best ? (
        <BestNow table={table} row={best} loaded={loaded} hint={<TabHint table={table} />} />
      ) : (
        <TabHint table={table} />
      )}
    </p>
  );
  const secondLine = pathLine || focusNote || null;
  const hiddenLine = hidden > 0 && !relaxed && (
    <div className={cn(!phone && "ml-auto")}>
      <HiddenRows hidden={hidden} total={total} onClear={canClear ? clearFilters : undefined} short={shortHidden} globals={globals} />
    </div>
  );
  // Desktop: each headline keeps its own width ("Best now … coins/h" on one line when it fits, audit P2-2); the hidden-rows
  // line goes at the right of the last one (beside "Best path now" on One fusion), on its own row when it doesn't fit.
  const lineRow = "flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1";
  const headline =
    showTable &&
    loaded &&
    (phone ? (
      <div className="flex min-w-0 flex-col gap-y-1" data-prf-headline>
        {bestLine}
        {secondLine}
        {hiddenLine}
      </div>
    ) : (
      <div className="min-w-0" data-prf-headline>
        <div className={lineRow}>
          {bestLine}
          {!secondLine && hiddenLine}
        </div>
        {secondLine && (
          <div className={lineRow}>
            {secondLine}
            {hiddenLine}
          </div>
        )}
      </div>
    ));

  const body = error ? (
    <LoadError onRetry={market.refresh} />
  ) : noInventory ? (
    <NoInventory onImport={() => setInventoryOpen(true)} />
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

      <div className="mt-3">{phone ? <MarketButton /> : <MarketBar />}</div>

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
          {!phone && !error && !noInventory && (
            <div className="shrink-0 pb-1">
              <ColumnsButton moves={moves} />
            </div>
          )}
        </div>

        <TabPanel idPrefix="prf" value={tab} focusable={false} className="block">
          {phone ? (
            <>
              {/* Phone: the view switch and the filters scroll away; the search + sort chip stay under the tabs. */}
              {filtersShown && (viewSwitch || onlyProfitableChip || maxSpread || inventoryButton) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2">
                  {viewSwitch}
                  {onlyProfitableChip}
                  {maxSpread}
                  {inventoryButton}
                </div>
              )}
              <div ref={panelBar} className="sticky z-(--z-bar) bg-surface-page pt-2 pb-2" style={{ top: tabsHeight }} data-prf-bar>
                {filtersShown && (
                  <div className="flex min-w-0 items-center gap-2">
                    {searchField}
                    {showTable && <PhoneSort />}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div ref={panelBar} className="sticky z-(--z-bar) bg-surface-page" style={{ top: tabsHeight }} data-prf-bar>
              {filtersShown && (
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-2">
                  {viewSwitch}
                  {searchField}
                  {onlyProfitableChip}
                  {maxSpread}
                  {inventoryButton}
                </div>
              )}
            </div>
          )}

          <div className={cn("space-y-2", phone ? "pt-1" : "pt-2")}>
            {headline || (loading && <HeadlineBone />)}
            {body}
          </div>
        </TabPanel>
      </div>

      <CreditLine className="mt-8" />

      <OrderBookDialog />
      <InventoryManagementModal
        open={inventoryOpen}
        onClose={() => setInventoryOpen(false)}
        inventory={inventory}
        ownedAttributes={ownedAttributes}
        onInventoryChange={setInventory}
        onOwnedAttributesChange={setOwnedAttributes}
        disabledShards={disabledShards}
        onDisabledShardsChange={setDisabledShards}
      />
    </>
  );
};
