import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Check } from "lucide-react";
import { shardIconUrl } from "../../utilities";
import { ShardLabel } from "../../features/shard";
import type { Shard } from "../../types/types";
import { maxQuantityForRarity } from "../../constants";
import { cn, DialogFrame, KitButton, KitInput, ModalDialog, Switch } from "../ui";
import { RarityFilter, ResetFiltersButton, SearchInput } from "./shardPicker";
import { searchShards } from "./shardSearch";
import { EMPTY_STATE } from "./styles";

interface MultiSelectShardModalProps {
  isOpen: boolean;
  onClose: () => void;
  shards: Shard[];
  onDone: (selectedShards: Array<{ shard: Shard; quantity: number }>) => void;
  initialSelections?: Map<string, number>; // Map of shard key to quantity
  ownedAttributes?: Map<string, number>; // Map of shard key to attribute level (fused count)
}

const EMPTY_MAP = new Map<string, number>();

/** Multi-shard mode's picker: choose shards and how many of each to make. */
export const MultiSelectShardModal = ({
  isOpen,
  onClose,
  shards,
  onDone,
  initialSelections = EMPTY_MAP,
  ownedAttributes = EMPTY_MAP,
}: MultiSelectShardModalProps) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [selections, setSelections] = useState<Map<string, number>>(new Map(initialSelections));
  const [showSelectedFirst, setShowSelectedFirst] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Reset search when modal closes
  useEffect(() => {
    if (!isOpen) {
      setSearchQuery("");
    }
  }, [isOpen]);

  // Update selections when initialSelections changes and modal opens
  useEffect(() => {
    if (isOpen) {
      setSelections(new Map(initialSelections));
    }
  }, [isOpen, initialSelections]);

  const filteredShards = useMemo(() => {
    const sorted = searchShards(shards, searchQuery, rarityFilter);

    // If showSelectedFirst is enabled, separate selected and unselected shards
    if (showSelectedFirst) {
      const selected = sorted.filter((shard) => selections.has(shard.id));
      const unselected = sorted.filter((shard) => !selections.has(shard.id));
      return [...selected, ...unselected];
    }

    return sorted;
  }, [shards, searchQuery, rarityFilter, showSelectedFirst, selections]);

  const toggleShard = (shard: Shard) => {
    const scrollPos = scrollContainerRef.current?.scrollTop || 0;

    setSelections((prev) => {
      const next = new Map(prev);
      if (next.has(shard.id)) next.delete(shard.id);
      else next.set(shard.id, maxQuantityForRarity(shard.rarity));
      return next;
    });

    // Selected-first reorders the list under the cursor; keep the scroll position.
    if (showSelectedFirst) {
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = scrollPos;
      });
    }
  };

  const updateQuantity = (shardKey: string, quantity: number) => {
    if (quantity > 0) setSelections((prev) => new Map(prev).set(shardKey, quantity));
  };

  const handleSelectAll = () => setSelections(new Map(shards.map((shard) => [shard.id, maxQuantityForRarity(shard.rarity)])));

  // Every shard not yet maxed, for the quantity still needed to max it.
  const handleSelectMissing = () => {
    setSelections((prev) => {
      const next = new Map(prev);
      for (const shard of shards) {
        const needed = maxQuantityForRarity(shard.rarity) - (ownedAttributes.get(shard.id) ?? 0);
        if (needed > 0) next.set(shard.id, needed);
        else next.delete(shard.id);
      }
      return next;
    });
  };

  const handleDone = () => {
    const shardsById = new Map(shards.map((shard) => [shard.id, shard]));
    onDone(Array.from(selections, ([key, quantity]) => ({ shard: shardsById.get(key)!, quantity })).filter((item) => item.shard));
  };

  const totalSelected = Array.from(selections.values()).reduce((sum, qty) => sum + qty, 0);
  if (!isOpen) return null;

  return (
    <ModalDialog labelledBy="multi-select-shard-title" onClose={onClose} maxWidth="max-w-5xl">
      <DialogFrame
        id="multi-select-shard-title"
        title={
          <span className="flex flex-col">
            Select Shards
            <span className="text-secondary font-normal tabular-nums text-fg-muted">
              {selections.size} shard{selections.size !== 1 ? "s" : ""} selected
            </span>
          </span>
        }
        onClose={onClose}
        bodyRef={scrollContainerRef}
        toolbar={
          <>
            <div className="flex gap-2">
              <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search shards..." autoFocus />
              <RarityFilter value={rarityFilter} onChange={setRarityFilter} />
              <ResetFiltersButton
                onClick={() => {
                  setSearchQuery("");
                  setRarityFilter("all");
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="text-secondary tabular-nums text-fg-muted">
                Showing {filteredShards.length} of {shards.length} shards
              </span>
              <Switch label="Show Selected First" showLabel labelSide="start" checked={showSelectedFirst} onChange={setShowSelectedFirst} />
            </div>
          </>
        }
        footer={
          <>
            <div className="mr-auto flex flex-wrap gap-2">
              <KitButton size="md" onClick={handleSelectAll}>
                Select All
              </KitButton>
              <KitButton size="md" onClick={handleSelectMissing} title="Select all shards not yet maxed, with the quantity still needed to reach max">
                Select Missing
              </KitButton>
              <KitButton variant="ghost" size="md" onClick={() => setSelections(new Map())} disabled={selections.size === 0}>
                Clear All
              </KitButton>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-secondary tabular-nums text-fg-muted">
                Total: {totalSelected} shard{totalSelected !== 1 ? "s" : ""}
              </span>
              <KitButton variant="primary" size="md" onClick={handleDone} disabled={selections.size === 0}>
                Show Materials
              </KitButton>
            </div>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filteredShards.map((shard) => {
            const isSelected = selections.has(shard.id);
            const quantity = selections.get(shard.id) || 1;
            return (
              <div
                key={shard.id}
                className={cn(
                  "flex items-center rounded-control border transition-colors duration-(--duration-hover)",
                  isSelected ? "border-select/60 bg-select/10" : "border-line bg-surface-card hover:border-line-strong hover:bg-surface-hover",
                )}
              >
                {/* The whole card toggles (a real button); the quantity box sits beside it. */}
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggleShard(shard)}
                  className="focus-ring flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch rounded-control p-2.5 text-left"
                >
                  <span className="relative shrink-0">
                    <img src={shardIconUrl(shard.id)} alt={shard.name} className="size-7 object-contain" loading="lazy" />
                    {isSelected && (
                      <span className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full border border-surface-panel bg-select text-surface-page">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    {/* Static: the card toggles the shard. */}
                    <ShardLabel shard={shard} interactive={false} icon={false} truncate classNames={{ root: "flex" }} />
                    <span className="block truncate text-secondary text-fg-muted">
                      {shard.family} • {shard.type}
                    </span>
                  </span>
                </button>
                {isSelected && (
                  <KitInput
                    type="number"
                    min="1"
                    value={quantity}
                    aria-label={`${shard.name} quantity`}
                    onChange={(e) => updateQuantity(shard.id, parseInt(e.target.value) || 1)}
                    onFocus={(e) => e.target.select()}
                    className="mr-2 w-14 shrink-0 px-1.5 text-center tabular-nums pointer-coarse:h-11"
                  />
                )}
              </div>
            );
          })}
        </div>

        {filteredShards.length === 0 && (
          <div className={EMPTY_STATE}>
            <Search aria-hidden className="mx-auto mb-4 size-12 text-fg-meta" />
            <p>No shards found matching "{searchQuery}"</p>
          </div>
        )}
      </DialogFrame>
    </ModalDialog>
  );
};
