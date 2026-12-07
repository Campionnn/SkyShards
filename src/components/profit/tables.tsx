import { createElement, type ReactNode } from "react";
import { Backpack, GitFork, Hammer, Pickaxe, Repeat, Sprout } from "lucide-react";
import { CHAIN_BATCH_SIZE, type ChainRow, type FarmFusionRow, type FarmingRow, type FlipRow, type FusionRow, type InventoryRow } from "../../services";
import { formatLargeNumber, formatQuantity } from "../../utilities";
import type { Data } from "../../types/types";
import { ChainDetails } from "./ChainDetails";
import { BoughtInput, FarmedInput, FillTime, Price, ShardName, SpreadValue } from "./controls";
import { coinClass } from "./styles";
import { chainModel, farmFusionModel, farmingModel, flipModel, fusionModel, inventoryModel, type TableModel } from "./tableModels";
import type { ColumnDef, Loaded, OpenBook, TableConfig } from "./types";

/* The Profits tabs: their columns and texts, on top of their data side in tableModels.ts. */

// ─── Column builders ───

/** A tab's columns with each one's sort key from its model; a column without one can't be sorted. */
const sortedBy =
  <R,>(model: TableModel<R>, columns: (loaded: Loaded, openBook: OpenBook) => ColumnDef<R>[]) =>
  (loaded: Loaded, openBook: OpenBook): ColumnDef<R>[] =>
    columns(loaded, openBook).map((column) => {
      const sortKey = model.sortKeys[column.id];
      return sortKey ? { ...column, sortValue: (row: R) => sortKey(row, loaded.data) } : column;
    });

/** How a number column shows its value. */
const show = {
  coins: (value: number) => <span className="text-slate-300">{formatLargeNumber(value)}</span>,
  volume: (value: number) => <span className="text-slate-400">{formatLargeNumber(value)}</span>,
  quantity: (value: number) => <span className="text-slate-300">{formatQuantity(value)}</span>,
  count: (value: number) => <span className="text-slate-300">{value}</span>,
  /** Green when positive, red when negative. */
  signed: (value: number) => <span className={coinClass(value)}>{formatLargeNumber(value)}</span>,
  signedBold: (value: number) => <span className={`font-medium ${coinClass(value)}`}>{formatLargeNumber(value)}</span>,
  /** The column a table is sorted by by default. */
  best: (value: number) => <span className="font-medium text-green-400">{formatLargeNumber(value)}</span>,
};

const dash = <span className="text-slate-500">–</span>;

/** A number column: `value` is what's shown (its sort key is in the tab's model). */
const numberColumn = <R,>(id: string, label: string, title: string, value: (row: R) => number, render = show.coins): ColumnDef<R> => ({
  id,
  label,
  title,
  render: (row) => render(value(row)),
});

/** A coins column that marks values coming from the user's price overrides. */
const priceColumn = <R,>(id: string, label: string, title: string, value: (row: R) => number, overridden: (row: R) => boolean): ColumnDef<R> => ({
  id,
  label,
  title,
  render: (row) => (
    <span className="text-slate-300">
      <Price value={value(row)} overridden={overridden(row)} />
    </span>
  ),
});

/** A fill-time column; "never" sorts last. */
const hoursColumn = <R,>(id: string, label: string, title: string, value: (row: R) => number): ColumnDef<R> => ({
  id,
  label,
  title,
  render: (row) => <FillTime hours={value(row)} />,
});

/** The shard a row is about (Farming, Flips, Inventory). */
const shardColumn = <R extends { shardId: string }>(data: Data, openBook: OpenBook): ColumnDef<R> => ({
  id: "name",
  label: "Shard",
  align: "left",
  alwaysVisible: true,
  render: (row) => <ShardName data={data} shardId={row.shardId} onOpenBook={openBook} />,
});

/** The result of a fusion (Fusions, Fuse your farm). */
const resultColumn = <R extends { outputId: string; outputQuantity: number }>(data: Data, openBook: OpenBook): ColumnDef<R> => ({
  id: "output",
  label: "Result",
  align: "left",
  alwaysVisible: true,
  render: (row) => <ShardName data={data} shardId={row.outputId} amount={row.outputQuantity} onOpenBook={openBook} />,
});

const TEN_PERCENT_OFFER = 'The in-game "10% of spread" sell offer: the cheapest sell offer minus a tenth of the spread';

/** Widest spread among the shards a row prices: high means one of them has a thin or lowball book. */
const worstSpreadColumn = <R extends { maxSpread: number }>(): ColumnDef<R> => ({
  id: "maxSpread",
  label: "Worst spread",
  title:
    "Widest spread (as a share of the buy order) among the shards this row prices. A huge spread usually means a near-empty or lowball order book, where the listed price won't hold.",
  render: (row) =>
    Number.isFinite(row.maxSpread) ? (
      <span className={row.maxSpread > 1 ? "text-amber-300" : "text-slate-300"}>{(row.maxSpread * 100).toFixed(0)}%</span>
    ) : (
      <span className="text-amber-300" title="One side of an order book is empty">
        empty
      </span>
    ),
});

/** A profit that may be missing (no price on one side), green/red when present. */
const optionalProfitColumn = <R,>(id: string, label: string, title: string, value: (row: R) => number | null): ColumnDef<R> => ({
  id,
  label,
  title,
  render: (row) => {
    const profit = value(row);
    return profit === null ? dash : show.signed(profit);
  },
});

/** Spread, Spread % and 10% offer of a row's order book (Farming, Inventory). */
const spreadColumns = <R extends { spread: FarmingRow["spread"] }>(withPercent: boolean): ColumnDef<R>[] => [
  {
    id: "spread",
    label: "Spread",
    title: "Cheapest sell offer minus highest buy order",
    render: (row) => <SpreadValue spread={row.spread} />,
  },
  ...(withPercent
    ? [
        {
          id: "spreadPercent",
          label: "Spread %",
          title: "Spread as a share of the highest buy order",
          render: (row: R) => <SpreadValue spread={row.spread} percent />,
        },
      ]
    : []),
  {
    id: "tenPercentOffer",
    label: "10% offer",
    title: TEN_PERCENT_OFFER,
    render: (row) => (row.spread ? show.coins(row.spread.tenPercentOffer) : dash),
  },
];

const plus = <span className="text-slate-500">+</span>;

/**
 * The two inputs of a fusion, "left + right", in one column. Each side is its own table cell
 * (see ColumnDef.cells), so the "+" lines up in every row whatever the shard names are.
 */
const inputsColumn = <R,>(
  id: string,
  label: string,
  title: string | undefined,
  left: (row: R) => ReactNode,
  right: (row: R) => ReactNode,
  alwaysVisible = true,
): ColumnDef<R> => ({
  id,
  label,
  title,
  align: "left",
  alwaysVisible,
  cells: [
    left,
    (row) => (
      <span className="inline-flex items-center gap-2">
        {plus}
        {right(row)}
      </span>
    ),
  ],
  render: (row) => (
    <span className="inline-flex items-center gap-2">
      {left(row)}
      {plus}
      {right(row)}
    </span>
  ),
});

// ─── Farming ───

// Sale prices are always live Bazaar prices (price overrides only apply to buying), so only cost
// columns can carry the override marker.
const farmingColumns = ({ data }: Loaded, openBook: OpenBook): ColumnDef<FarmingRow>[] => {
  /**
   * A coins/h column. Where farming itself costs coins (Kraken: a Kuudra key per run) the value
   * is after that cost, says so on hover, and can be negative, so it is shown as a signed amount.
   */
  const coinsColumn = (id: string, label: string, title: string, value: (row: FarmingRow) => number, render = show.coins): ColumnDef<FarmingRow> => ({
    ...numberColumn(id, label, title, value, render),
    render: (row) =>
      row.farmCost > 0 ? (
        <span title={`after Kuudra key cost (${formatLargeNumber(row.farmCost)} per shard)`}>{show.signed(value(row))}</span>
      ) : (
        render(value(row))
      ),
  });
  return [
    shardColumn(data, openBook),
    numberColumn("rate", "Rate/h", "Shards you hunt per hour", (row) => row.rate, show.quantity),
    numberColumn("price", "Price", "Sale price per shard, before tax", (row) => row.price),
    numberColumn("volume", "Volume/h", "Shards the Bazaar takes per hour on your selling side (7-day average)", (row) => row.volume, show.volume),
    ...spreadColumns<FarmingRow>(true),
    coinsColumn("realisticCoinsPerHour", "Realistic/h", "Coins/h, selling at most your market share of the volume", (row) => row.realisticCoinsPerHour),
    numberColumn(
      "realPrice",
      "Real price",
      "Average sale price when selling an hour's worth at once, from the order book (instant sell only)",
      (row) => row.realPrice,
    ),
    coinsColumn("realCoinsPerHour", "Real/h", "Realistic/h at the real price, and at most what the order book holds", (row) => row.realCoinsPerHour, show.best),
    coinsColumn(
      "coinsPerHour",
      "Max coins/h",
      "Rate × price after tax if the Bazaar bought everything you farm. Ignores market volume, so it's an upper bound.",
      (row) => row.coinsPerHour,
    ),
    numberColumn("competitors", "Competition", "Sell offers already listed: the players you compete with when selling", (row) => row.competitors, show.count),
    hoursColumn(
      "sellHours",
      "Sell time",
      "Time to sell an hour's worth: instant when selling instantly, else how long your sell offer waits behind the ones at the best price, then yours at your market share of the volume",
      (row) => row.sellHours,
    ),
  ];
};

export const farmingTable: TableConfig<FarmingRow> = {
  ...farmingModel,
  label: "Farming",
  icon: Pickaxe,
  description:
    "Shards you can hunt directly, with your rate from the calculator settings. Realistic/h only counts what the Bazaar takes at your market share; Real/h also prices it from the order book.",
  columns: sortedBy(farmingModel, farmingColumns),
  searchPlaceholder: "Search shards...",
  emptyText: "No shards found.",
};

// ─── Fusions ───

const fusionColumns = ({ data, buyOverrides }: Loaded, openBook: OpenBook): ColumnDef<FusionRow>[] => {
  const inputsOverridden = (row: FusionRow) => buyOverrides.has(row.inputs[0]) || buyOverrides.has(row.inputs[1]);
  return [
    inputsColumn<FusionRow>(
      "inputs",
      "Inputs",
      undefined,
      (row) => <ShardName data={data} shardId={row.inputs[0]} amount={row.inputAmounts[0]} onOpenBook={openBook} />,
      (row) => <ShardName data={data} shardId={row.inputs[1]} amount={row.inputAmounts[1]} onOpenBook={openBook} />,
    ),
    resultColumn(data, openBook),
    priceColumn("cost", "Cost", "Coins to buy the inputs of one fusion", (row) => row.cost, inputsOverridden),
    numberColumn("revenue", "Value", "What the result of one fusion sells for, after tax", (row) => row.revenue),
    {
      id: "profit",
      label: "Profit",
      title: "Value minus cost, per fusion",
      render: (row) => {
        const overridden = inputsOverridden(row);
        return (
          <span className={`font-medium ${overridden ? "text-amber-300" : coinClass(row.profit)}`} title={overridden ? "Uses your price overrides" : undefined}>
            {formatLargeNumber(row.profit)}
            {overridden && "*"}
          </span>
        );
      },
    },
    {
      id: "margin",
      label: "Margin",
      title: "Profit as a share of the cost",
      render: (row) => <span className={coinClass(row.margin)}>{(row.margin * 100).toFixed(1)}%</span>,
    },
    numberColumn("volume", "Volume/h", "Hourly Bazaar volume of the least traded shard in this fusion", (row) => row.volume, show.volume),
    numberColumn("fusionsPerHour", "Max/h", "Fusions per hour the market allows at your market share", (row) => row.fusionsPerHour, show.quantity),
    numberColumn("profitPerHour", "Profit/h", "Profit × Max/h", (row) => row.profitPerHour),
    numberColumn(
      "realProfit",
      "Real profit",
      "Profit per fusion when an hour's worth is bought and sold at once, at order book prices (instant trades only)",
      (row) => row.realProfit,
      show.signed,
    ),
    numberColumn("realFusionsPerHour", "Real max/h", "Max/h, also limited by how much the order books hold", (row) => row.realFusionsPerHour, show.quantity),
    numberColumn("realProfitPerHour", "Real profit/h", "Real profit × Real max/h", (row) => row.realProfitPerHour, show.best),
    optionalProfitColumn(
      "instantProfit",
      "Instant",
      "Profit per fusion buying the inputs instantly and selling the result instantly, whatever the Buy/Sell settings above",
      (row) => row.instantProfit,
    ),
    optionalProfitColumn(
      "patientProfit",
      "Patient",
      "Profit per fusion with a buy order for the inputs and a sell offer for the result (slower, usually better), whatever the Buy/Sell settings above",
      (row) => row.patientProfit,
    ),
    worstSpreadColumn<FusionRow>(),
    hoursColumn(
      "fillHours",
      "Fill time",
      "Time until an hour's worth of orders fills, waiting behind the orders at the best price, then yours at your market share of the volume: the slowest of buying the inputs and selling the result. Instant trades don't wait.",
      (row) => row.fillHours,
    ),
  ];
};

export const fusionTable: TableConfig<FusionRow> = {
  ...fusionModel,
  label: "Fusions",
  icon: Hammer,
  description:
    "Buy the inputs, fuse, sell the result. Profit is per fusion after tax; Max/h is how many fusions the Bazaar volume allows at your market share. The Real columns price an hour's worth from the order book.",
  columns: sortedBy(fusionModel, fusionColumns),
  searchPlaceholder: "Search input or result...",
  emptyText: "No fusions found.",
};

// ─── Fusion chains ───

const chainColumns = ({ data, buyOverrides }: Loaded, openBook: OpenBook): ColumnDef<ChainRow>[] => [
  resultColumn(data, openBook),
  inputsColumn<ChainRow>(
    "recipe",
    "Last fusion",
    "The final fusion of the cheapest path; open the row to see the whole tree",
    (row) => <ShardName data={data} shardId={row.recipe.inputs[0]} amount={data.shards[row.recipe.inputs[0]]?.fuse_amount} onOpenBook={openBook} />,
    (row) => <ShardName data={data} shardId={row.recipe.inputs[1]} amount={data.shards[row.recipe.inputs[1]]?.fuse_amount} onOpenBook={openBook} />,
    false,
  ),
  numberColumn(
    "depth",
    "Steps",
    "Fusion steps on the longest branch: 1 means both inputs are bought, more means some are fused first",
    (row) => row.depth,
    show.count,
  ),
  priceColumn(
    "costPerShard",
    "Cost/shard",
    "Coins per shard made the cheapest way: buying raw shards (Instant buy or Buy order, as set above) and fusing up",
    (row) => row.costPerShard,
    (row) => [...row.materials.keys()].some((id) => buyOverrides.has(id)),
  ),
  numberColumn("price", "Sells for", "Sale price per shard, before tax", (row) => row.price),
  {
    id: "profit",
    label: "Profit/shard",
    title: "Sale price after tax minus cost, per shard",
    render: (row) => (
      <span
        className={`font-medium ${row.usesOverride ? "text-amber-300" : coinClass(row.profit)}`}
        title={row.usesOverride ? "Uses your price overrides" : undefined}
      >
        {formatLargeNumber(row.profit)}
        {row.usesOverride && "*"}
      </span>
    ),
  },
  {
    id: "margin",
    label: "Margin",
    title: "Profit as a share of the cost",
    render: (row) => <span className={coinClass(row.margin)}>{(row.margin * 100).toFixed(1)}%</span>,
  },
  numberColumn(
    "batchProfit",
    `Profit ×${CHAIN_BATCH_SIZE}`,
    `Profit from buying the shopping list for ${CHAIN_BATCH_SIZE} and selling the batch, after tax (whole fusions; leftover intermediate shards not counted)`,
    (row) => row.batchProfit,
    show.best,
  ),
  numberColumn("fusionsPerBatch", "Fusions", `Fusions for a batch of ${CHAIN_BATCH_SIZE}, counting every step`, (row) => row.fusionsPerBatch, show.count),
  numberColumn("volume", "Volume/h", "Hourly Bazaar volume of the least traded shard in this chain (result and materials)", (row) => row.volume, show.volume),
  numberColumn(
    "shardsPerHour",
    "Max/h",
    "Shards of the result per hour the market allows at your market share: selling it and buying every material",
    (row) => row.shardsPerHour,
    show.quantity,
  ),
  numberColumn("profitPerHour", "Profit/h", "Profit/shard × Max/h", (row) => row.profitPerHour),
  worstSpreadColumn<ChainRow>(),
  hoursColumn(
    "fillHours",
    "Fill time",
    "Time until an hour's worth of orders fills, waiting behind the orders at the best price, then yours at your market share of the volume: the slowest of buying the materials and selling the result. Instant trades don't wait.",
    (row) => row.fillHours,
  ),
];

export const chainTable: TableConfig<ChainRow> = {
  ...chainModel,
  label: "Fusion chains",
  icon: GitFork,
  description: `Multi-step fusions: buy the raw shards, fuse up the cheapest way (inputs may be fused themselves), sell the result. The same solver as the calculator, with your "Buy inputs via" prices as costs. Open a row to see the tree and the shopping list for ${CHAIN_BATCH_SIZE} shards.`,
  columns: sortedBy(chainModel, chainColumns),
  searchPlaceholder: "Search result or material...",
  emptyText: "No fusion chains found.",
  details: (row, loaded, settings) => createElement(ChainDetails, { row, loaded, settings }),
};

// ─── Flips ───

const flipColumns = ({ data }: Loaded, openBook: OpenBook): ColumnDef<FlipRow>[] => [
  shardColumn(data, openBook),
  numberColumn("buyOrder", "Buy at", "Highest buy order: where your buy order goes", (row) => row.buyOrder),
  numberColumn("sellOffer", "Sell at", "Cheapest sell offer: where your sell offer goes", (row) => row.sellOffer),
  { id: "spread", label: "Spread", title: "Sell at minus buy at", render: (row) => <SpreadValue spread={row} /> },
  {
    id: "spreadPercent",
    label: "Spread %",
    title: "Spread as a share of the buy price",
    render: (row) => <SpreadValue spread={row} percent />,
  },
  numberColumn("profit", "Profit", "Per shard: sell price after tax minus buy price", (row) => row.profit, show.signedBold),
  numberColumn(
    "volume",
    "Volume/h",
    "Shards per hour on the slower side: buy orders fill with instant sells, sell offers with instant buys (7-day average)",
    (row) => row.volume,
    show.volume,
  ),
  numberColumn("flipsPerHour", "Max/h", "Shards per hour you can flip at your market share", (row) => row.flipsPerHour, show.quantity),
  numberColumn("profitPerHour", "Profit/h", "Profit × Max/h", (row) => row.profitPerHour, show.best),
  numberColumn("tenPercentOffer", "10% offer", `${TEN_PERCENT_OFFER}. Undercuts the others, so it fills sooner.`, (row) => row.tenPercentOffer),
  numberColumn(
    "tenPercentProfit",
    "Profit 10%",
    'Profit per shard when selling with the "10% of spread" offer, after tax',
    (row) => row.tenPercentProfit,
    show.signed,
  ),
  numberColumn("tenPercentProfitPerHour", "Profit/h 10%", "Profit 10% × Max/h", (row) => row.tenPercentProfitPerHour),
  numberColumn("buyOrderCount", "Buy orders", "Buy orders already listed: who you compete with when buying", (row) => row.buyOrderCount, show.count),
  numberColumn("sellOfferCount", "Sell offers", "Sell offers already listed: who you compete with when selling", (row) => row.sellOfferCount, show.count),
  hoursColumn(
    "fillHours",
    "Fill time",
    "Time for an hour's worth to go through both queues at the best prices: first your buy order, then your sell offer, each waiting behind the orders at the best price, then yours at your market share of the volume",
    (row) => row.fillHours,
  ),
];

export const flipTable: TableConfig<FlipRow> = {
  ...flipModel,
  label: "Flips",
  icon: Repeat,
  description:
    "Buy with a buy order at the highest buy order, sell with a sell offer at the cheapest sell offer. Profit is per shard after tax. Flips always use live order book prices, never your price overrides.",
  columns: sortedBy(flipModel, flipColumns),
  searchPlaceholder: "Search shards...",
  emptyText: "No flips found.",
};

// ─── Fuse your farm ───

const farmFusionColumns = ({ data }: Loaded, openBook: OpenBook): ColumnDef<FarmFusionRow>[] => [
  inputsColumn<FarmFusionRow>(
    "inputs",
    "Inputs",
    "Left: the input you buy. Right: the input you farm (pickaxe). When both inputs are the shard you farm, nothing is bought.",
    (row) => <BoughtInput data={data} row={row} openBook={openBook} />,
    (row) => <FarmedInput data={data} row={row} openBook={openBook} />,
  ),
  resultColumn(data, openBook),
  numberColumn("farmRate", "Farm/h", "Your farming rate of the marked shard", (row) => row.farmRate, show.quantity),
  numberColumn("sellValue", "Sell value", "What the farmed shards of one fusion would sell for instead, after tax", (row) => row.sellValue),
  numberColumn("boughtCost", "Buy cost", "Coins to buy the other input of one fusion", (row) => row.boughtCost),
  numberColumn("revenue", "Value", "What the result of one fusion sells for, after tax", (row) => row.revenue),
  numberColumn(
    "gain",
    "Gain",
    "Per fusion: value minus sell value minus buy cost. Positive means fusing beats selling the farmed shards.",
    (row) => row.gain,
    show.signedBold,
  ),
  numberColumn("volume", "Volume/h", "Hourly Bazaar volume of the least traded of the bought input and the result", (row) => row.volume, show.volume),
  numberColumn(
    "fusionsPerHour",
    "Fusions/h",
    "Limited by your farming rate and by the market for the bought input and the result",
    (row) => row.fusionsPerHour,
    show.quantity,
  ),
  numberColumn(
    "gainPerHour",
    "Gain/h",
    "Gain × Fusions/h: extra coins per hour compared with selling what you farm",
    (row) => row.gainPerHour,
    show.signedBold,
  ),
  worstSpreadColumn<FarmFusionRow>(),
];

export const farmFusionTable: TableConfig<FarmFusionRow> = {
  ...farmFusionModel,
  label: "Fuse your farm",
  icon: Sprout,
  description:
    "Fuse the shards you farm (right, marked with a pickaxe) instead of selling them, with the input you buy (left). Gain compares it with selling the farmed shards; Fusions/h is limited by your farming rate and the market.",
  columns: sortedBy(farmFusionModel, farmFusionColumns),
  searchPlaceholder: "Search input or result...",
  emptyText: "No fusions found.",
};

// ─── Inventory ───

const inventoryColumns = ({ data }: Loaded, openBook: OpenBook): ColumnDef<InventoryRow>[] => {
  /** A price, or a dash for shards that aren't on the Bazaar. */
  const optionalPrice = (value: (row: InventoryRow) => number | null, id: string, label: string, title: string): ColumnDef<InventoryRow> => ({
    id,
    label,
    title,
    render: (row) => {
      const price = value(row);
      return price === null ? dash : show.coins(price);
    },
  });
  return [
    shardColumn(data, openBook),
    numberColumn("owned", "Owned", "How many of this shard you have", (row) => row.owned, show.count),
    optionalPrice((row) => row.price, "price", "Price", "Sale price per shard, before tax"),
    numberColumn("value", "Value", "Owned × price, after tax: what your stack is worth at that price", (row) => row.value),
    optionalPrice(
      (row) => row.realPrice,
      "realPrice",
      "Real price",
      "Average price when selling the whole stack at once, from the order book (instant sell only)",
    ),
    numberColumn(
      "realValue",
      "Real value",
      "What selling the whole stack at once brings, after tax; at most what the order book holds",
      (row) => row.realValue,
      show.best,
    ),
    numberColumn("volume", "Volume/h", "Shards the Bazaar takes per hour on your selling side (7-day average)", (row) => row.volume, show.volume),
    ...spreadColumns<InventoryRow>(false),
    numberColumn("competitors", "Competition", "Sell offers already listed: who you compete with when selling", (row) => row.competitors, show.count),
    hoursColumn(
      "sellHours",
      "Sell time",
      "Time to sell the whole stack: instant when selling instantly, else how long your sell offer waits behind the ones at the best price, then yours at your market share of the volume",
      (row) => row.sellHours,
    ),
  ];
};

export const inventoryTable: TableConfig<InventoryRow> = {
  ...inventoryModel,
  label: "Inventory",
  icon: Backpack,
  description:
    "The shards in your inventory, imported here or on the Calculator page. Value uses the sale price; Real value is what selling the whole stack at once actually brings, from the order book.",
  columns: sortedBy(inventoryModel, inventoryColumns),
  searchPlaceholder: "Search shards...",
  emptyText: "No shards to show.",
  summary: (totals) =>
    totals.rows > 0 && (
      <p className="text-sm text-slate-300">
        {totals.owned.toLocaleString()} shards worth <span className="font-medium text-white">{formatLargeNumber(totals.value)}</span> coins at their price, or{" "}
        <span className="font-medium text-green-400">{formatLargeNumber(totals.realValue)}</span> when sold all at once (after tax).
      </p>
    ),
};

/** Every tab, in order. */
export const allTables = [farmingTable, fusionTable, chainTable, flipTable, farmFusionTable, inventoryTable] as const;
