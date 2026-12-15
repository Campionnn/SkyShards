import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { SlidersHorizontal } from "lucide-react";
import { DataList, DataTable, KitButton, PagingFooter, SortMenu, useContextMenu, useToast } from "../../components/ui";
import { nextSort, type DataSort } from "../../components/ui/dataTableRules";
import { useCalculatorState } from "../../hooks";
import type { ShardWithDirectInfo } from "../../types/types";
import { describeUnknownShards, resolveShardParam } from "../links/shardLinks";
import { getYouSnapshot } from "../profile";
import { useSlashSearch } from "../profits/shell/useShellLayout";
import { useShardMenu } from "../shard/labelParts";
import { shardColumns } from "./columns";
import { CountLine, OnlyShardLine, SavedNote } from "./CountLine";
import { FilterSheet } from "./FilterSheet";
import { Header } from "./Header";
import { PHONE_REM, useColumnRem, useStickyBar } from "./layout";
import {
  BASE_SORT_VALUES,
  columnWidths,
  DEFAULT_SORT,
  filterRows,
  filterWords,
  isGrouped,
  kindOf,
  PAGE_SIZE,
  RARITY_LABEL,
  rarityCounts,
  showingText,
  sortRows,
  startsGroup,
  type Filters,
  type Mode,
  type OverrideKind,
  type PriceKind,
} from "./model";
import { MutedText, NameCell } from "./NameCell";
import { PhoneNumber, ResetLink } from "./NumberCell";
import { entriesOf, resetKind, restoreKind, useOverrideCounts } from "./overrides";
import { RowDetail } from "./RowDetail";
import { BazaarDown, LoadError, NoMatch, TableBones } from "./States";
import { baseFact, nothingChangedText, numberLabel, priceNotice, resetAllToast, unitLine } from "./text";
import { ChangedChip, OtherChanges, RarityMenu, ResetAll, SearchBox, TypeMenu } from "./Toolbar";
import { useLivePrices, useShardsData } from "./useShardsData";
import { useShardsUrl } from "./useShardsUrl";

// The Shards index (/shards, S6 build of the approved mockup `/mockup/shards`; docs/revamp/shards-revamp.md,
// research/shards-revamp/mockup/NOTES.md). Header (h1 + "About this page"; Ironman Rates | Bazaar Prices, + Buy Order |
// Instant Buy) → the sticky toolbar (search "/", Rarity, Type, Changed n (+ the other modes' count), Reset all + Undo) → the
// count line (one "Showing", the other modes' changes, the market notice, "Saved") → the kit DataTable (fixed column widths;
// the attribute + effect under the name; the id a real link; sort; rarity group heads; 50 + Show 50 more / Show all) with rows
// that open in place (lore + HOW TO HUNT + facts + Reset + Details / Shard page / Calculate). Phones (< 48 rem): the search on
// its own line, Filters / sort / Changed under it, DataList rows with group heads, a filter sheet. Edits save through the You
// store (one save per edit); the URL keeps `?q=&rarity=&type=` (two-way, replace) and `?shard=` (that row, opened).

/** Every column the phone sort menu offers (Rarity too while grouped; Type although it is rarely a column). */
const sortColumnsFor = (kind: OverrideKind) => [
  { id: "shard", label: "Shard", sortable: true },
  { id: "rarity", label: "Rarity", sortable: true },
  { id: "family", label: "Family", sortable: true },
  { id: "type", label: "Type", sortable: true },
  { id: "direct", label: "Direct/Fuse", sortable: true },
  { id: "number", label: numberLabel(kind), sortable: true },
];

/** The toast's Undo once it is there (it mounts a frame or two after `toast()`). */
const focusToastUndo = (tries = 10) => {
  const undo = [...document.querySelectorAll<HTMLButtonElement>('section[aria-label="Notifications"] button')].find((b) => b.textContent?.trim() === "Undo");
  if (undo) undo.focus();
  else if (tries > 0) requestAnimationFrame(() => focusToastUndo(tries - 1));
};

export const ShardsPage = () => {
  const { form } = useCalculatorState();
  const data = useShardsData();
  const ready = data.status === "ready";
  const { toast } = useToast();
  const root = useRef<HTMLDivElement>(null);
  const rem = useColumnRem(root);
  const phone = rem < PHONE_REM;

  // ─── What you edit (default from the Calculator's profile; switching here doesn't change it) ───
  const [mode, setMode] = useState<Mode>(() => (form.ironManView ? "rates" : "prices"));
  const [source, setSource] = useState<PriceKind>(() => (form.instantBuyPrices ? "instantBuy" : "buyOrder"));
  const kind = kindOf(mode, source);
  // Ironmen never fetch Bazaar prices here (judge P1-7): only the price mode loads them.
  const live = useLivePrices(source, mode === "prices");
  const counts = useOverrideCounts();
  const hasChanges = counts.rate + counts.buyOrder + counts.instantBuy > 0;

  // ─── Filters, sort, paging, the open row ───
  const url = useShardsUrl();
  const query = useDeferredValue(url.query);
  /** "Changed": the shards changed when it was turned on (rows don't vanish while you edit them). */
  const [changed, setChanged] = useState<ReadonlySet<string> | null>(null);
  const onlyShard = useMemo(() => resolveShardParam(url.shardParam, data.shards), [url.shardParam, data.shards]);
  const [sort, setSort] = useState<DataSort>(DEFAULT_SORT);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const filters: Filters = { query, rarity: url.rarity, type: url.type, changed, onlyId: onlyShard?.id ?? null };
  const grouped = isGrouped(sort, filters.onlyId);

  // `?shard=` opens that row with its lore (judge P0-3); an unknown one says so (today's warning toast) and shows all.
  const linked = useRef<string | null>(null);
  const { shardParam, clearShard } = url;
  useEffect(() => {
    if (!ready || !shardParam || linked.current === shardParam) return;
    linked.current = shardParam;
    if (onlyShard) setOpenKey(onlyShard.id);
    else {
      toast({ id: "shards-link", title: describeUnknownShards([shardParam]), variant: "warning" });
      clearShard();
    }
  }, [ready, shardParam, onlyShard, toast, clearShard]);

  const search = useRef<HTMLInputElement>(null);
  useSlashSearch(search);
  const scope = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const resetAllButton = useRef<HTMLButtonElement>(null);

  // A new filter or sort shows the first page again.
  const firstPage = () => setShown(PAGE_SIZE);
  const changedNow = (next: OverrideKind) => new Set(entriesOf(getYouSnapshot(), next).map(([id]) => id));
  const switchMode = (next: Mode) => {
    setMode(next);
    setChanged((current) => (current ? changedNow(kindOf(next, source)) : null));
    firstPage();
  };
  const switchSource = (next: PriceKind) => {
    setSource(next);
    setChanged((current) => (current ? changedNow(next) : null));
    firstPage();
  };
  /** The other modes' changes ("Also changed: 1 Buy Order price"): go there with Changed on. */
  const goToChanges = (next: OverrideKind) => {
    if (next === "rate") setMode("rates");
    else {
      setMode("prices");
      setSource(next);
    }
    setChanged(changedNow(next));
    if (shardParam) clearShard();
    firstPage();
  };
  const toggleChanged = (on: boolean) => {
    setChanged(on ? changedNow(kind) : null);
    firstPage();
  };
  const setQuery = (value: string) => {
    url.setQuery(value);
    // Typing a search means looking for something else: it leaves the single-shard view.
    if (shardParam) clearShard();
    firstPage();
  };
  const setRarity = (value: typeof url.rarity) => {
    url.setRarity(value);
    firstPage();
  };
  const setType = (value: typeof url.type) => {
    url.setType(value);
    firstPage();
  };
  const clearFilters = () => {
    url.setQuery("");
    url.setRarity("all");
    url.setType("all");
    setChanged(null);
    firstPage();
    search.current?.focus({ preventScroll: true });
  };
  const onSort = (column: string) => {
    // Rarity starts ascending (today's order, with the group heads): its head goes while grouped, so pressing it is "back to
    // the rarity order" and couldn't be pressed again to flip it (the phone sort menu flips it).
    setSort((current) => (column === "rarity" && current.column !== "rarity" ? DEFAULT_SORT : nextSort(current, column)));
    firstPage();
  };

  // ─── Rows: filtered, then sorted by the values when the sort or the filters change (not live while you type a number) ───
  const baseOf = useCallback(
    (shard: ShardWithDirectInfo): number | null => {
      const base = mode === "rates" ? data.defaults[shard.id] : live.prices[shard.id];
      return base !== undefined && base > 0 ? base : null;
    },
    [mode, data.defaults, live.prices],
  );
  const { shards } = data;
  const onlyId = filters.onlyId;
  const rows = useMemo(() => {
    const matching = filterRows(shards, { query, rarity: url.rarity, type: url.type, changed, onlyId });
    const you = getYouSnapshot();
    const own = new Map(entriesOf(you, kind));
    return sortRows(matching, sort, { ...BASE_SORT_VALUES, number: (shard) => own.get(shard.id) ?? baseOf(shard) });
  }, [shards, query, url.rarity, url.type, changed, onlyId, sort, kind, baseOf]);
  const paged = onlyShard ? rows : rows.slice(0, shown);
  const groups = useMemo(() => rarityCounts(rows), [rows]);

  useStickyBar(scope, bar, `${phone ? "phone" : "desk"}:${data.status}:${paged.length > 0}`);
  /** Enter in the search jumps to the first row's number ("/" → type → Enter → type the rate → Enter). */
  const enterToFirstField = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || event.target !== search.current) return;
    const field = scope.current?.querySelector<HTMLInputElement>("[data-row-key] input");
    if (!field) return;
    event.preventDefault();
    field.focus();
    field.select();
  };

  // ─── Reset all (this mode / source) with Undo; focus goes to the toast's Undo (audit P1-1) ───
  const resetAll = () => {
    const resetKindNow = kind;
    const before = resetKind(resetKindNow);
    if (before.length === 0) return;
    const defaults = data.defaults;
    toast({
      id: "shards-reset-all",
      title: resetAllToast(resetKindNow, before.length),
      action: {
        label: "Undo",
        onClick: () => {
          restoreKind(resetKindNow, before, defaults);
          // The toast closes under the focus: back to Reset all (there again with the changes).
          requestAnimationFrame(() => (resetAllButton.current ?? search.current)?.focus({ preventScroll: true }));
        },
      },
    });
    // The phone sheet closes first (its focus trap would keep the toast out of reach), then focus moves to Undo.
    setSheet(false);
    requestAnimationFrame(() => focusToastUndo());
  };

  // ─── The row's object menu (right-click, Shift+F10 / the Menu key on the focused chevron): the shard name's own menu ───
  const openMenu = useContextMenu();
  const shardMenu = useShardMenu();
  const onRowContextMenu = (shard: ShardWithDirectInfo, event: MouseEvent<HTMLElement>) =>
    openMenu(event, shardMenu(shard, event.currentTarget.querySelector<HTMLElement>("[data-shard-label]")));

  // ─── Columns, the opened row, group heads ───
  const loadingPrices = mode === "prices" && live.status === "loading";
  const recordOf = (shard: ShardWithDirectInfo) => data.descriptions?.[shard.id];
  const widths = columnWidths(rem, mode === "prices", grouped);
  const columns = shardColumns({ kind, widths, recordOf, baseOf, loading: loadingPrices, defaults: data.defaults });
  const detail = (shard: ShardWithDirectInfo) => {
    const base = baseOf(shard);
    return (
      <RowDetail
        shard={shard}
        record={recordOf(shard)}
        baseLabel={mode === "rates" ? "Default" : "Live"}
        baseValue={baseFact(kind, base, loadingPrices)}
        reset={<ResetLink kind={kind} shard={shard} base={base} loading={loadingPrices} defaults={data.defaults} />}
      />
    );
  };
  /** Sorted by rarity: a plain head where a rarity starts ("Common · 56", the whole group; judge P2-10). */
  const groupHead = grouped
    ? (shard: ShardWithDirectInfo, index: number) =>
        startsGroup(paged, index) ? (
          <span className="flex items-baseline gap-1.5">
            <span className="text-label text-fg-muted uppercase">{RARITY_LABEL[shard.rarity]}</span>
            <span className="text-meta text-fg-meta tabular-nums">· {groups[shard.rarity]}</span>
          </span>
        ) : null
    : undefined;

  const footer = (touch: boolean) =>
    !onlyShard && rows.length > PAGE_SIZE ? (
      <PagingFooter
        shown={paged.length}
        total={rows.length}
        pageSize={PAGE_SIZE}
        count={false}
        size={touch ? "touch" : "sm"}
        onMore={() => setShown((n) => n + PAGE_SIZE)}
        onAll={() => setShown(rows.length)}
        onLess={firstPage}
      />
    ) : undefined;

  // ─── Pieces ───
  /** Changed and Reset all show only when something is changed (or the Changed view is still on). */
  const yours = hasChanges || changed !== null;
  const changedChip = yours && <ChangedChip kind={kind} counts={counts} on={changed !== null} onChange={toggleChanged} touch={phone} />;
  const activeFilters = (url.rarity !== "all" ? 1 : 0) + (url.type !== "all" ? 1 : 0);
  const others = changed ? <OtherChanges kind={kind} counts={counts} onGo={goToChanges} touch={phone} /> : undefined;
  const nothingHere = changed !== null && counts[kind] === 0;

  const body =
    data.status === "error" ? (
      <LoadError onRetry={data.retry} />
    ) : !ready ? (
      <TableBones phone={phone} />
    ) : rows.length === 0 ? (
      <NoMatch words={filterWords(filters)} nothing={nothingHere ? nothingChangedText(kind) : undefined} others={others} onClear={clearFilters} />
    ) : phone ? (
      <DataList
        label="Shards"
        rows={paged}
        rowKey={(shard) => shard.id}
        rowLabel={(shard) => shard.name}
        onRowContextMenu={onRowContextMenu}
        groupHead={groupHead}
        renderRow={(shard) => ({
          title: <NameCell shard={shard} record={recordOf(shard)} idLink={false} twoLines />,
          facts: [<MutedText key="facts" text={`${shard.id} · ${RARITY_LABEL[shard.rarity]} · ${shard.isDirect ? "Direct" : "Fuse"}`} />],
          value: (
            <span className="pointer-events-auto inline-flex">
              <PhoneNumber kind={kind} shard={shard} base={baseOf(shard)} loading={loadingPrices} defaults={data.defaults} />
            </span>
          ),
          valueLabel: null,
        })}
        openKey={openKey}
        onOpenChange={setOpenKey}
        renderDetail={detail}
        highlightKey={onlyShard?.id ?? null}
        footer={footer(true)}
      />
    ) : (
      <DataTable
        label="Shards"
        columns={columns}
        rows={paged}
        rowKey={(shard) => shard.id}
        rowLabel={(shard) => shard.name}
        onRowContextMenu={onRowContextMenu}
        sort={sort}
        onSort={onSort}
        openKey={openKey}
        onOpenChange={setOpenKey}
        renderDetail={detail}
        highlightKey={onlyShard?.id ?? null}
        stickyTop="var(--shd-sticky-h, 0px)"
        groupHead={groupHead}
        footer={footer(false)}
      />
    );

  return (
    <div ref={root} data-shards-page className="@container/shd min-w-0 py-4">
      <Header mode={mode} source={source} onMode={switchMode} onSource={switchSource} />

      <div ref={scope} className="mt-2 min-w-0">
        {/* Sticky: the toolbar; the table head sticks right under it. */}
        <div ref={bar} data-shards-toolbar onKeyDown={enterToFirstField} className="sticky top-0 z-(--z-bar) bg-surface-page py-2">
          {phone ? (
            // The search on its own line (the placeholder is never cut, critique P2-8); Filters, sort, Changed under it.
            <div className="space-y-2">
              <SearchBox value={url.query} onChange={setQuery} inputRef={search} phone className="w-full" />
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <KitButton
                  size="md"
                  aria-label={activeFilters ? `Filters, ${activeFilters} on` : "Filters"}
                  onClick={() => setSheet(true)}
                  className="shrink-0 pointer-coarse:h-11 pointer-coarse:min-w-11"
                >
                  <SlidersHorizontal aria-hidden />
                  Filters
                  {activeFilters > 0 && <span className="tabular-nums">{activeFilters}</span>}
                </KitButton>
                {ready && rows.length > 0 && <SortMenu columns={sortColumnsFor(kind)} sort={sort} onSort={onSort} />}
                {changedChip}
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
              <SearchBox value={url.query} onChange={setQuery} inputRef={search} phone={false} className="min-w-64 flex-[1_1_16rem]" />
              <RarityMenu value={url.rarity} onChange={setRarity} />
              <TypeMenu value={url.type} onChange={setType} />
              {/* Changed (+ the other modes' count) + Reset all: one group that never splits (judge P2-8); only when
                  something is changed (no dead controls for a first visit, critique P2-6). */}
              {yours && (
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  {changedChip}
                  <ResetAll kind={kind} count={counts[kind]} onReset={resetAll} buttonRef={resetAllButton} />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          {ready && (
            <CountLine
              unit={unitLine(kind)}
              showing={showingText(paged.length, rows.length, data.shards.length)}
              also={changed && rows.length > 0 ? others : undefined}
              notice={mode === "prices" && counts[source] > 0 ? priceNotice(source, counts[source]) : undefined}
              saved={<SavedNote short={mode === "prices" || phone} />}
            />
          )}
          {onlyShard && <OnlyShardLine shard={onlyShard} onShowAll={clearShard} />}
          {mode === "prices" && live.status === "error" && <BazaarDown source={source} onRetry={live.retry} />}
          {body}
        </div>
      </div>

      {phone && sheet && (
        <FilterSheet
          rarity={url.rarity}
          onRarity={setRarity}
          type={url.type}
          onType={setType}
          kind={kind}
          counts={counts}
          changed={changed !== null}
          onChanged={toggleChanged}
          onOtherMode={goToChanges}
          onResetAll={resetAll}
          count={rows.length}
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
};
