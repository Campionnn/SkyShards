// The profit modules directly, not the services barrel: the profit worker bundles this file and
// shouldn't pull in the rest of the services.
import { getChainRows, type ChainResult, type ChainRow } from "../../services/chainProfit";
import {
  getFarmFusionRows,
  getFarmingRows,
  getFlipRows,
  getFusionRows,
  getInventoryRows,
  type FarmFusionRow,
  type FarmingRow,
  type FlipRow,
  type FusionRow,
  type InventoryRow,
  type MarketSettings,
} from "../../services/profitCalculator";
import type { Data } from "../../types/types";
import type { TableId } from "./profitSettings";
import { sortableHours } from "./tableState";
import type { Loaded } from "./types";

/*
 * The data side of the Profits tabs, without any React: how each tab's rows are built, filtered
 * and sorted. The profit worker runs it (rows are built off the main thread), and tables.tsx adds
 * the columns, texts and icons on top. Every sortable column's sort key lives here, so the worker
 * and the table headers can't disagree about what a column sorts by.
 */

/** Sort key of one column: numbers sort numerically, strings (shard names) by name. */
export type SortKey<R> = (row: R, data: Data) => number | string;

export interface TableModel<R> {
  id: TableId;
  rows: (loaded: Loaded, settings: MarketSettings) => R[];
  /** Column id the tab is sorted by (descending) until the player picks another. */
  initialSort: string;
  rowKey: (row: R) => string;
  /** Shards the search matches against. */
  shardIdsOf: (row: R) => string[];
  /** With it, the tab gets an "Only profitable" filter (on by default). */
  profitOf?: (row: R) => number;
  /** With it, the tab gets the "Max spread" filter: spread as a share of the buy price (0.5 = 50 %). */
  spreadOf?: (row: R) => number;
  /** Rows this tab always shows, whatever the Min. volume setting (e.g. your own shards). */
  ignoreMinVolume?: boolean;
  /** Sort key of every sortable column, by column id. */
  sortKeys: Record<string, SortKey<R>>;
  /** Totals over all of the tab's rows (before filtering), for a summary line. */
  totals?: (rows: R[]) => Record<string, number>;
}

// ─── Sort keys shared by several tabs ───

const shardName = <R extends { shardId: string }>(row: R, data: Data) => data.shards[row.shardId]?.name ?? "";
const outputName = <R extends { outputId: string }>(row: R, data: Data) => data.shards[row.outputId]?.name ?? "";
/** Infinity (an empty book side) can't be subtracted when sorting, so it sorts as the largest number. */
const worstSpread = <R extends { maxSpread: number }>(row: R) => (Number.isFinite(row.maxSpread) ? row.maxSpread : Number.MAX_VALUE);
const spreadKeys = <R extends { spread: FarmingRow["spread"] }>(withPercent: boolean): Record<string, SortKey<R>> => ({
  spread: (row) => row.spread?.spread ?? 0,
  ...(withPercent ? { spreadPercent: (row: R) => row.spread?.percent ?? 0 } : {}),
  tenPercentOffer: (row) => row.spread?.tenPercentOffer ?? 0,
});

// ─── The tabs ───

export const farmingModel: TableModel<FarmingRow> = {
  id: "farming",
  rows: (loaded, settings) => getFarmingRows(loaded.data, loaded, settings, loaded.farmCosts),
  initialSort: "realCoinsPerHour",
  rowKey: (row) => row.shardId,
  shardIdsOf: (row) => [row.shardId],
  sortKeys: {
    name: shardName,
    rate: (row) => row.rate,
    price: (row) => row.price,
    volume: (row) => row.volume,
    ...spreadKeys<FarmingRow>(true),
    realisticCoinsPerHour: (row) => row.realisticCoinsPerHour,
    realPrice: (row) => row.realPrice,
    realCoinsPerHour: (row) => row.realCoinsPerHour,
    coinsPerHour: (row) => row.coinsPerHour,
    competitors: (row) => row.competitors,
    sellHours: (row) => sortableHours(row.sellHours),
  },
};

export const fusionModel: TableModel<FusionRow> = {
  id: "fusions",
  rows: (loaded, settings) => getFusionRows(loaded.data, loaded, settings, loaded.crocodileMultiplier),
  initialSort: "realProfitPerHour",
  rowKey: (row) => `${row.outputId}|${row.inputs[0]}|${row.inputs[1]}|${row.outputQuantity}`,
  shardIdsOf: (row) => [row.outputId, ...row.inputs],
  profitOf: (row) => row.profit,
  spreadOf: (row) => row.maxSpread,
  sortKeys: {
    output: outputName,
    cost: (row) => row.cost,
    revenue: (row) => row.revenue,
    profit: (row) => row.profit,
    margin: (row) => row.margin,
    volume: (row) => row.volume,
    fusionsPerHour: (row) => row.fusionsPerHour,
    profitPerHour: (row) => row.profitPerHour,
    realProfit: (row) => row.realProfit,
    realFusionsPerHour: (row) => row.realFusionsPerHour,
    realProfitPerHour: (row) => row.realProfitPerHour,
    // A missing price (null) sorts last.
    instantProfit: (row) => row.instantProfit ?? -Number.MAX_VALUE,
    patientProfit: (row) => row.patientProfit ?? -Number.MAX_VALUE,
    maxSpread: worstSpread,
    fillHours: (row) => sortableHours(row.fillHours),
  },
};

/**
 * The multi-step solve, once per loaded snapshot and settings: the rows and every row's tree
 * need the same result, and solving takes ~100 ms.
 */
const chainCache = new WeakMap<Loaded, { key: string; result: ChainResult }>();
export const chainsFor = (loaded: Loaded, settings: MarketSettings): ChainResult => {
  const key = `${settings.taxPercent}|${settings.sellMode}|${settings.buyMode}|${settings.marketShare}`;
  const cached = chainCache.get(loaded);
  if (cached?.key === key) return cached.result;
  const result = getChainRows(loaded.data, loaded, settings, loaded.crocodileLevel);
  chainCache.set(loaded, { key, result });
  return result;
};

export const chainModel: TableModel<ChainRow> = {
  id: "chains",
  rows: (loaded, settings) => chainsFor(loaded, settings).rows,
  // Profit/h like every other view (owner, P6.4 gate 2: "Best path" ranks by Profit/h; Profit/shard sits next to it).
  initialSort: "profitPerHour",
  rowKey: (row) => row.outputId,
  shardIdsOf: (row) => [row.outputId, ...row.materials.keys()],
  profitOf: (row) => row.profit,
  spreadOf: (row) => row.maxSpread,
  sortKeys: {
    output: outputName,
    depth: (row) => row.depth,
    costPerShard: (row) => row.costPerShard,
    price: (row) => row.price,
    profit: (row) => row.profit,
    margin: (row) => row.margin,
    batchProfit: (row) => row.batchProfit,
    fusionsPerBatch: (row) => row.fusionsPerBatch,
    volume: (row) => row.volume,
    shardsPerHour: (row) => row.shardsPerHour,
    profitPerHour: (row) => row.profitPerHour,
    maxSpread: worstSpread,
    fillHours: (row) => sortableHours(row.fillHours),
  },
};

export const flipModel: TableModel<FlipRow> = {
  id: "flips",
  rows: (loaded, settings) => getFlipRows(loaded, settings),
  initialSort: "profitPerHour",
  rowKey: (row) => row.shardId,
  shardIdsOf: (row) => [row.shardId],
  profitOf: (row) => row.profit,
  spreadOf: (row) => row.percent,
  sortKeys: {
    name: shardName,
    buyOrder: (row) => row.buyOrder,
    sellOffer: (row) => row.sellOffer,
    spread: (row) => row.spread,
    spreadPercent: (row) => row.percent,
    profit: (row) => row.profit,
    volume: (row) => row.volume,
    flipsPerHour: (row) => row.flipsPerHour,
    profitPerHour: (row) => row.profitPerHour,
    tenPercentOffer: (row) => row.tenPercentOffer,
    tenPercentProfit: (row) => row.tenPercentProfit,
    tenPercentProfitPerHour: (row) => row.tenPercentProfitPerHour,
    buyOrderCount: (row) => row.buyOrderCount,
    sellOfferCount: (row) => row.sellOfferCount,
    fillHours: (row) => sortableHours(row.fillHours),
  },
};

export const farmFusionModel: TableModel<FarmFusionRow> = {
  id: "farmFusions",
  rows: (loaded, settings) => getFarmFusionRows(loaded.data, loaded, settings, loaded.crocodileMultiplier),
  initialSort: "gainPerHour",
  rowKey: (row) => `${row.outputId}|${row.inputs[0]}|${row.inputs[1]}|${row.outputQuantity}|${row.farmedId}`,
  shardIdsOf: (row) => [row.outputId, ...row.inputs],
  profitOf: (row) => row.gain,
  spreadOf: (row) => row.maxSpread,
  sortKeys: {
    output: outputName,
    farmRate: (row) => row.farmRate,
    sellValue: (row) => row.sellValue,
    boughtCost: (row) => row.boughtCost,
    revenue: (row) => row.revenue,
    gain: (row) => row.gain,
    volume: (row) => row.volume,
    fusionsPerHour: (row) => row.fusionsPerHour,
    gainPerHour: (row) => row.gainPerHour,
    maxSpread: worstSpread,
  },
};

export const inventoryModel: TableModel<InventoryRow> = {
  id: "inventory",
  rows: (loaded, settings) => getInventoryRows(loaded.data, loaded, settings, loaded.inventory),
  initialSort: "realValue",
  rowKey: (row) => row.shardId,
  shardIdsOf: (row) => [row.shardId],
  ignoreMinVolume: true,
  sortKeys: {
    name: shardName,
    owned: (row) => row.owned,
    // Shards that aren't on the Bazaar (no price) sort last.
    price: (row) => row.price ?? -1,
    value: (row) => row.value,
    realPrice: (row) => row.realPrice ?? -1,
    realValue: (row) => row.realValue,
    volume: (row) => row.volume,
    ...spreadKeys<InventoryRow>(false),
    competitors: (row) => row.competitors,
    sellHours: (row) => sortableHours(row.sellHours),
  },
  totals: (rows) => ({
    rows: rows.length,
    owned: rows.reduce((sum, row) => sum + row.owned, 0),
    value: rows.reduce((sum, row) => sum + row.value, 0),
    realValue: rows.reduce((sum, row) => sum + row.realValue, 0),
  }),
};

/** The row type of every tab. */
export interface TabRows {
  farming: FarmingRow;
  fusions: FusionRow;
  chains: ChainRow;
  flips: FlipRow;
  farmFusions: FarmFusionRow;
  inventory: InventoryRow;
}

/** Every tab's model, by id. */
export const TABLE_MODELS: { [K in TableId]: TableModel<TabRows[K]> } = {
  farming: farmingModel,
  fusions: fusionModel,
  chains: chainModel,
  flips: flipModel,
  farmFusions: farmFusionModel,
  inventory: inventoryModel,
};
