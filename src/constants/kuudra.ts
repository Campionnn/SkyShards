/** One Kuudra tier as the Kraken (L15) rate sees it. */
export interface KuudraRun {
  /** Seconds per run before downtime, unless the player sets their own time. */
  baseTime: number;
  /** Coins per key: what one run costs. */
  cost: number;
  /** Kraken shards per run. */
  multiplier: number;
}

/**
 * Kuudra key cost, run time and Kraken shards per run, per tier. The calculator derives
 * the Kraken shard's rate from these (shardData.ts); the Profits page also charges the
 * key cost. Keyed by `CalculationParams.kuudraTier` ("none" has no entry).
 */
export const KUUDRA_RUNS: Record<string, KuudraRun> = {
  t1: { baseTime: 60, cost: 155000, multiplier: 1 },
  t2: { baseTime: 60, cost: 310000, multiplier: 1 },
  t3: { baseTime: 60, cost: 582000, multiplier: 1 },
  t4: { baseTime: 60, cost: 1164000, multiplier: 1.25 },
  t5: { baseTime: 100, cost: 2328000, multiplier: 1.5 },
};

/** Seconds between two Kuudra runs, added to every run's time. */
export const KUUDRA_DOWNTIME_SECONDS = 25;

/** The shard Kuudra runs give (Kraken). */
export const KUUDRA_SHARD = "L15";
