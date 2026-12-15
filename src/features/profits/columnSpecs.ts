import { CHAIN_BATCH_SIZE } from "../../services/chainProfit";
import type { TableId } from "../../components/profit/profitSettings";
import { TABLE_MODELS } from "../../components/profit/tableModels";
import type { DataColumnInfo } from "../../components/ui/dataTableRules";

// Every Profits table's columns without their cells (React-free, unit-tested in columns.test.ts): ids, today's labels and
// help texts word for word (components/profit/tables.tsx; owner, P6.4 gate 3: labels unchanged, help now in "(?)" hints),
// alignment and which columns the Columns menu can't hide. columns.tsx adds each column's cells by id; a column sorts
// iff its id has a key in the table's `sortKeys` (tableModels.ts), so the head and the worker can't disagree.

export interface ColumnSpec {
  readonly id: string;
  readonly label: string;
  readonly help?: string;
  /** Names and text: "left"; numbers default to "right". */
  readonly align?: "left";
  /** Name columns (shard, result, inputs): always shown, as today's `alwaysVisible`. */
  readonly locked?: true;
}

const TEN_PERCENT_OFFER = 'The in-game "10% of spread" sell offer: the cheapest sell offer minus a tenth of the spread';
const WORST_SPREAD =
  "Widest spread (as a share of the buy order) among the shards this row prices. A huge spread usually means a near-empty or lowball order book, where the listed price won't hold.";
const VALUE = "What the result of one fusion sells for, after tax";
const MARGIN = "Profit as a share of the cost";
const SALE_PRICE = "Sale price per shard, before tax";
const SELL_SIDE_VOLUME = "Shards the Bazaar takes per hour on your selling side (7-day average)";
const SPREAD = "Cheapest sell offer minus highest buy order";

const shard = { id: "name", label: "Shard", align: "left", locked: true } as const;
const result = { id: "output", label: "Result", align: "left", locked: true } as const;

const FARMING = [
  shard,
  { id: "rate", label: "Rate/h", help: "Shards you hunt per hour" },
  { id: "price", label: "Price", help: SALE_PRICE },
  { id: "volume", label: "Volume/h", help: SELL_SIDE_VOLUME },
  { id: "spread", label: "Spread", help: SPREAD },
  { id: "spreadPercent", label: "Spread %", help: "Spread as a share of the highest buy order" },
  { id: "tenPercentOffer", label: "10% offer", help: TEN_PERCENT_OFFER },
  { id: "realisticCoinsPerHour", label: "Realistic/h", help: "Coins/h, selling at most your market share of the volume" },
  { id: "realPrice", label: "Real price", help: "Average sale price when selling an hour's worth at once, from the order book (instant sell only)" },
  { id: "realCoinsPerHour", label: "Real/h", help: "Realistic/h at the real price, and at most what the order book holds" },
  {
    id: "coinsPerHour",
    label: "Max coins/h",
    help: "Rate × price after tax if the Bazaar bought everything you farm. Ignores market volume, so it's an upper bound.",
  },
  { id: "competitors", label: "Competition", help: "Sell offers already listed: the players you compete with when selling" },
  {
    id: "sellHours",
    label: "Sell time",
    help: "Time to sell an hour's worth: instant when selling instantly, else how long your sell offer waits behind the ones at the best price, then yours at your market share of the volume",
  },
] as const satisfies readonly ColumnSpec[];

const FUSIONS = [
  result,
  { id: "inputs", label: "Inputs", align: "left", locked: true },
  { id: "cost", label: "Cost", help: "Coins to buy the inputs of one fusion" },
  { id: "revenue", label: "Value", help: VALUE },
  { id: "profit", label: "Profit", help: "Value minus cost, per fusion" },
  { id: "margin", label: "Margin", help: MARGIN },
  { id: "volume", label: "Volume/h", help: "Hourly Bazaar volume of the least traded shard in this fusion" },
  { id: "fusionsPerHour", label: "Max/h", help: "Fusions per hour the market allows at your market share" },
  { id: "profitPerHour", label: "Profit/h", help: "Profit × Max/h" },
  {
    id: "realProfit",
    label: "Real profit",
    help: "Profit per fusion when an hour's worth is bought and sold at once, at order book prices (instant trades only)",
  },
  { id: "realFusionsPerHour", label: "Real max/h", help: "Max/h, also limited by how much the order books hold" },
  { id: "realProfitPerHour", label: "Real profit/h", help: "Real profit × Real max/h" },
  {
    id: "instantProfit",
    label: "Instant",
    help: "Profit per fusion buying the inputs instantly and selling the result instantly, whatever the Buy/Sell settings above",
  },
  {
    id: "patientProfit",
    label: "Patient",
    help: "Profit per fusion with a buy order for the inputs and a sell offer for the result (slower, usually better), whatever the Buy/Sell settings above",
  },
  { id: "maxSpread", label: "Worst spread", help: WORST_SPREAD },
  {
    id: "fillHours",
    label: "Fill time",
    help: "Time until an hour's worth of orders fills, waiting behind the orders at the best price, then yours at your market share of the volume: the slowest of buying the inputs and selling the result. Instant trades don't wait.",
  },
] as const satisfies readonly ColumnSpec[];

const CHAINS = [
  result,
  // Hideable, as today (its inputsColumn had alwaysVisible false).
  { id: "recipe", label: "Last fusion", align: "left", help: "The final fusion of the cheapest path; open the row to see the whole tree" },
  { id: "depth", label: "Steps", help: "Fusion steps on the longest branch: 1 means both inputs are bought, more means some are fused first" },
  {
    id: "costPerShard",
    label: "Cost/shard",
    help: "Coins per shard made the cheapest way: buying raw shards (Instant buy or Buy order, as set above) and fusing up",
  },
  { id: "price", label: "Sells for", help: SALE_PRICE },
  { id: "profit", label: "Profit/shard", help: "Sale price after tax minus cost, per shard" },
  { id: "margin", label: "Margin", help: MARGIN },
  {
    id: "batchProfit",
    label: `Profit ×${CHAIN_BATCH_SIZE}`,
    help: `Profit from buying the shopping list for ${CHAIN_BATCH_SIZE} and selling the batch, after tax (whole fusions; leftover intermediate shards not counted)`,
  },
  { id: "fusionsPerBatch", label: "Fusions", help: `Fusions for a batch of ${CHAIN_BATCH_SIZE}, counting every step` },
  { id: "volume", label: "Volume/h", help: "Hourly Bazaar volume of the least traded shard in this chain (result and materials)" },
  {
    id: "shardsPerHour",
    label: "Max/h",
    help: "Shards of the result per hour the market allows at your market share: selling it and buying every material",
  },
  { id: "profitPerHour", label: "Profit/h", help: "Profit/shard × Max/h" },
  { id: "maxSpread", label: "Worst spread", help: WORST_SPREAD },
  {
    id: "fillHours",
    label: "Fill time",
    help: "Time until an hour's worth of orders fills, waiting behind the orders at the best price, then yours at your market share of the volume: the slowest of buying the materials and selling the result. Instant trades don't wait.",
  },
] as const satisfies readonly ColumnSpec[];

const FLIPS = [
  shard,
  { id: "buyOrder", label: "Buy at", help: "Highest buy order: where your buy order goes" },
  { id: "sellOffer", label: "Sell at", help: "Cheapest sell offer: where your sell offer goes" },
  { id: "spread", label: "Spread", help: "Sell at minus buy at" },
  { id: "spreadPercent", label: "Spread %", help: "Spread as a share of the buy price" },
  { id: "profit", label: "Profit", help: "Per shard: sell price after tax minus buy price" },
  {
    id: "volume",
    label: "Volume/h",
    help: "Shards per hour on the slower side: buy orders fill with instant sells, sell offers with instant buys (7-day average)",
  },
  { id: "flipsPerHour", label: "Max/h", help: "Shards per hour you can flip at your market share" },
  { id: "profitPerHour", label: "Profit/h", help: "Profit × Max/h" },
  { id: "tenPercentOffer", label: "10% offer", help: `${TEN_PERCENT_OFFER}. Undercuts the others, so it fills sooner.` },
  { id: "tenPercentProfit", label: "Profit 10%", help: 'Profit per shard when selling with the "10% of spread" offer, after tax' },
  { id: "tenPercentProfitPerHour", label: "Profit/h 10%", help: "Profit 10% × Max/h" },
  { id: "buyOrderCount", label: "Buy orders", help: "Buy orders already listed: who you compete with when buying" },
  { id: "sellOfferCount", label: "Sell offers", help: "Sell offers already listed: who you compete with when selling" },
  {
    id: "fillHours",
    label: "Fill time",
    help: "Time for an hour's worth to go through both queues at the best prices: first your buy order, then your sell offer, each waiting behind the orders at the best price, then yours at your market share of the volume",
  },
] as const satisfies readonly ColumnSpec[];

const FARM_FUSIONS = [
  result,
  {
    id: "inputs",
    label: "Inputs",
    align: "left",
    locked: true,
    help: "Left: the input you buy. Right: the input you farm (pickaxe). When both inputs are the shard you farm, nothing is bought.",
  },
  { id: "farmRate", label: "Farm/h", help: "Your farming rate of the marked shard" },
  { id: "sellValue", label: "Sell value", help: "What the farmed shards of one fusion would sell for instead, after tax" },
  { id: "boughtCost", label: "Buy cost", help: "Coins to buy the other input of one fusion" },
  { id: "revenue", label: "Value", help: VALUE },
  { id: "gain", label: "Gain", help: "Per fusion: value minus sell value minus buy cost. Positive means fusing beats selling the farmed shards." },
  { id: "volume", label: "Volume/h", help: "Hourly Bazaar volume of the least traded of the bought input and the result" },
  { id: "fusionsPerHour", label: "Fusions/h", help: "Limited by your farming rate and by the market for the bought input and the result" },
  { id: "gainPerHour", label: "Gain/h", help: "Gain × Fusions/h: extra coins per hour compared with selling what you farm" },
  { id: "maxSpread", label: "Worst spread", help: WORST_SPREAD },
] as const satisfies readonly ColumnSpec[];

const INVENTORY = [
  shard,
  { id: "owned", label: "Owned", help: "How many of this shard you have" },
  { id: "price", label: "Price", help: SALE_PRICE },
  { id: "value", label: "Value", help: "Owned × price, after tax: what your stack is worth at that price" },
  { id: "realPrice", label: "Real price", help: "Average price when selling the whole stack at once, from the order book (instant sell only)" },
  { id: "realValue", label: "Real value", help: "What selling the whole stack at once brings, after tax; at most what the order book holds" },
  { id: "volume", label: "Volume/h", help: SELL_SIDE_VOLUME },
  { id: "spread", label: "Spread", help: SPREAD },
  { id: "tenPercentOffer", label: "10% offer", help: TEN_PERCENT_OFFER },
  { id: "competitors", label: "Competition", help: "Sell offers already listed: who you compete with when selling" },
  {
    id: "sellHours",
    label: "Sell time",
    help: "Time to sell the whole stack: instant when selling instantly, else how long your sell offer waits behind the ones at the best price, then yours at your market share of the volume",
  },
] as const satisfies readonly ColumnSpec[];

/** Every table's columns, in today's order (order.ts sorts them for the page; a saved order wins). */
export const COLUMN_SPECS = {
  farming: FARMING,
  fusions: FUSIONS,
  chains: CHAINS,
  flips: FLIPS,
  farmFusions: FARM_FUSIONS,
  inventory: INVENTORY,
} as const satisfies Record<TableId, readonly ColumnSpec[]>;

/** A table's column ids (columns.tsx gives each one its cells; the compiler checks none is missing). */
export type ColumnId<T extends TableId> = (typeof COLUMN_SPECS)[T][number]["id"];

/** The columns that name a row (shard, result, inputs, last fusion): an opened row says them in its first line. */
export const NAME_COLUMNS: Record<TableId, readonly string[]> = {
  farming: ["name"],
  fusions: ["output", "inputs"],
  chains: ["output", "recipe"],
  flips: ["name"],
  farmFusions: ["output", "inputs"],
  inventory: ["name"],
};

/** A table's columns as the head and the menus need them: `sortable` from the table's model. */
export const columnInfo = (table: TableId): DataColumnInfo[] => {
  const sortKeys = TABLE_MODELS[table].sortKeys;
  const specs: readonly ColumnSpec[] = COLUMN_SPECS[table];
  return specs.map((spec) => ({ ...spec, sortable: Object.hasOwn(sortKeys, spec.id) }));
};
