import { useState } from "react";
import { Info } from "lucide-react";
import { formatLargeNumber, formatNumber, formatTime } from "../../utilities";
import { MaterialBreakdownModal } from "../modals";
import { ShardLabel } from "../../features/shard";
import type { Shard } from "../../types/types";

interface MaterialItemProps {
  shard: Shard;
  quantity: number;
  ironManView: boolean;
  breakdown?: Map<string, number>; // Optional breakdown data
  allShards?: { [shardId: string]: Shard }; // Required if breakdown is provided
}

/**
 * A Materials Needed tile. Moved here from ui/ (it was ui/MaterialItem) when its name became a ShardLabel: the name
 * opens the shard's peek; it keeps today's chip look (20px icon 8px from a 14px name) until the Calculator revamp (P5).
 */
export const MaterialItem = ({ shard, quantity, ironManView, breakdown, allShards }: MaterialItemProps) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const hasBreakdown = breakdown && breakdown.size > 0 && allShards;
  const timeNeeded = quantity / shard.rate;

  return (
    <>
      <div className="bg-slate-700/50 border border-slate-600/60 rounded-md px-3 pt-1 pb-2 flex flex-row items-center justify-between">
        <div className="flex flex-col items-start min-w-0 justify-center h-full">
          <span className="text-slate-300 font-medium text-base flex-shrink-0">{quantity}x</span>
          {/* max-w-none: never cut, as today's chip (its truncate never applied: the name runs past a narrow column). */}
          <ShardLabel shard={shard} truncate classNames={{ root: "max-w-none gap-2", icon: "size-5", name: "text-sm font-medium" }} />
        </div>
        <div className="flex flex-col items-end justify-center h-full ml-2">
          {!ironManView && (
            <>
              <div className="flex items-center gap-1.5">
                <div className="text-sm text-slate-400 whitespace-nowrap">{formatLargeNumber(quantity * shard.rate)}</div>
                {hasBreakdown && (
                  <button
                    className="flex-shrink-0 transition-colors text-slate-400 hover:text-slate-200 cursor-pointer"
                    onClick={() => setIsModalOpen(true)}
                    title="View usage breakdown"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="text-xs text-slate-400 whitespace-nowrap mt-1">
                {formatLargeNumber(shard.rate)} <span className="text-slate-500">per</span>
              </div>
            </>
          )}
          {ironManView && (
            <>
              <div className="flex items-center gap-1.5">
                <div className="flex gap-0.5 text-sm text-slate-400 whitespace-nowrap">
                  {formatNumber(shard.rate)}
                  <span className="text-slate-500">/</span>
                  <span className="text-slate-500">hr</span>
                </div>
                {hasBreakdown && (
                  <button
                    className="flex-shrink-0 transition-colors text-amber-400 hover:text-amber-200 cursor-pointer"
                    onClick={() => setIsModalOpen(true)}
                    title="View usage breakdown"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="text-xs text-slate-400 whitespace-nowrap mt-1">{formatTime(timeNeeded)}</div>
            </>
          )}
        </div>
      </div>

      {/* Breakdown Modal */}
      {hasBreakdown && breakdown && allShards && (
        <MaterialBreakdownModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          materialShard={shard}
          breakdown={breakdown}
          allShards={allShards}
          ironManView={ironManView}
        />
      )}
    </>
  );
};
