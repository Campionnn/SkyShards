import type { TableId } from "../../../components/profit/profitSettings";
import type { ChainRow, FarmFusionRow, FarmingRow, FlipRow, FusionRow, InventoryRow } from "../../../services";
import { NAME_COLUMNS, type ColumnId } from "../columnSpecs";
import type { AnyRow } from "../context";

// What an opened row shows, per table (React-free, unit-tested in columns.test.ts): every number column in one of the fact
// groups (owner, P6.4 gate 3, L46: Price · Profit · Market · Time; Inventory: Price · Value · Market · Time), the name
// columns left out (the row's first line says them), and the row's shards (the main one: Calculate, Recipes, the book line).

export type GroupLabel = "Price" | "Profit" | "Value" | "Market" | "Time";

type GroupSpecs = { [T in TableId]: readonly { label: GroupLabel; ids: readonly ColumnId<T>[] }[] };

/** Which group each column goes in, in the group's reading order (the headline first in Profit). */
export const FACT_GROUPS: GroupSpecs = {
  farming: [
    { label: "Price", ids: ["price", "realPrice", "spread", "spreadPercent", "tenPercentOffer"] },
    { label: "Profit", ids: ["realCoinsPerHour", "realisticCoinsPerHour", "coinsPerHour"] },
    { label: "Market", ids: ["rate", "volume", "competitors"] },
    { label: "Time", ids: ["sellHours"] },
  ],
  fusions: [
    { label: "Price", ids: ["cost", "revenue"] },
    { label: "Profit", ids: ["realProfitPerHour", "realProfit", "profitPerHour", "profit", "margin", "instantProfit", "patientProfit"] },
    { label: "Market", ids: ["volume", "fusionsPerHour", "realFusionsPerHour", "maxSpread"] },
    { label: "Time", ids: ["fillHours"] },
  ],
  chains: [
    { label: "Price", ids: ["costPerShard", "price"] },
    { label: "Profit", ids: ["profitPerHour", "profit", "margin", "batchProfit"] },
    { label: "Market", ids: ["volume", "shardsPerHour", "maxSpread"] },
    // Steps and Fusions: the work the path takes.
    { label: "Time", ids: ["fillHours", "depth", "fusionsPerBatch"] },
  ],
  flips: [
    { label: "Price", ids: ["buyOrder", "sellOffer", "spread", "spreadPercent", "tenPercentOffer"] },
    { label: "Profit", ids: ["profitPerHour", "profit", "tenPercentProfit", "tenPercentProfitPerHour"] },
    { label: "Market", ids: ["volume", "flipsPerHour", "buyOrderCount", "sellOfferCount"] },
    { label: "Time", ids: ["fillHours"] },
  ],
  farmFusions: [
    { label: "Price", ids: ["boughtCost", "sellValue", "revenue"] },
    { label: "Profit", ids: ["gainPerHour", "gain"] },
    { label: "Market", ids: ["farmRate", "fusionsPerHour", "volume", "maxSpread"] },
  ],
  inventory: [
    { label: "Price", ids: ["price", "realPrice", "spread", "tenPercentOffer"] },
    { label: "Value", ids: ["realValue", "value", "owned"] },
    { label: "Market", ids: ["volume", "competitors"] },
    { label: "Time", ids: ["sellHours"] },
  ],
};

export interface FactGroup<C> {
  label: GroupLabel;
  columns: C[];
}

/**
 * A table's columns sorted into its groups, in each group's reading order (not the table's order, which is made for
 * scanning). A column no group names (a new one) lands at the end of Market, so nothing is ever dropped; the name columns
 * are left out; empty groups too. Hidden columns are kept: the opened row is where the whole row can be read.
 */
export const groupColumns = <C extends { id: string }>(table: TableId, ordered: readonly C[]): FactGroup<C>[] => {
  const specs: readonly { label: GroupLabel; ids: readonly string[] }[] = FACT_GROUPS[table];
  const names = new Set(NAME_COLUMNS[table]);
  const place = new Map<string, { label: GroupLabel; rank: number }>();
  for (const spec of specs) spec.ids.forEach((id, rank) => place.set(id, { label: spec.label, rank }));
  const groups = new Map<GroupLabel, C[]>(specs.map((spec) => [spec.label, []]));
  if (!groups.has("Market")) groups.set("Market", []);
  for (const column of ordered) {
    if (names.has(column.id)) continue;
    groups.get(place.get(column.id)?.label ?? "Market")?.push(column);
  }
  const rank = (column: C) => place.get(column.id)?.rank ?? 999;
  return [...groups].filter(([, columns]) => columns.length > 0).map(([label, columns]) => ({ label, columns: columns.sort((a, b) => rank(a) - rank(b)) }));
};

export interface RowShards {
  /** Calculate, Recipes and the one-line book summary. */
  main: string;
  /** "Show order book" for each (main first). */
  books: string[];
}

const unique = (ids: string[]) => [...new Set(ids)];

/** The shards of a row: the result / the shard itself first, then the inputs. */
export const rowShards = (table: TableId, row: AnyRow): RowShards => {
  switch (table) {
    case "farming":
    case "flips":
    case "inventory": {
      const { shardId } = row as FarmingRow | FlipRow | InventoryRow;
      return { main: shardId, books: [shardId] };
    }
    case "fusions": {
      const fusion = row as FusionRow;
      return { main: fusion.outputId, books: unique([fusion.outputId, ...fusion.inputs]) };
    }
    case "farmFusions": {
      const fusion = row as FarmFusionRow;
      return { main: fusion.outputId, books: unique([fusion.outputId, ...(fusion.boughtId === null ? [] : [fusion.boughtId]), fusion.farmedId]) };
    }
    case "chains":
      // The materials have their own book buttons in the shopping list.
      return { main: (row as ChainRow).outputId, books: [(row as ChainRow).outputId] };
  }
};
