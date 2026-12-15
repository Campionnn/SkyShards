import { BookOpen, Pickaxe } from "lucide-react";
import { IconButton } from "../../components/ui";
import type { Loaded } from "../../components/profit/types";
import { formatQuantity } from "../../utilities";
import { ShardLabel } from "../shard/ShardLabel";

// The Profits tables' shard cells (columns.tsx): a shard's name as a ShardLabel (click: its peek; right-click / Shift+F10:
// its menu) with the order book button after it ("Show order book: <name>", S-LABEL-07), as on today's page.

/** No value (no price on one side, a shard missing from the data). */
export const Dash = () => <span className="text-fg-meta">–</span>;

export interface ShardCellProps {
  loaded: Loaded;
  shardId: string;
  /** Shown before the icon as "5×". */
  amount?: number;
  openBook: (shardId: string) => void;
  /** Fuse your farm: the input you farm (a pickaxe; its name for screen readers only, L42). */
  farmed?: boolean;
}

export const ShardCell = ({ loaded, shardId, amount, openBook, farmed = false }: ShardCellProps) => {
  const shard = loaded.data.shards[shardId];
  if (!shard) return <Dash />;
  return (
    <span className="inline-flex items-center gap-1">
      <ShardLabel shard={shard} size="s" quantity={amount === undefined ? null : `${formatQuantity(amount)}×`} />
      {farmed && <Pickaxe role="img" aria-label="You farm this one" className="size-3.5 shrink-0 text-fg-meta" />}
      <IconButton aria-label={`Show order book: ${shard.name}`} title="Show order book" onClick={() => openBook(shardId)} className="size-6 text-fg-meta">
        <BookOpen />
      </IconButton>
    </span>
  );
};
