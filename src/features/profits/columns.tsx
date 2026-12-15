import type { ReactNode } from "react";
import { cn, Pill } from "../../components/ui";
import type { TableId } from "../../components/profit/profitSettings";
import { formatHours } from "../../components/profit/tableState";
import type { Loaded } from "../../components/profit/types";
import type { ChainRow, FarmFusionRow, FarmingRow, FlipRow, FusionRow, InventoryRow, Spread } from "../../services";
import { formatLargeNumber, formatQuantity } from "../../utilities";
import { Dash, ShardCell } from "./cells";
import { columnInfo, type ColumnId } from "./columnSpecs";
import type { AnyRow, ProfitColumn } from "./context";

// Every Profits table's columns on the kit (P6.4, the approved mockup's columns): today's labels and help texts word for
// word (columnSpecs.ts), the approved look: values neutral, only the headline column (each view's default sort) semibold
// and green, losses red everywhere, fill / sell times over 2 h and spreads over 100 % in warn, "instant" muted, price
// overrides as a neutral "custom" pill (D15: was an amber "*", same tooltips), Kraken's coins/h after the Kuudra key cost
// with today's tooltip (B5).

type OpenBook = (shardId: string) => void;

const dash = <Dash />;

const show = {
  coins: (value: number) => <span className="text-fg-body">{formatLargeNumber(value)}</span>,
  quantity: (value: number) => <span className="text-fg-body">{formatQuantity(value)}</span>,
  count: (value: number) => <span className="text-fg-body">{value}</span>,
  /** Profit-like numbers outside the headline column: neutral when positive, problem when negative. */
  signed: (value: number) => <span className={value < 0 ? "text-problem" : "text-fg-body"}>{formatLargeNumber(value)}</span>,
  /** The view's headline column (its default sort): semibold, gain when positive, problem when negative. */
  headline: (value: number) => (
    <span className={cn("font-semibold", value > 0 ? "text-gain" : value < 0 ? "text-problem" : "text-fg")}>{formatLargeNumber(value)}</span>
  ),
  /** A worth, not a profit (Inventory's Real value): semibold, neutral. */
  worth: (value: number) => <span className="font-semibold text-fg">{formatLargeNumber(value)}</span>,
  percent: (value: number) => <span className={value < 0 ? "text-problem" : "text-fg-body"}>{(value * 100).toFixed(1)}%</span>,
  /** "instant" is the usual case: muted; over 2 h warns (today's rule: the queue alone holds more than ~an hour). */
  hours: (hours: number) => <span className={hours > 2 ? "text-warn" : hours === 0 ? "text-fg-muted" : "text-fg-body"}>{formatHours(hours)}</span>,
  /** Spread in coins, or in percent (warns over 100 %, like Worst spread). */
  spread: (spread: Spread | null, percent = false) =>
    spread ? (
      <span className={percent && spread.percent > 1 ? "text-warn" : "text-fg-body"}>
        {percent ? `${(spread.percent * 100).toFixed(1)}%` : formatLargeNumber(spread.spread)}
      </span>
    ) : (
      dash
    ),
  worstSpread: (value: number) =>
    Number.isFinite(value) ? (
      <span className={value > 1 ? "text-warn" : "text-fg-body"}>{(value * 100).toFixed(0)}%</span>
    ) : (
      <span className="text-warn" title="One side of an order book is empty">
        empty
      </span>
    ),
  /** A profit that rests on the player's price overrides: the "custom" pill before it (L38, today's tooltip). */
  custom: (node: ReactNode, custom: boolean) =>
    custom ? (
      <span className="inline-flex items-center justify-end gap-1" title="Uses your price overrides">
        <Pill>custom</Pill>
        {node}
      </span>
    ) : (
      node
    ),
  /** A cost that may come from the player's override: the "custom" pill before it (L37, today's tooltip). */
  price: (value: number, custom: boolean) => (
    <span className="inline-flex items-center justify-end gap-1">
      {custom && <Pill title="Your price override from the Shards page">custom</Pill>}
      <span className="text-fg-body">{formatLargeNumber(value)}</span>
    </span>
  ),
};

/** "left + right" inputs in one cell. */
const pair = (left: ReactNode, right: ReactNode) => (
  <span className="inline-flex items-center gap-1.5">
    {left}
    <span className="text-fg-meta">+</span>
    {right}
  </span>
);

/** A table's cells by column id; the compiler checks every column of columnSpecs.ts has one. */
type Cells<T extends TableId, R> = { [K in ColumnId<T>]: (row: R) => ReactNode };

const farmingCells = (loaded: Loaded, openBook: OpenBook): Cells<"farming", FarmingRow> => {
  /** A coins/h value; where farming costs coins (Kraken: a Kuudra key per run) it is after that cost and says so (B5). */
  const coins =
    (value: (row: FarmingRow) => number, headline = false) =>
    (row: FarmingRow) =>
      row.farmCost > 0 ? (
        <span
          title={`after Kuudra key cost (${formatLargeNumber(row.farmCost)} per shard)`}
          className="underline decoration-fg-meta decoration-dotted underline-offset-[3px]"
        >
          {headline ? show.headline(value(row)) : show.signed(value(row))}
        </span>
      ) : headline ? (
        show.headline(value(row))
      ) : (
        show.coins(value(row))
      );
  return {
    name: (row) => <ShardCell loaded={loaded} shardId={row.shardId} openBook={openBook} />,
    rate: (row) => show.quantity(row.rate),
    price: (row) => show.coins(row.price),
    volume: (row) => show.coins(row.volume),
    spread: (row) => show.spread(row.spread),
    spreadPercent: (row) => show.spread(row.spread, true),
    tenPercentOffer: (row) => (row.spread ? show.coins(row.spread.tenPercentOffer) : dash),
    realisticCoinsPerHour: coins((row) => row.realisticCoinsPerHour),
    realPrice: (row) => show.coins(row.realPrice),
    realCoinsPerHour: coins((row) => row.realCoinsPerHour, true),
    coinsPerHour: coins((row) => row.coinsPerHour),
    competitors: (row) => show.count(row.competitors),
    sellHours: (row) => show.hours(row.sellHours),
  };
};

const fusionCells = (loaded: Loaded, openBook: OpenBook): Cells<"fusions", FusionRow> => {
  const custom = (row: FusionRow) => loaded.buyOverrides.has(row.inputs[0]) || loaded.buyOverrides.has(row.inputs[1]);
  return {
    output: (row) => <ShardCell loaded={loaded} shardId={row.outputId} amount={row.outputQuantity} openBook={openBook} />,
    inputs: (row) =>
      pair(
        <ShardCell loaded={loaded} shardId={row.inputs[0]} amount={row.inputAmounts[0]} openBook={openBook} />,
        <ShardCell loaded={loaded} shardId={row.inputs[1]} amount={row.inputAmounts[1]} openBook={openBook} />,
      ),
    cost: (row) => show.price(row.cost, custom(row)),
    revenue: (row) => show.coins(row.revenue),
    profit: (row) => show.custom(show.signed(row.profit), custom(row)),
    margin: (row) => show.percent(row.margin),
    volume: (row) => show.coins(row.volume),
    fusionsPerHour: (row) => show.quantity(row.fusionsPerHour),
    profitPerHour: (row) => show.signed(row.profitPerHour),
    realProfit: (row) => show.signed(row.realProfit),
    realFusionsPerHour: (row) => show.quantity(row.realFusionsPerHour),
    realProfitPerHour: (row) => show.custom(show.headline(row.realProfitPerHour), custom(row)),
    instantProfit: (row) => (row.instantProfit === null ? dash : show.signed(row.instantProfit)),
    patientProfit: (row) => (row.patientProfit === null ? dash : show.signed(row.patientProfit)),
    maxSpread: (row) => show.worstSpread(row.maxSpread),
    fillHours: (row) => show.hours(row.fillHours),
  };
};

/** Today's "Fusion chains" columns: Fusions → Best path. */
const chainCells = (loaded: Loaded, openBook: OpenBook): Cells<"chains", ChainRow> => {
  const input = (shardId: string) => <ShardCell loaded={loaded} shardId={shardId} amount={loaded.data.shards[shardId]?.fuse_amount} openBook={openBook} />;
  return {
    output: (row) => <ShardCell loaded={loaded} shardId={row.outputId} amount={row.outputQuantity} openBook={openBook} />,
    recipe: (row) => pair(input(row.recipe.inputs[0]), input(row.recipe.inputs[1])),
    depth: (row) => show.count(row.depth),
    costPerShard: (row) => show.price(row.costPerShard, row.usesOverride),
    price: (row) => show.coins(row.price),
    profit: (row) => show.custom(show.signed(row.profit), row.usesOverride),
    margin: (row) => show.percent(row.margin),
    batchProfit: (row) => show.signed(row.batchProfit),
    fusionsPerBatch: (row) => show.count(row.fusionsPerBatch),
    volume: (row) => show.coins(row.volume),
    shardsPerHour: (row) => show.quantity(row.shardsPerHour),
    profitPerHour: (row) => show.custom(show.headline(row.profitPerHour), row.usesOverride),
    maxSpread: (row) => show.worstSpread(row.maxSpread),
    fillHours: (row) => show.hours(row.fillHours),
  };
};

const flipCells = (loaded: Loaded, openBook: OpenBook): Cells<"flips", FlipRow> => ({
  name: (row) => <ShardCell loaded={loaded} shardId={row.shardId} openBook={openBook} />,
  buyOrder: (row) => show.coins(row.buyOrder),
  sellOffer: (row) => show.coins(row.sellOffer),
  spread: (row) => show.spread(row),
  spreadPercent: (row) => show.spread(row, true),
  profit: (row) => show.signed(row.profit),
  volume: (row) => show.coins(row.volume),
  flipsPerHour: (row) => show.quantity(row.flipsPerHour),
  profitPerHour: (row) => show.headline(row.profitPerHour),
  tenPercentOffer: (row) => show.coins(row.tenPercentOffer),
  tenPercentProfit: (row) => show.signed(row.tenPercentProfit),
  tenPercentProfitPerHour: (row) => show.signed(row.tenPercentProfitPerHour),
  buyOrderCount: (row) => show.count(row.buyOrderCount),
  sellOfferCount: (row) => show.count(row.sellOfferCount),
  fillHours: (row) => show.hours(row.fillHours),
});

const farmFusionCells = (loaded: Loaded, openBook: OpenBook): Cells<"farmFusions", FarmFusionRow> => ({
  output: (row) => <ShardCell loaded={loaded} shardId={row.outputId} amount={row.outputQuantity} openBook={openBook} />,
  // Left the input you buy, right the one you farm; when both are the farmed shard, nothing is bought (today's cells).
  inputs: (row) =>
    pair(
      row.boughtId === null ? (
        <ShardCell loaded={loaded} shardId={row.farmedId} amount={row.inputAmounts[0]} openBook={openBook} farmed />
      ) : (
        <ShardCell loaded={loaded} shardId={row.boughtId} amount={row.boughtAmount} openBook={openBook} />
      ),
      <ShardCell loaded={loaded} shardId={row.farmedId} amount={row.boughtId === null ? row.inputAmounts[1] : row.farmedAmount} openBook={openBook} farmed />,
    ),
  farmRate: (row) => show.quantity(row.farmRate),
  sellValue: (row) => show.coins(row.sellValue),
  boughtCost: (row) => show.coins(row.boughtCost),
  revenue: (row) => show.coins(row.revenue),
  gain: (row) => show.signed(row.gain),
  volume: (row) => show.coins(row.volume),
  fusionsPerHour: (row) => show.quantity(row.fusionsPerHour),
  gainPerHour: (row) => show.headline(row.gainPerHour),
  maxSpread: (row) => show.worstSpread(row.maxSpread),
});

const inventoryCells = (loaded: Loaded, openBook: OpenBook): Cells<"inventory", InventoryRow> => ({
  name: (row) => <ShardCell loaded={loaded} shardId={row.shardId} openBook={openBook} />,
  owned: (row) => show.count(row.owned),
  price: (row) => (row.price === null ? dash : show.coins(row.price)),
  value: (row) => show.coins(row.value),
  realPrice: (row) => (row.realPrice === null ? dash : show.coins(row.realPrice)),
  realValue: (row) => show.worth(row.realValue),
  volume: (row) => show.coins(row.volume),
  spread: (row) => show.spread(row.spread),
  tenPercentOffer: (row) => (row.spread ? show.coins(row.spread.tenPercentOffer) : dash),
  competitors: (row) => show.count(row.competitors),
  sellHours: (row) => show.hours(row.sellHours),
});

type AnyCells = Readonly<Record<string, (row: AnyRow) => ReactNode>>;

const cellsOf = (table: TableId, loaded: Loaded, openBook: OpenBook): AnyCells => {
  // Each table only ever renders its own rows (the worker's view for that table).
  switch (table) {
    case "farming":
      return farmingCells(loaded, openBook) as AnyCells;
    case "fusions":
      return fusionCells(loaded, openBook) as AnyCells;
    case "chains":
      return chainCells(loaded, openBook) as AnyCells;
    case "flips":
      return flipCells(loaded, openBook) as AnyCells;
    case "farmFusions":
      return farmFusionCells(loaded, openBook) as AnyCells;
    case "inventory":
      return inventoryCells(loaded, openBook) as AnyCells;
  }
};

/**
 * A table's columns for the kit's DataTable (and the Columns / sort menus, the phone list, an opened row's facts), in
 * today's order (the page orders them, order.ts). Without a market (`loaded` null) the heads are complete and every cell
 * is a dash.
 */
export const profitColumns = (table: TableId, loaded: Loaded | null, openBook: OpenBook): ProfitColumn[] => {
  const cells = loaded ? cellsOf(table, loaded, openBook) : null;
  return columnInfo(table).map((info) => ({ ...info, render: cells?.[info.id] ?? (() => dash) }));
};
