import type { MarketData } from "../../services";
import type { Data } from "../../types/types";

/** Shard data plus the Bazaar view the calculations read (prices with overrides, volumes, order books). */
export interface Loaded extends MarketData {
  data: Data;
  crocodileMultiplier: number;
  /** The Calculator's Crocodile level, for the multi-step solver (which works from params). */
  crocodileLevel: number;
  /** Coins spent per farmed shard (Kuudra keys for Kraken), from `farmingCosts`. */
  farmCosts: Record<string, number>;
  /** The player's shards from the Calculator's inventory import: shard id to count. */
  inventory: ReadonlyMap<string, number>;
  /** When Hypixel last refreshed the Bazaar snapshot these prices come from (ms since epoch), or null when unknown. */
  updatedAt: number | null;
}

export type SortDirection = "asc" | "desc";

export interface SortState {
  column: string;
  direction: SortDirection;
}
