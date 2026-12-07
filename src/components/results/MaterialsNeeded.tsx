import type { ReactNode } from "react";
import { Hammer } from "lucide-react";
import { formatLargeNumber } from "../../utilities";
import type { CalculationParams, Data } from "../../types/types";
import { huntingFortune, shardSource } from "../../services/rateModel";
import { ShardLabel } from "../../features/shard";
import { MaterialItem } from "./MaterialItem";

/** Rough Forest Essence cost of the bait for `totalQuantities`, or null when none is needed. */
const estimateForestEssence = (totalQuantities: Map<string, number>, data: Data, params: CalculationParams): number | null => {
  // Without wooden bait these shards aren't fished at all.
  if (params.noWoodenBait) return null;

  let total = 0;
  let fished = false;
  for (const [shardId, quantity] of totalQuantities) {
    const shard = data.shards[shardId];
    // Forest Essence per bait comes from the shard-source table (src/data/shardSources.ts).
    const essence = shard ? shardSource(shard.internal_id)?.bait?.forestEssence : undefined;
    if (!essence) continue;
    fished = true;
    total += (quantity * essence) / (1 + huntingFortune(shard, params) / 100);
  }
  return fished ? total : null;
};

interface MaterialsNeededProps {
  totalQuantities: Map<string, number>;
  data: Data;
  params: CalculationParams;
  targetShardName: string;
  totalShardsProduced: number;
  craftsNeeded: number;
  ironManView: boolean;
  /** Per-material source breakdown (multi-shard mode); materials with one open a breakdown modal. */
  materialBreakdown?: Map<string, Map<string, number>>;
  /** Extra buttons shown before the summary badges. */
  actions?: ReactNode;
}

export const MaterialsNeeded = ({
  totalQuantities,
  data,
  params,
  targetShardName,
  totalShardsProduced,
  craftsNeeded,
  ironManView,
  materialBreakdown,
  actions,
}: MaterialsNeededProps) => {
  const forestEssence = estimateForestEssence(totalQuantities, data, params);
  const crafts = Math.floor(craftsNeeded);
  // The target badge names a shard on a single target ("24x Tiamat"), not in multi-shard mode ("2 Shards").
  const targetShard = Object.values(data.shards).find((shard) => shard.name === targetShardName);

  return (
    <div className="bg-slate-800 border border-slate-600 rounded-md p-3">
      <div className="flex flex-col sm:flex-row gap-2.5 flex-wrap items-start sm:items-center sm:justify-between mb-3">
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <div className="p-1 bg-slate-700 rounded-md">
            <Hammer className="w-5 h-5 text-blue-400" />
          </div>
          Materials Needed
        </h3>
        <div className="flex gap-2 flex-wrap">
          {actions}
          {forestEssence !== null && (
            <div className="flex gap-1 items-center px-3 py-1.5 bg-fuchsia-500/20 border border-fuchsia-500/30 text-fuchsia-400 text-sm font-medium rounded-md min-w-0">
              <span className="truncate">About</span>
              <span className="text-slate-300">{formatLargeNumber(forestEssence)}</span>
              <span className="truncate">Forest Essence</span>
            </div>
          )}
          <div className="px-3 py-1.5 flex gap-1 bg-sky-500/20 border border-sky-500/30 text-sky-400 text-sm font-medium rounded-md min-w-0">
            <span className="text-slate-300">{Math.floor(totalShardsProduced)}x</span>
            {targetShard ? (
              // Today's badge colour, not the rarity: the badge reads as one unit.
              <ShardLabel
                shard={targetShard}
                icon={false}
                truncate
                classNames={{ root: "max-w-[calc(100%+0.5rem)]", name: "text-sm font-medium text-sky-400" }}
              />
            ) : (
              <span className="truncate">{targetShardName}</span>
            )}
            {craftsNeeded > 0 && (
              <span className="text-slate-400 whitespace-nowrap">
                {crafts} craft{crafts > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 gap-2">
        {Array.from(totalQuantities)
          .sort(([, quantityA], [, quantityB]) => quantityB - quantityA)
          .map(([shardId, quantity]) => {
            const shard = data.shards[shardId];
            if (!shard) return null;
            const breakdown = materialBreakdown?.get(shardId);
            return breakdown && breakdown.size > 0 ? (
              <MaterialItem key={shardId} shard={shard} quantity={quantity} ironManView={ironManView} breakdown={breakdown} allShards={data.shards} />
            ) : (
              <MaterialItem key={shardId} shard={shard} quantity={quantity} ironManView={ironManView} />
            );
          })}
      </div>
    </div>
  );
};
