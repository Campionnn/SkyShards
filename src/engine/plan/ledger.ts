import type { ShardId } from "./types";

/** An inventory being drawn from: what is owned, what has been taken, what is left. */
export interface Ledger {
  readonly owned: ReadonlyMap<ShardId, number>;
  readonly used: ReadonlyMap<ShardId, number>;
  /** Units of `shard` that may still be taken (0 for disabled shards). */
  available(shard: ShardId): number;
}

/** The mutable ledger a plan draws from. Disabled shards are owned but never available. */
export class LedgerBuilder implements Ledger {
  readonly owned: ReadonlyMap<ShardId, number>;
  readonly used = new Map<ShardId, number>();
  private readonly disabled: ReadonlySet<ShardId>;

  constructor(owned: ReadonlyMap<ShardId, number>, disabled: ReadonlySet<ShardId> = new Set()) {
    this.owned = new Map([...owned].filter(([, quantity]) => quantity > 0));
    this.disabled = disabled;
  }

  available(shard: ShardId): number {
    if (this.disabled.has(shard)) return 0;
    return (this.owned.get(shard) ?? 0) - (this.used.get(shard) ?? 0);
  }

  take(shard: ShardId, quantity: number): void {
    if (quantity <= 0) return;
    if (quantity > this.available(shard)) throw new Error(`ledger: taking ${quantity} ${shard}, only ${this.available(shard)} available`);
    this.used.set(shard, (this.used.get(shard) ?? 0) + quantity);
  }

  /** Owned minus used for every owned shard, sorted by id. */
  leftover(): Map<ShardId, number> {
    return new Map(
      [...this.owned.keys()].sort(compareIds).map((shard): [ShardId, number] => [shard, (this.owned.get(shard) ?? 0) - (this.used.get(shard) ?? 0)]),
    );
  }
}

/** Plain code-unit order: locale-independent, so outputs are byte-identical everywhere. */
export const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
