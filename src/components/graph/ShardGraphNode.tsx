import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { ShardNode } from "../../utilities/fusionGraphLayout";
import { shardIconUrl } from "../../utilities";
import { ShardLabel } from "../../features/shard";
import type { Shard } from "../../types/types";

const rarityBorder: Record<string, string> = {
  common: "border-slate-400/60",
  uncommon: "border-green-400/70",
  rare: "border-blue-400/70",
  epic: "border-purple-400/70",
  legendary: "border-yellow-400/70",
};

/**
 * A shard on the Fusion Lines graph. The node is the click target (it selects the shard and highlights its line), so the
 * name is a static ShardLabel; right-click / Shift+F10 on the node opens the shard menu (Details opens the sheet), wired
 * in FusionGraphPage through React Flow's onNodeContextMenu.
 */
export const ShardGraphNode = memo(({ data, selected }: NodeProps<ShardNode>) => {
  const { shardId, name, rarity, shared, dimmed } = data;

  return (
    <div
      className={`relative flex h-full w-full items-center gap-2 rounded-lg border bg-slate-800/90 px-2.5 py-1.5 shadow-md transition-opacity duration-200 ${
        rarityBorder[rarity] ?? "border-slate-500/60"
      } ${selected ? "ring-2 ring-purple-300" : ""}`}
      style={{ opacity: dimmed ? 0.12 : 1 }}
      title={name}
    >
      <Handle id="l" type="target" position={Position.Left} isConnectable={false} className="!h-2 !w-2 !border-slate-600 !bg-slate-500" />
      <img src={shardIconUrl(shardId)} alt={name} width={28} height={28} className="h-7 w-7 flex-shrink-0 object-contain" draggable={false} />
      <div className="min-w-0 flex-1 leading-tight">
        <div className="flex min-w-0 items-center">
          {/* Today's node type (14px semibold); the rarity map falls back to common for an unknown rarity. */}
          <ShardLabel
            shard={{ id: shardId, name, rarity: rarity as Shard["rarity"] }}
            interactive={false}
            icon={false}
            truncate
            classNames={{ name: "text-sm font-semibold" }}
          />
          {shared && (
            <span className="ml-1 shrink-0 text-sm font-semibold text-amber-300" title="Shared by more than one fusion line">
              *
            </span>
          )}
        </div>
        <div className="text-[10px] uppercase tracking-wide text-slate-400">{shardId}</div>
      </div>
      <Handle id="r" type="source" position={Position.Right} isConnectable={false} className="!h-2 !w-2 !border-slate-600 !bg-slate-500" />
    </div>
  );
});
