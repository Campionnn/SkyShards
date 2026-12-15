import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useShards } from "../../../hooks";
import { useToast } from "../../../components/ui";
import { describeUnknownShards, parseProfitsParams, withSearchParams } from "../../links";
import {
  loadSettings,
  saveSettings,
  type FusionsView,
  type PageTab,
  type ProfitSettings,
  type TabState,
  type TableId,
} from "../../../components/profit/profitSettings";
import type { DataSort } from "../../../components/ui/dataTableRules";
import type { ProfitsApi } from "../context";
import { hiddenOfTable, migrateSettings, resolveTab, sortOfTable, withHidden, withTabChanges } from "./pageState";

// The Profits page's state (P6.4 build): the saved settings (`profit_page_settings`), the tab and Fusions view, the URL and
// what the page keeps in memory (the open row, the order book, the focused shard).
//
// - Saving happens outside setState updaters (pages-audit C5): every change is built from the current settings (a ref, so
//   two changes in one event compose) and saved once.
// - Deep links (S-LINK-05): `?tab=` picks this visit's tab (`?tab=chains` = Fusions → Best path) and `?view=` Fusions'
//   view; neither is saved by itself (the saved tab changes when the player switches tabs, which writes `?tab=` with
//   replace). `?shard=` focuses a shard on every tab until the player types a search (a name nobody has: a toast, and the
//   parameter is dropped); `?book=1` opens that shard's order book once (S-LABEL-07).
// - A focused shard (owner, gate 3) is shown even when Only profitable / Max spread / Min. volume would hide it: the
//   linked one, or one the page focused (`setFocus`: "Best path for <Result>", "Best path now · Show"), which belongs to
//   the table it was set on (another tab or view drops it). The open row belongs to its table the same way.

const NO_TAB_STATE: TabState = {};

/** A value set for "the table shown after this change": bound to that table on the next render, dropped on another. */
interface Bound {
  value: string;
  table: TableId | null;
}

const boundValue = (bound: Bound | null, table: TableId) => (bound && (bound.table === null || bound.table === table) ? bound.value : null);

/** Binds a fresh value to the shown table, and drops one bound to another table. */
const useBindToTable = (bound: Bound | null, setBound: (next: Bound | null) => void, table: TableId) => {
  useEffect(() => {
    if (bound && bound.table !== table) setBound(bound.table === null ? { ...bound, table } : null);
  }, [bound, setBound, table]);
};

export type ProfitsState = Omit<ProfitsApi, "market" | "columnsOf" | "phone"> & {
  /** The saved column order as it is now (after any change in this event): column moves start from it (C5). */
  orderNow: (table: TableId) => readonly string[] | undefined;
};

export const useProfitsState = (): ProfitsState => {
  // ─── Settings ───
  const [initial] = useState(() => migrateSettings(loadSettings()));
  const [settings, setSettings] = useState<ProfitSettings>(initial.settings);
  const current = useRef(settings);
  // Read old, write new: a saved "chains" tab is written back as Fusions → Best path.
  useEffect(() => {
    if (initial.changed) saveSettings(initial.settings);
  }, [initial]);
  const commit = useCallback((next: ProfitSettings) => {
    current.current = next;
    setSettings(next);
    saveSettings(next);
  }, []);
  const update = useCallback((changes: Partial<ProfitSettings>) => commit({ ...current.current, ...changes }), [commit]);

  // ─── The URL ───
  const { search } = useLocation();
  const navigate = useNavigate();
  const latestSearch = useRef(search);
  useLayoutEffect(() => {
    latestSearch.current = search;
  }, [search]);
  /** Merges `changes` into the URL's query with replace (no history entries); several in one event compose. */
  const writeSearch = useCallback(
    (changes: Record<string, string | null>) => {
      const next = withSearchParams(latestSearch.current, changes);
      if (next === latestSearch.current) return;
      latestSearch.current = next;
      navigate({ search: next }, { replace: true });
    },
    [navigate],
  );
  const { shards } = useShards();
  const { toast } = useToast();
  const link = useMemo(() => parseProfitsParams(search, shards), [search, shards]);
  // A ?shard= that names no shard is dropped (and said so) once the shards have loaded.
  const unknownShards = link.unknown;
  useEffect(() => {
    if (unknownShards.length === 0) return;
    toast({ id: "profits-link", title: describeUnknownShards(unknownShards), variant: "warning" });
    writeSearch({ shard: null, book: null });
  }, [unknownShards, writeSearch, toast]);

  // ─── Tab and Fusions view ───
  const { tab, fusionsView, table } = resolveTab({ tab: link.tab, view: link.view }, settings);
  const setTab = useCallback(
    (next: PageTab) => {
      update({ activeTab: next });
      writeSearch({ tab: next, view: null });
    },
    [update, writeSearch],
  );
  const setFusionsView = useCallback(
    (next: FusionsView) => {
      update({ fusionsView: next });
      writeSearch({ tab: "fusions", view: next === "path" ? "path" : null });
    },
    [update, writeSearch],
  );

  // ─── Per table: search, Only profitable, sort, columns ───
  const tabState = useCallback((id: TableId): TabState => settings.tabs[id] ?? NO_TAB_STATE, [settings.tabs]);
  const updateTab = useCallback(
    (id: TableId, changes: Partial<TabState>) => {
      commit({ ...current.current, tabs: withTabChanges(current.current.tabs, id, changes) });
      // A search of the player's own replaces the linked shard.
      if (changes.query !== undefined) writeSearch({ shard: null, book: null });
    },
    [commit, writeSearch],
  );
  const sortOf = useCallback((id: TableId): DataSort => sortOfTable(settings.tabs, id), [settings.tabs]);
  const hiddenOf = useCallback((id: TableId) => hiddenOfTable(settings.hiddenColumns, id), [settings.hiddenColumns]);
  const setHidden = useCallback(
    (id: TableId, hidden: ReadonlySet<string>) => update({ hiddenColumns: withHidden(current.current.hiddenColumns, id, hidden) }),
    [update],
  );
  const orderOf = useCallback((id: TableId) => settings.columnOrder[id], [settings.columnOrder]);
  const orderNow = useCallback((id: TableId) => current.current.columnOrder[id], []);
  const setOrder = useCallback(
    (id: TableId, order: readonly string[] | undefined) => {
      const columnOrder = { ...current.current.columnOrder };
      if (order && order.length > 0) columnOrder[id] = [...order];
      else delete columnOrder[id];
      update({ columnOrder });
    },
    [update],
  );

  // ─── In memory: the open row, the order book, the focused shard ───
  const [open, setOpen] = useState<Bound | null>(null);
  useBindToTable(open, setOpen, table);
  const setOpenKey = useCallback((key: string | null) => setOpen(key === null ? null : { value: key, table: null }), []);

  const [bookShardId, setBookShardId] = useState<string | null>(null);
  const closeBook = useCallback(() => setBookShardId(null), []);
  // `?shard=<slug>&book=1` (the shard sheet's "Depth chart in Profits"): that shard's order book, once.
  const linkedBook = link.book && link.shard ? link.shard.id : null;
  useEffect(() => {
    if (!linkedBook) return;
    setBookShardId(linkedBook);
    writeSearch({ book: null });
  }, [linkedBook, writeSearch]);

  const [picked, setPicked] = useState<Bound | null>(null);
  useBindToTable(picked, setPicked, table);
  const setFocus = useCallback(
    (shardId: string | null) => {
      setPicked(shardId === null ? null : { value: shardId, table: null });
      // Leaving the focus leaves the link too; focusing another shard replaces it.
      writeSearch({ shard: null, book: null });
    },
    [writeSearch],
  );
  const pickedId = boundValue(picked, table);
  const pickedName = useMemo(() => (pickedId ? (shards.find((shard) => shard.id === pickedId)?.name ?? null) : null), [pickedId, shards]);
  const linked = link.shard;
  const focus = useMemo(
    () => (pickedId && pickedName ? { id: pickedId, name: pickedName } : linked ? { id: linked.id, name: linked.name } : null),
    [pickedId, pickedName, linked],
  );

  return {
    settings,
    update,
    tab,
    setTab,
    fusionsView,
    setFusionsView,
    table,
    tabState,
    updateTab,
    sortOf,
    hiddenOf,
    setHidden,
    orderOf,
    orderNow,
    setOrder,
    openKey: boundValue(open, table),
    setOpenKey,
    bookShardId,
    openBook: setBookShardId,
    closeBook,
    focus,
    setFocus,
  };
};
