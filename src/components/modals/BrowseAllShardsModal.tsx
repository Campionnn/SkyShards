import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { DialogFrame, ModalDialog } from "../ui";
import { shardIconUrl } from "../../utilities";
import { ShardLabel } from "../../features/shard";
import type { Shard } from "../../types/types";
import { RarityFilter, ResetFiltersButton, SearchInput } from "./shardPicker";
import { searchShards } from "./shardSearch";
import { EMPTY_STATE } from "./styles";

interface BrowseAllShardsModalProps {
  isOpen: boolean;
  onClose: () => void;
  shards: Shard[];
  onSelectShard: (shard: Shard) => void;
}

export const BrowseAllShardsModal = ({ isOpen, onClose, shards, onSelectShard }: BrowseAllShardsModalProps) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [rarityFilter, setRarityFilter] = useState("all");

  useEffect(() => {
    if (!isOpen) setSearchQuery("");
  }, [isOpen]);

  const filteredShards = useMemo(() => searchShards(shards, searchQuery, rarityFilter), [shards, searchQuery, rarityFilter]);

  if (!isOpen) return null;

  return (
    <ModalDialog labelledBy="browse-all-shards-title" onClose={onClose} maxWidth="max-w-5xl">
      <DialogFrame
        id="browse-all-shards-title"
        title="Browse All Shards"
        onClose={onClose}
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
            <div className="text-secondary tabular-nums text-fg-muted">
              Showing {filteredShards.length} of {shards.length} shards
            </div>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filteredShards.map((shard) => (
            <button
              key={shard.id}
              type="button"
              onClick={() => {
                onSelectShard(shard);
                onClose();
              }}
              className="focus-ring flex cursor-pointer items-center gap-2 rounded-control border border-line bg-surface-card p-2.5 text-left transition-colors duration-(--duration-hover) hover:border-line-strong hover:bg-surface-hover"
            >
              <img src={shardIconUrl(shard.id)} alt={shard.name} className="size-7 shrink-0 object-contain" loading="lazy" />
              <span className="min-w-0 flex-1">
                {/* Static: the card picks the shard. */}
                <ShardLabel shard={shard} interactive={false} icon={false} truncate classNames={{ root: "flex" }} />
                <span className="block truncate text-secondary text-fg-muted">
                  {shard.id} • {shard.family} • {shard.type}
                </span>
              </span>
            </button>
          ))}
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
