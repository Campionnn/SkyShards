import { useMemo } from "react";
import { Trash2 } from "lucide-react";
import { cn, DialogFrame, IconButton, KitButton, ModalDialog, Pill } from "../ui";
import { getRarityColor, shardIconUrl } from "../../utilities";
import { useShards } from "../../hooks";
import type { RecipeOverride, Shard } from "../../types/types";
import { EMPTY_STATE, QTY, STATIC_ROW } from "./styles";

interface ActiveAlternativesModalProps {
  open: boolean;
  onClose: () => void;
  recipeOverrides: RecipeOverride[];
  rateAsCoinValue: boolean;
  onRemove: (shardId: string) => void;
  onRemoveAll: () => void;
}

export const ActiveAlternativesModal = ({ open, onClose, recipeOverrides, rateAsCoinValue, onRemove, onRemoveAll }: ActiveAlternativesModalProps) => {
  const { shards } = useShards();

  const shardsById = useMemo(() => {
    const map: Record<string, Shard> = {};
    for (const shard of shards) {
      map[shard.id] = shard;
    }
    return map;
  }, [shards]);

  if (!open) return null;

  const handleRemoveAll = () => {
    onRemoveAll();
    onClose();
  };

  const renderShard = (shardId: string, quantity: number) => {
    const shard = shardsById[shardId];
    return (
      <span className="flex items-center gap-1.5">
        <span className={QTY}>{quantity}x</span>
        <img src={shardIconUrl(shardId)} alt={shard?.name || shardId} className="size-4 object-contain" loading="lazy" />
        <span className={shard ? getRarityColor(shard.rarity) : "text-fg-body"}>{shard?.name || shardId}</span>
      </span>
    );
  };

  const renderOverride = (override: RecipeOverride) => {
    const outputShard = shardsById[override.shardId];

    return (
      <div key={override.shardId} className={cn(STATIC_ROW, "p-3")}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <img src={shardIconUrl(override.shardId)} alt={outputShard?.name || override.shardId} className="size-5 object-contain" loading="lazy" />
              <span className={cn("text-body font-semibold", outputShard ? getRarityColor(outputShard.rarity) : "text-fg-body")}>
                {outputShard?.name || override.shardId}
              </span>
              <Pill>{override.recipe ? "Fusion" : rateAsCoinValue ? "Bazaar" : "Direct"}</Pill>
            </div>

            <div className="mt-2 text-body">
              {override.recipe ? (
                // Wraps between shards on a phone instead of scrolling sideways.
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 whitespace-nowrap">
                  {renderShard(override.recipe.inputs[0], shardsById[override.recipe.inputs[0]]?.fuse_amount ?? 1)}
                  <span className="mx-0.5 text-fg-meta">+</span>
                  {renderShard(override.recipe.inputs[1], shardsById[override.recipe.inputs[1]]?.fuse_amount ?? 1)}
                  <span className="mx-0.5 text-fg-meta">=</span>
                  {renderShard(override.shardId, override.recipe.outputQuantity)}
                </div>
              ) : (
                <span className="text-fg-muted">{rateAsCoinValue ? "Bought from the Bazaar instead of fused" : "Collected directly instead of fused"}</span>
              )}
            </div>
          </div>

          <IconButton
            variant="danger"
            size="md"
            onClick={() => onRemove(override.shardId)}
            aria-label={`Remove alternative for ${outputShard?.name || override.shardId}`}
            title="Remove this alternative"
          >
            <Trash2 />
          </IconButton>
        </div>
      </div>
    );
  };

  return (
    <ModalDialog labelledBy="active-alternatives-title" onClose={onClose} maxWidth="max-w-2xl">
      <DialogFrame
        id="active-alternatives-title"
        title="Active Alternatives"
        onClose={onClose}
        footer={
          <>
            <span className="mr-auto self-center text-secondary text-fg-muted tabular-nums">
              {recipeOverrides.length} alternative{recipeOverrides.length !== 1 ? "s" : ""} set
            </span>
            {recipeOverrides.length > 0 && (
              <KitButton variant="danger" size="md" onClick={handleRemoveAll}>
                Remove All
              </KitButton>
            )}
            <KitButton size="md" onClick={onClose}>
              Close
            </KitButton>
          </>
        }
      >
        {recipeOverrides.length === 0 ? (
          <div className={EMPTY_STATE}>
            <div>No alternatives set.</div>
            <div className="mt-1 text-secondary text-fg-meta">Click a shard in the fusion tree to pick a different recipe for it.</div>
          </div>
        ) : (
          <div className="space-y-3">{recipeOverrides.map(renderOverride)}</div>
        )}
      </DialogFrame>
    </ModalDialog>
  );
};
