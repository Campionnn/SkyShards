import { ShardLabel } from "../../features/shard";
import type { FusionJson } from "../../types/types";

interface RecipeShardProps {
  shardId: string;
  /** Shown before the name; the shard's fuse amount (2 when unknown) by default. */
  quantity?: number;
  fusionData: FusionJson;
  /** false: plain text, inside a picker whose row selects. */
  interactive?: boolean;
}

const ROOT = "gap-1 lg:gap-2 xl:gap-3";
/** The button's hover fill reaches 4px past the name on each side, so its cap does too (else the name is cut 8px early). */
const INTERACTIVE_ROOT = "gap-1 lg:gap-2 xl:gap-3 max-w-[calc(100%+0.5rem)]";

/**
 * "2x <icon> Name" on the Recipes page: a ShardLabel (click opens the shard's peek, right-click its menu) in the look of
 * the ShardDisplay it replaced (a 20px icon, the name 12/14/16px and the gaps 4/8/12px at lg/xl) until the Recipes
 * revamp (P7).
 */
export const RecipeShard = ({ shardId, quantity, fusionData, interactive = true }: RecipeShardProps) => {
  const shard = fusionData.shards[shardId];
  if (!shard) return null;
  return (
    <div className="flex items-center gap-1 lg:gap-2 xl:gap-3 min-w-0">
      <span className="text-xs lg:text-sm xl:text-base text-slate-400 font-medium flex-shrink-0">{quantity ?? shard.fuse_amount ?? 2}x</span>
      <ShardLabel
        shardId={shardId}
        shards={fusionData.shards}
        truncate
        interactive={interactive}
        classNames={{ root: interactive ? INTERACTIVE_ROOT : ROOT, icon: "size-5", name: "text-xs lg:text-sm xl:text-base" }}
      />
    </div>
  );
};
