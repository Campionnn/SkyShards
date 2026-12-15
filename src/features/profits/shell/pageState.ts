import {
  pageTabOf,
  tableOf,
  withMergedTabs,
  type FusionsView,
  type PageTab,
  type ProfitSettings,
  type TabState,
  type TableId,
} from "../../../components/profit/profitSettings";
import { TABLE_MODELS } from "../../../components/profit/tableModels";
import { effectiveSort } from "../../../components/profit/tableState";
import type { DataSort } from "../../../components/ui/dataTableRules";
import { orderedColumns } from "../order";

// The Profits page's state rules without React (useProfitsState.ts applies them; pageState.test.ts checks them): the
// read-old-write-new migration, which tab / view a link opens, the per-table search / Only profitable / sort (one search
// for both Fusions views), hidden columns and the column order.

/** One search box for both Fusions views (spec §6): the tables that share it. */
const SHARED_SEARCH: readonly TableId[] = ["fusions", "chains"];

/**
 * Settings as the page uses them, from what was saved: a saved "chains" tab is Fusions → Best path (`withMergedTabs`),
 * and when the two Fusions views saved different searches (blobs from before the merge) the shown view's search becomes the
 * shared one. `changed`: write them back once (read old, write new).
 */
export const migrateSettings = (saved: ProfitSettings): { settings: ProfitSettings; changed: boolean } => {
  let settings = withMergedTabs(saved);
  const fusions = settings.tabs.fusions?.query;
  const chains = settings.tabs.chains?.query;
  if ((fusions ?? "") !== (chains ?? "")) {
    const query = (settings.fusionsView === "path" ? chains : fusions) ?? "";
    settings = { ...settings, tabs: withQuery(settings.tabs, SHARED_SEARCH, query) };
  }
  return { settings, changed: settings !== saved };
};

const withQuery = (tabs: ProfitSettings["tabs"], tables: readonly TableId[], query: string): ProfitSettings["tabs"] => {
  const next = { ...tabs };
  for (const table of tables) next[table] = { ...next[table], query };
  return next;
};

/** A link's `?tab=` / `?view=` over the saved tab and view: `?tab=chains` is Fusions → Best path. */
export const resolveTab = (
  link: { tab: TableId | null; view: FusionsView | null },
  settings: Pick<ProfitSettings, "activeTab" | "fusionsView">,
): { tab: PageTab; fusionsView: FusionsView; table: TableId } => {
  const tab = pageTabOf(link.tab ?? settings.activeTab);
  const fusionsView: FusionsView = link.tab === "chains" ? "path" : (link.view ?? (settings.activeTab === "chains" ? "path" : settings.fusionsView));
  return { tab, fusionsView, table: tableOf(tab, fusionsView) };
};

/** One table's search, Only profitable or sort merged in; a search goes to both Fusions views. */
export const withTabChanges = (tabs: ProfitSettings["tabs"], table: TableId, changes: Partial<TabState>): ProfitSettings["tabs"] => {
  const next = { ...tabs, [table]: { ...tabs[table], ...changes } };
  if (changes.query !== undefined && SHARED_SEARCH.includes(table)) {
    for (const other of SHARED_SEARCH) if (other !== table) next[other] = { ...next[other], query: changes.query };
  }
  return next;
};

/** A table's sort: the saved one while its column still sorts (`effectiveSort`), else the table's default (worker parity). */
export const sortOfTable = (tabs: ProfitSettings["tabs"], table: TableId): DataSort => {
  const model = TABLE_MODELS[table];
  return effectiveSort(tabs[table]?.sort, (column) => Object.hasOwn(model.sortKeys, column), model.initialSort);
};

const NO_HIDDEN: ReadonlySet<string> = new Set();

/** A table's hidden column ids, from the saved "table:column" keys. */
export const hiddenOfTable = (hiddenColumns: readonly string[], table: TableId): ReadonlySet<string> => {
  const prefix = `${table}:`;
  const ids = hiddenColumns.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
  return ids.length > 0 ? new Set(ids) : NO_HIDDEN;
};

/** The saved keys with `table`'s hidden set replaced (other tables keep theirs: "Show all columns" is per table). */
export const withHidden = (hiddenColumns: readonly string[], table: TableId, hidden: ReadonlySet<string>): string[] => [
  ...hiddenColumns.filter((key) => !key.startsWith(`${table}:`)),
  ...[...hidden].map((column) => `${table}:${column}`),
];

/**
 * Columns in the player's order (`saved`), else the default order (order.ts). Saved ids that no longer exist are dropped;
 * columns missing from a saved order (added later) go right after the column they follow by default, or first
 * (`tableState.orderColumns`' rule, on the new default order).
 */
export const orderColumnsFor = <C extends { id: string }>(table: TableId, columns: readonly C[], saved: readonly string[] | undefined): C[] => {
  const defaults = orderedColumns(table, [...columns]);
  if (!saved || saved.length === 0) return defaults;
  const byId = new Map(defaults.map((column) => [column.id, column]));
  const result = saved.filter((id, index) => byId.has(id) && saved.indexOf(id) === index).map((id) => byId.get(id)!);
  const placed = new Set(result.map((column) => column.id));
  defaults.forEach((column, index) => {
    if (placed.has(column.id)) return;
    const previous = index > 0 ? defaults[index - 1].id : null;
    const at = previous === null ? 0 : result.findIndex((item) => item.id === previous) + 1;
    result.splice(at, 0, column);
    placed.add(column.id);
  });
  return result;
};

/** Whether the player has an order of their own for `table` ("Reset order" does something). */
export const hasCustomOrder = (columnOrder: ProfitSettings["columnOrder"], table: TableId) => (columnOrder[table]?.length ?? 0) > 0;
