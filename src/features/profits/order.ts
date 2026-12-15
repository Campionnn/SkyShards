import type { TableId } from "../../components/profit/profitSettings";

// The default column order per table (owner, P6.4 gate 2, 2026-12-14:
// name(s) → the headline number → Volume/h → Fill time / Sell time → Worst spread / Spread % → the rest, in today's relative
// order). Same columns and labels as today; a saved `columnOrder` wins over this. "chains" = Fusions → Best path.

export const DEFAULT_ORDER: Record<TableId, readonly string[]> = {
  farming: [
    "name",
    "realCoinsPerHour",
    "volume",
    "sellHours",
    "spreadPercent",
    "rate",
    "price",
    "spread",
    "tenPercentOffer",
    "realisticCoinsPerHour",
    "realPrice",
    "coinsPerHour",
    "competitors",
  ],
  fusions: [
    "output",
    "inputs",
    "realProfitPerHour",
    "volume",
    "fillHours",
    "maxSpread",
    "cost",
    "revenue",
    "profit",
    "margin",
    "fusionsPerHour",
    "profitPerHour",
    "realProfit",
    "realFusionsPerHour",
    "instantProfit",
    "patientProfit",
  ],
  chains: [
    "output",
    "profitPerHour",
    "profit",
    "volume",
    "fillHours",
    "maxSpread",
    "depth",
    "recipe",
    "costPerShard",
    "price",
    "margin",
    "batchProfit",
    "fusionsPerBatch",
    "shardsPerHour",
  ],
  flips: [
    "name",
    "profitPerHour",
    "volume",
    "fillHours",
    "spreadPercent",
    "buyOrder",
    "sellOffer",
    "spread",
    "profit",
    "flipsPerHour",
    "tenPercentOffer",
    "tenPercentProfit",
    "tenPercentProfitPerHour",
    "buyOrderCount",
    "sellOfferCount",
  ],
  farmFusions: ["output", "inputs", "gainPerHour", "volume", "maxSpread", "farmRate", "sellValue", "boughtCost", "revenue", "gain", "fusionsPerHour"],
  inventory: ["name", "realValue", "volume", "sellHours", "owned", "price", "value", "realPrice", "spread", "tenPercentOffer", "competitors"],
};

/** The column each view ranks by (its "headline"); Best path changes from Profit/shard to Profit/h (gate 2). */
export const HEADLINE: Record<TableId, string> = {
  farming: "realCoinsPerHour",
  fusions: "realProfitPerHour",
  chains: "profitPerHour",
  flips: "profitPerHour",
  farmFusions: "gainPerHour",
  inventory: "realValue",
};

/** Columns in the default order (unknown ids keep their place at the end); `saved` (a player's order) wins. */
export const orderedColumns = <C extends { id: string }>(view: TableId, columns: C[], saved?: readonly string[]): C[] => {
  const order = saved && saved.length > 0 ? saved : DEFAULT_ORDER[view];
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...columns].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
};
