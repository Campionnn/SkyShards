import { LinkButton, RemovableChip, useToast } from "../../../components/ui";
import type { RecipeOverride } from "../../../types/types";
import { useCalculator } from "../context";
import { plural } from "../format";
import { PinText } from "./RowParts";
import { useTreeState } from "./treeState";

// Pinned recipes (mockup-spec §3): "Pinned" + one chip per pin ("Caiman ← 2x Alligator + 5x Ghost", its text inspects the
// shard, ✕ unpins) + "Reset all" ("Removed N pins" + Undo), above the tree; the same chips list the pins in the idle
// inspector rail.

/** One pin as a chip: the recipe (press = inspect the shard) and ✕ (back to the cheapest way). */
export const PinChip = ({ override }: { override: RecipeOverride }) => {
  const { labels } = useCalculator();
  const { select, unpin, sel } = useTreeState();
  const name = labels[override.shardId]?.name ?? override.shardId;
  return (
    <RemovableChip
      selected
      onClick={() => select(override.shardId, "tree")}
      label={`${name}: pinned recipe, show other ways`}
      onRemove={() => unpin(override.shardId)}
      removeLabel={`Unpin ${name}`}
      className={sel === override.shardId ? "border-select/70" : undefined}
    >
      <PinText override={override} />
    </RemovableChip>
  );
};

/** Above the tree while recipes are pinned. */
export const PinnedBar = () => {
  const { overrides, setOverrides } = useCalculator();
  const { unpinAll } = useTreeState();
  const { toast } = useToast();
  if (overrides.length === 0) return null;
  const resetAll = () => {
    const removed = overrides;
    unpinAll();
    toast({
      title: `Removed ${plural(removed.length, "pin")}`,
      // Undo puts them back in front of any pin made since (a shard's first pin wins).
      action: { label: "Undo", onClick: () => setOverrides((now) => [...removed, ...now.filter((o) => !removed.some((r) => r.shardId === o.shardId))]) },
    });
  };
  return (
    <div role="group" aria-label="Pinned recipes" className="mb-3 flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-secondary text-fg-meta">Pinned</span>
      {overrides.map((override) => (
        <PinChip key={override.shardId} override={override} />
      ))}
      <LinkButton onClick={resetAll} className="ml-1 pointer-coarse:min-h-11">
        Reset all
      </LinkButton>
    </div>
  );
};
