import { createContext, useContext } from "react";
import type { Data, Shard } from "../../../types/types";
import { CalculatorContext } from "../context";

// Shard names for the tree's labels: the calculator's one table (`useCalculator().labels`), or — for a tree shown outside
// the calculator (StaticFusionTree in Optimize Inventory) — a table its provider memoised from that tree's `data` once.

export type ShardLabels = Readonly<Record<string, Pick<Shard, "name" | "rarity">>>;

const NO_LABELS: ShardLabels = {};

export const ShardLabelsContext = createContext<ShardLabels | null>(null);

/** The labels table in reach: a tree's own (ShardLabelsContext), else the calculator's, else none (ids show). */
export const useShardLabels = (): ShardLabels => {
  const own = useContext(ShardLabelsContext);
  const calculator = useContext(CalculatorContext);
  return own ?? calculator?.labels ?? NO_LABELS;
};

/** Id → name + rarity from a result's shard table (memoise it: one table per `data`). */
export const labelsOf = (data: Data): ShardLabels =>
  Object.fromEntries(Object.entries(data.shards).map(([id, shard]) => [id, { name: shard.name, rarity: shard.rarity }]));
