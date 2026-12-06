import { cn, DialogFrame, ModalDialog } from "../ui";
import { formatNumber, getRarityColor, shardIconUrl } from "../../utilities";
import type { Shard } from "../../types/types";
import { STATIC_ROW } from "./styles";

interface MaterialBreakdownModalProps {
  isOpen: boolean;
  onClose: () => void;
  materialShard: Shard;
  breakdown: Map<string, number>;
  allShards: { [shardId: string]: Shard };
  ironManView: boolean;
}

export const MaterialBreakdownModal = ({ isOpen, onClose, materialShard, breakdown, allShards, ironManView }: MaterialBreakdownModalProps) => {
  if (!isOpen) return null;

  const totalQuantity = Array.from(breakdown.values()).reduce((sum, qty) => sum + qty, 0);

  return (
    <ModalDialog labelledBy="material-breakdown-title" onClose={onClose} maxWidth="max-w-6xl">
      <DialogFrame
        id="material-breakdown-title"
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            Material Usage Breakdown
            <span className="flex min-w-0 items-center gap-1 text-body font-normal text-fg-muted">
              <span>for</span>
              <img src={shardIconUrl(materialShard.id)} alt="" className="size-5 object-contain" loading="lazy" />
              <span className={cn("truncate", getRarityColor(materialShard.rarity))}>{materialShard.name}</span>
            </span>
          </span>
        }
        onClose={onClose}
      >
        <div className="flex flex-col gap-2">
          <div className={cn(STATIC_ROW, "inline-flex flex-wrap items-center gap-x-2 self-start px-3 py-2 text-body")}>
            <span className="text-fg-muted">Total Needed:</span>
            <span className="font-semibold tabular-nums text-fg">{formatNumber(totalQuantity)}x</span>
            {!ironManView && <span className="text-secondary tabular-nums text-fg-muted">({formatNumber(totalQuantity * materialShard.rate)} coins)</span>}
          </div>
          <div className="text-secondary text-fg-meta">
            Used for {breakdown.size} target shard{breakdown.size !== 1 ? "s" : ""}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from(breakdown.entries())
            .sort(([, qtyA], [, qtyB]) => qtyB - qtyA)
            .map(([targetShardId, qty]) => {
              const targetShard = allShards[targetShardId];
              if (!targetShard) return null;

              const percentage = ((qty / totalQuantity) * 100).toFixed(1);

              return (
                <div key={targetShardId} className={cn(STATIC_ROW, "flex items-center justify-between gap-3 p-3")}>
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <img src={shardIconUrl(targetShard.id)} alt={targetShard.name} className="size-8 shrink-0 object-contain" loading="lazy" />
                    <div className="min-w-0 flex-1">
                      <div className={cn("truncate text-body font-medium", getRarityColor(targetShard.rarity))} title={targetShard.name}>
                        {targetShard.name}
                      </div>
                      <div className="mt-0.5 text-secondary tabular-nums text-fg-muted">{percentage}% of total usage</div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-body tabular-nums text-fg-body">{formatNumber(qty)}x</div>
                    {!ironManView && <div className="mt-0.5 text-secondary tabular-nums text-fg-muted">{formatNumber(qty * materialShard.rate)} coins</div>}
                  </div>
                </div>
              );
            })}
        </div>
      </DialogFrame>
    </ModalDialog>
  );
};
