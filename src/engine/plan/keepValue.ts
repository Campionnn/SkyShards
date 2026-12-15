import type { ShardId } from "./types";

/** Owner decision D5 (2026-12-05): in time mode an owned shard is worth this share of its min cost by default. */
export const DEFAULT_KEEP_VALUE_SHARE = 0.25;

/** Bazaar sale tax (1.25 %, no Bazaar Flipper upgrade): selling a spare shard instantly nets this much less. */
export const BAZAAR_SALE_TAX = 0.0125;

export interface KeepValueInputs {
  /** Each shard's min cost with nothing owned (the context's solve). */
  minCosts: ReadonlyMap<ShardId, number>;
  /** Shards whose whole fusion line is maxed (computeFreelyUsableShards): nothing left to keep them for. */
  freelyUsable: ReadonlySet<ShardId>;
  /** Time mode: the share α of a shard's min cost it is worth kept (0–1). */
  share: number;
  /** Coin mode prices spare shards at what they sell for instead. */
  coinMode: boolean;
  /** Coin mode: what one unit sells for instantly (the highest buy order), per shard. */
  sellPrices?: Readonly<Record<ShardId, number>>;
}

/** A sell price the keep value can use: listed, finite and positive. */
const sellable = (price: number | undefined): price is number => price !== undefined && Number.isFinite(price) && price > 0;

/**
 * λ, the value of keeping one owned unit (calculator-audit §2.6 Stage B, decision D5),
 * in the plan's cost units:
 * - 0 when the shard's fusion line is maxed;
 * - coin mode: its instant-sell price after the Bazaar tax (you could sell it instead);
 * - time mode, or a shard the Bazaar doesn't price: `share` × its min cost.
 * A plan is chosen by cost + Σ λ × used, so a shard is only spent where it saves more
 * than it is worth kept.
 */
export const keepValues = ({ minCosts, freelyUsable, share, coinMode, sellPrices }: KeepValueInputs): ((shard: ShardId) => number) => {
  return (shard) => {
    if (freelyUsable.has(shard)) return 0;
    if (coinMode) {
      const price = sellPrices?.[shard];
      if (sellable(price)) return price * (1 - BAZAAR_SALE_TAX);
    }
    const minCost = minCosts.get(shard) ?? Infinity;
    return Number.isFinite(minCost) ? share * minCost : 0;
  };
};

/** Which rule `keepValues` prices a shard by: "maxed" (its fusion line is maxed: 0), "sell" (coin mode, its sell price after tax), "share" (of its min cost). */
export type KeepValueSource = "maxed" | "sell" | "share";

/** The branch `keepValues` takes for `shard` (for texts that say what a spare shard was counted at). */
export const keepValueSource = ({ freelyUsable, coinMode, sellPrices }: KeepValueInputs, shard: ShardId): KeepValueSource => {
  if (freelyUsable.has(shard)) return "maxed";
  if (coinMode && sellable(sellPrices?.[shard])) return "sell";
  return "share";
};
