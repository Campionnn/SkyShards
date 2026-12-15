import { CHAIN_BATCH_SIZE } from "../../../services/chainProfit";
import type { PageTab, ProfitSettings, TableId } from "../../../components/profit/profitSettings";
import { TABLE_MODELS } from "../../../components/profit/tableModels";
import type { AnyRow } from "../context";

// The Profits page shell's texts and filter words (no React): today's help texts (pages/ProfitPage.tsx and the tables'
// `title`s, word for word, now in InfoHints), the tab texts, the mode options, and the approved new texts
// (research/profits-revamp/review/labels.md).

/** Today's `title` texts of the settings and filters. */
export const HELP = {
  tax: "Taken from every sale (instant sells and filled sell offers); buying is tax-free. 1.25 % base, 1.125 % / 1 % with Bazaar Flipper I / II.",
  mayor: "The current mayor quadruples Bazaar tax. Tax is charged when you claim the coins, so you can also wait until the next mayor before claiming sales.",
  effective: "The tax every profit on this page uses",
  share: "How much of the hourly Bazaar volume you expect to get, since other players trade too. Used for Realistic/h, Max/h and Profit/h.",
  minVolume: "Hide shards and fusions whose least traded shard sells fewer than this many per hour.",
  // Today: "(marked with *)"; the marker is the neutral "custom" pill now (D15, labels.md L18).
  overrides:
    "On: the prices you set on the Shards page replace Bazaar prices when buying (marked “custom”); selling always uses live Bazaar prices. Off: live Bazaar prices only.",
  maxSpread:
    "Hide rows where a shard's spread is more than this share of its buy price (Worst spread column). Huge spreads usually mean an empty, lowball or manipulated order book, so the listed price won't hold. 0 shows everything.",
  onlyProfitable: "Hide trades that lose coins",
  importInventory: "Import your shards from your Hypixel profile, or add them by hand",
  manageInventory: "Re-import your profile, or edit your shards by hand",
  summary: "Bazaar tax, market share, min. volume and price overrides",
  bestPathNow: "The best path's Profit/h beats the best single fusion's Profit/h. Both are at the best Bazaar price; the Real columns walk the order book.",
} as const;

/** Each table's texts: today's label, search placeholder, description (an InfoHint now) and empty text. */
export const TAB_TEXT: Record<TableId, { label: string; search: string; help: string; empty: string }> = {
  farming: {
    label: "Farming",
    search: "Search shards...",
    empty: "No shards found.",
    help: "Shards you can hunt directly, with your rate from the calculator settings. Realistic/h only counts what the Bazaar takes at your market share; Real/h also prices it from the order book.",
  },
  fusions: {
    label: "Fusions",
    search: "Search input or result...",
    empty: "No fusions found.",
    help: "Buy the inputs, fuse, sell the result. Profit is per fusion after tax; Max/h is how many fusions the Bazaar volume allows at your market share. The Real columns price an hour's worth from the order book.",
  },
  chains: {
    label: "Best path",
    search: "Search result or material...",
    // Fusion chains is no longer a tab (Fusions → Best path): its empty text is the Fusions one (labels.md L71).
    empty: "No fusions found.",
    help: `Multi-step fusions: buy the raw shards, fuse up the cheapest way (inputs may be fused themselves), sell the result. The same solver as the calculator, with your "Buy inputs via" prices as costs. Open a row to see the tree and the shopping list for ${CHAIN_BATCH_SIZE} shards.`,
  },
  flips: {
    label: "Flips",
    search: "Search shards...",
    empty: "No flips found.",
    help: "Buy with a buy order at the highest buy order, sell with a sell offer at the cheapest sell offer. Profit is per shard after tax. Flips always use live order book prices, never your price overrides.",
  },
  farmFusions: {
    label: "Fuse your farm",
    search: "Search input or result...",
    empty: "No fusions found.",
    help: "Fuse the shards you farm (right, marked with a pickaxe) instead of selling them, with the input you buy (left). Gain compares it with selling the farmed shards; Fusions/h is limited by your farming rate and the market.",
  },
  inventory: {
    label: "Inventory",
    search: "Search shards...",
    empty: "No shards to show.",
    help: "The shards in your inventory, imported here or on the Calculator page. Value uses the sale price; Real value is what selling the whole stack at once actually brings, from the order book.",
  },
};

/** The five tabs (today's names; Fusion chains lives inside Fusions as "Best path"). */
export const TAB_LABELS: Record<PageTab, string> = {
  farming: "Farming",
  fusions: "Fusions",
  flips: "Flips",
  farmFusions: "Fuse your farm",
  inventory: "Inventory",
};

/** A table's name (the table's accessible name, the Columns menu title). */
export const tableLabel = (table: TableId): string =>
  table === "chains" ? "Fusions · Best path" : table === "fusions" ? "Fusions · One fusion" : TAB_LABELS[table];

export const BUY_OPTIONS = [
  { value: "instant" as const, label: "Instant buy" },
  { value: "order" as const, label: "Buy order" },
];
export const SELL_OPTIONS = [
  { value: "instant" as const, label: "Instant sell" },
  { value: "offer" as const, label: "Sell offer" },
];

/** Fusions' "One fusion | Best path" (labels.md L2–L3). */
export const VIEW_OPTIONS = [
  { value: "one" as const, label: "One fusion", title: "Buy both inputs, fuse once, sell the result: one row per recipe" },
  {
    value: "path" as const,
    label: "Best path",
    title: "The cheapest way to make each shard, inputs fused first where that is cheaper: one row per result",
  },
];

/** "1.25", "1.125", "10": a setting's number without trailing zeros. */
export const plainNumber = (value: number) => String(+value.toFixed(3));

/** "Instant buy → Instant sell" (the phone's Market button). */
export const modeText = (settings: Pick<ProfitSettings, "buyMode" | "sellMode">) =>
  `${BUY_OPTIONS.find((o) => o.value === settings.buyMode)?.label ?? ""} → ${SELL_OPTIONS.find((o) => o.value === settings.sellMode)?.label ?? ""}`;

/** "1 custom price" / "3 custom prices" (the player's price overrides in use, labels.md L39). */
export const customPricesText = (count: number) => `${count} custom ${count === 1 ? "price" : "prices"}`;

/** "1 step" / "3 steps". */
export const stepsText = (depth: number) => `${depth} ${depth === 1 ? "step" : "steps"}`;

/** "A", "A and B", "A, B and C". */
export const andList = (items: readonly string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The sort "Best path now" ranks paths by (gate 2: Profit/h)… */
export const PATH_SORT = { column: "profitPerHour", direction: "desc" as const };
/** …and the One fusion row it is compared with: Profit/h too (top of the book, like the path; review round 1, P1-2). */
export const FUSION_PROFIT_SORT = { column: "profitPerHour", direction: "desc" as const };

/** A table's model, typed loosely (the shell only needs its filters). */
export const modelOf = (table: TableId) =>
  TABLE_MODELS[table] as unknown as {
    profitOf?: (row: AnyRow) => number;
    spreadOf?: (row: AnyRow) => number;
    ignoreMinVolume?: boolean;
    rowKey: (row: AnyRow) => string;
  };

export interface FilterValues {
  query: string;
  onlyProfitable: boolean;
  maxSpreadPercent: number;
  minVolume: number;
}

/** The page-wide filters (Max spread, Min. volume) that apply to `table`, with their values. */
export const globalFilters = (table: TableId, { maxSpreadPercent, minVolume }: Pick<FilterValues, "maxSpreadPercent" | "minVolume">): string[] => {
  const model = modelOf(table);
  const list: string[] = [];
  if (model.spreadOf && maxSpreadPercent > 0) list.push(`Max spread ${plainNumber(maxSpreadPercent)} %`);
  if (!model.ignoreMinVolume && minVolume > 0) list.push(`Min. volume ${plainNumber(minVolume)}/h`);
  return list;
};

/** The table's own filters (search, Only profitable) are on: Clear filters has something to clear. */
export const viewFiltersOn = (table: TableId, { query, onlyProfitable }: Pick<FilterValues, "query" | "onlyProfitable">) =>
  query.trim() !== "" || (modelOf(table).profitOf !== undefined && onlyProfitable);

/** The filters that hide rows in `table` right now, in words (the empty state names them). */
export const activeFilters = (table: TableId, filters: FilterValues): string[] => {
  const list: string[] = [];
  if (filters.query.trim()) list.push(`search “${filters.query.trim()}”`);
  if (modelOf(table).profitOf && filters.onlyProfitable) list.push("Only profitable");
  return [...list, ...globalFilters(table, filters)];
};

/** Which of the player's filters would hide `row` (a focused or linked row shown anyway). */
export const filtersHiding = (table: TableId, row: AnyRow, { onlyProfitable, maxSpreadPercent, minVolume }: Omit<FilterValues, "query">): string[] => {
  const model = modelOf(table);
  const list: string[] = [];
  if (model.profitOf && onlyProfitable && model.profitOf(row) <= 0) list.push("Only profitable");
  if (model.spreadOf && maxSpreadPercent > 0 && model.spreadOf(row) > maxSpreadPercent / 100) list.push("Max spread");
  if (!model.ignoreMinVolume && minVolume > 0 && row.volume < minVolume) list.push("Min. volume");
  return list;
};

/** "Shown although Only profitable and Max spread hide it" (labels.md L68); empty when nothing would hide the row(s). */
export const focusNoteText = (hiding: readonly string[], many: boolean) =>
  hiding.length === 0 ? "" : `Shown although ${andList(hiding)} ${hiding.length === 1 ? "hides" : "hide"} ${many ? "some of them" : "it"}`;

/** "1,234 of 5,678 rows hidden by the filters" (+ the page-wide filters, labels.md L27–L28). */
export const hiddenRowsText = (
  hidden: number,
  total: number,
  { short, globals, canClear }: { short: boolean; globals: readonly string[]; canClear: boolean },
) => {
  const named = globals.length === 0 ? "" : !canClear ? `: ${globals.join(", ")}` : short ? "" : ` (including ${globals.join(", ")})`;
  return `${hidden.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${short ? "hidden" : "rows hidden by the filters"}${named}`;
};

/** "All 1,234 rows are hidden by the filters: search “x”, Only profitable." (labels.md L59). */
export const filteredEmptyText = (total: number, filters: readonly string[]) =>
  `All ${total.toLocaleString("en-US")} rows are hidden by the filters${filters.length > 0 ? `: ${filters.join(", ")}` : ""}.`;
