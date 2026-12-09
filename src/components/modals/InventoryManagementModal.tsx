import { type KeyboardEvent, useEffect, useMemo, useState, type WheelEvent } from "react";
import { Check, Eye, EyeOff, Package, Trash2 } from "lucide-react";
import { cn, DialogFrame, Dropdown, IconButton, KitButton, KitInput, MenuItem, ModalDialog, TabPanel, Tabs, useToast } from "../ui";
import { useShards } from "../../hooks";
import { getYouSnapshot, plural, setProfileMeta } from "../../features/profile";
// By file: the import barrel pulls in the session and the mapping (DataService); the entry only opens the dialog.
import { ImportEntry } from "../../features/import/ImportEntry";
import { setLastUndo } from "../../features/import/importHost";
import { ShardLabel } from "../../features/shard";
import { compareShardKeys, getRarityColor, getShardSearchText, shardIconUrl, sortByShardKey } from "../../utilities";
import { maxQuantityForRarity } from "../../constants";
import { useShardDescriptions } from "../../data/useShardDescriptions";
import { RarityFilter, ResetFiltersButton, SearchInput } from "./shardPicker";
import { searchShards } from "./shardSearch";
import { EMPTY_STATE, STATIC_ROW } from "./styles";

interface InventoryManagementModalProps {
  open: boolean;
  onClose: () => void;
  inventory: Map<string, number>;
  ownedAttributes: Map<string, number>;
  onInventoryChange: (inventory: Map<string, number>) => void;
  onOwnedAttributesChange: (attributes: Map<string, number>) => void;
  disabledShards: Set<string>;
  onDisabledShardsChange: (disabled: Set<string>) => void;
  onShardClick?: (shardKey: string) => void;
}

type TabType = "shards" | "attributes";
type LockFilter = "both" | "unlocked" | "capped";

const LOCK_FILTER_LABELS: Record<LockFilter, string> = { both: "All", unlocked: "In Progress", capped: "Completed" };

const RARITY_BY_PREFIX: Record<string, string> = { C: "common", U: "uncommon", R: "rare", E: "epic" };

const TABS_ID = "inventory-tabs";

// Number inputs here are edited by typing only: no scroll-wheel or arrow-key nudges.
const blurOnWheel = (e: WheelEvent<HTMLInputElement>) => e.currentTarget.blur();
const blockArrowKeys = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") e.preventDefault();
};

const LockFilterDropdown = ({ value, onChange }: { value: LockFilter; onChange: (value: LockFilter) => void }) => (
  <Dropdown
    label={`Progress: ${LOCK_FILTER_LABELS[value]}`}
    width={176}
    className="h-8 shrink-0 gap-2 px-2.5 pointer-coarse:h-11"
    button={<span className="whitespace-nowrap">{LOCK_FILTER_LABELS[value]}</span>}
  >
    {(close) =>
      (Object.keys(LOCK_FILTER_LABELS) as LockFilter[]).map((option) => (
        <MenuItem
          key={option}
          checked={value === option}
          onSelect={() => {
            onChange(option);
            close();
          }}
        >
          {LOCK_FILTER_LABELS[option]}
        </MenuItem>
      ))
    }
  </Dropdown>
);

/**
 * The player's shards and attribute levels: edit quantities, exclude owned shards, jump to an attribute to finish maxing
 * it. "Import from Hypixel" in the toolbar is the shared entry (features/import, IMP-09): it opens the import dialog on top
 * of this one, which writes the You store, so this dialog shows the import at once.
 */
export const InventoryManagementModal = ({
  open,
  onClose,
  inventory,
  ownedAttributes,
  onInventoryChange,
  onOwnedAttributesChange,
  disabledShards,
  onDisabledShardsChange,
  onShardClick,
}: InventoryManagementModalProps) => {
  const { shards } = useShards();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<TabType>("shards");

  // Shards tab filters
  const [shardsQuery, setShardsQuery] = useState("");
  const [shardsRarity, setShardsRarity] = useState("all");

  // Attributes tab filters
  const [attrsQuery, setAttrsQuery] = useState("");
  const [attrsRarity, setAttrsRarity] = useState("all");
  const [attrsLockFilter, setAttrsLockFilter] = useState<LockFilter>("both");

  // Reset transient state when the modal opens or closes.
  useEffect(() => {
    if (!open) {
      setShardsQuery("");
      setAttrsQuery("");
    }
  }, [open]);

  // Unfiltered, the tab lists only what the player owns.
  const isShardsFiltered = shardsQuery.trim() !== "" || shardsRarity !== "all";
  const filteredShards = useMemo(
    () => (isShardsFiltered ? searchShards(shards, shardsQuery, shardsRarity) : shards.filter((s) => inventory.has(s.id)).sort(sortByShardKey)),
    [isShardsFiltered, shards, shardsQuery, shardsRarity, inventory],
  );

  const shardsById = useMemo(() => new Map(shards.map((shard) => [shard.id, shard])), [shards]);
  const descriptions = useShardDescriptions();

  // Every attribute, owned or not: highest level first, then in key order.
  const attributesList = useMemo(
    () =>
      Object.entries(descriptions ?? {})
        .map(([id, desc]) => {
          const rarity = RARITY_BY_PREFIX[id[0].toUpperCase()] ?? "legendary";
          const level = ownedAttributes.get(id) ?? 0;
          const max = maxQuantityForRarity(rarity);
          return { id, rarity, title: desc.title, shardName: shardsById.get(id)?.name ?? "", level, max, capped: level >= max };
        })
        // compareShardKeys orders by (rarity, base number, "-N" suffix), so a
        // duplicate-placeholder id like "U17-1" sorts right after its base "U17".
        .sort((a, b) => b.level - a.level || compareShardKeys(a.id, b.id)),
    [descriptions, ownedAttributes, shardsById],
  );

  // Search covers the attribute title, shard key, shard name, family, type and description.
  const filteredAttributes = useMemo(() => {
    const q = attrsQuery.trim() ? attrsQuery.toLowerCase() : "";
    return attributesList.filter((attr) => {
      if (attrsRarity !== "all" && attr.rarity !== attrsRarity) return false;
      if ((attrsLockFilter === "capped" && !attr.capped) || (attrsLockFilter === "unlocked" && attr.capped)) return false;
      if (!q) return true;
      const shard = shardsById.get(attr.id);
      return (
        attr.title.toLowerCase().includes(q) ||
        attr.id.toLowerCase().includes(q) ||
        attr.shardName.toLowerCase().includes(q) ||
        (shard?.family?.toLowerCase().includes(q) ?? false) ||
        (shard?.type?.toLowerCase().includes(q) ?? false) ||
        getShardSearchText(attr.id).includes(q)
      );
    });
  }, [attributesList, attrsQuery, attrsRarity, attrsLockFilter, shardsById]);
  const handleInventoryChange = (shardId: string, value: string) => {
    const qty = parseInt(value, 10);
    const next = new Map(inventory);
    if (isNaN(qty) || qty <= 0) next.delete(shardId);
    else next.set(shardId, qty);
    onInventoryChange(next);
  };

  const setShardsDisabled = (ids: string[], disabled: boolean) => {
    const next = new Set(disabledShards);
    for (const id of ids) {
      if (disabled) next.add(id);
      else next.delete(id);
    }
    onDisabledShardsChange(next);
  };
  /**
   * Clears at once, then offers Undo in a toast (principles: Undo instead of confirm()). Undo puts back exactly what was
   * cleared: the shards, the attribute levels, the excluded shards and the import's summary. The import's own "Undo
   * import" stays forgotten (it would restore the state from before that import, on top of the cleared one).
   */
  const handleClearAll = () => {
    const before = { inventory, ownedAttributes, disabledShards, profileMeta: getYouSnapshot().profileMeta };
    onInventoryChange(new Map());
    onOwnedAttributesChange(new Map());
    onDisabledShardsChange(new Set());
    setProfileMeta(null);
    // An "Undo import" would put the cleared import back: forget it.
    setLastUndo(null);
    toast({
      title: "Cleared your inventory",
      description: `${plural(before.inventory.size, "shard")} · ${plural(before.ownedAttributes.size, "attribute")}`,
      variant: "info",
      action: {
        label: "Undo",
        onClick: () => {
          onInventoryChange(new Map(before.inventory));
          onOwnedAttributesChange(new Map(before.ownedAttributes));
          onDisabledShardsChange(new Set(before.disabledShards));
          setProfileMeta(before.profileMeta);
        },
      },
    });
    // The trash button goes away with the data: keep focus in the dialog, on the selected tab.
    requestAnimationFrame(() => document.getElementById(`${TABS_ID}-tab-${activeTab}`)?.focus());
  };

  if (!open) return null;

  return (
    <ModalDialog labelledBy="inventory-management-title" onClose={onClose} maxWidth="max-w-3xl">
      <DialogFrame
        id="inventory-management-title"
        title="Inventory"
        onClose={onClose}
        actions={
          (inventory.size > 0 || ownedAttributes.size > 0) && (
            <IconButton
              variant="ghost"
              size="md"
              aria-label="Clear all inventory"
              onClick={handleClearAll}
              className="text-problem hover:bg-problem/10 hover:text-problem"
            >
              <Trash2 />
            </IconButton>
          )
        }
        toolbar={
          <>
            {/* Import from Hypixel (IMP-09): the summary + Import again, or the button that opens the import dialog. */}
            <ImportEntry variant="inventory" />

            <Tabs<TabType>
              value={activeTab}
              onChange={setActiveTab}
              idPrefix={TABS_ID}
              label="Inventory"
              // Sits on the toolbar's bottom edge: the toolbar's own line is the tab line.
              className="-mb-3 border-b-0"
              tabClassName="pointer-coarse:min-h-11"
              items={[
                { value: "shards", label: "Shards", count: inventory.size },
                { value: "attributes", label: "Attributes", count: ownedAttributes.size },
              ]}
            />
          </>
        }
        footer={
          <>
            {activeTab === "shards" ? (
              <div className="mr-auto flex gap-2">
                <KitButton
                  size="md"
                  onClick={() =>
                    setShardsDisabled(
                      filteredShards.map((shard) => shard.id),
                      false,
                    )
                  }
                  disabled={filteredShards.length === 0}
                >
                  Select All
                </KitButton>
                <KitButton
                  variant="ghost"
                  size="md"
                  onClick={() =>
                    setShardsDisabled(
                      filteredShards.map((shard) => shard.id),
                      true,
                    )
                  }
                  disabled={filteredShards.length === 0}
                >
                  Clear All
                </KitButton>
              </div>
            ) : null}
            <KitButton size="md" onClick={onClose}>
              Close
            </KitButton>
          </>
        }
      >
        {activeTab === "shards" && (
          <TabPanel idPrefix={TABS_ID} value="shards" className="space-y-3">
            <div className="flex gap-2">
              <SearchInput value={shardsQuery} onChange={setShardsQuery} placeholder="Search shards..." />
              <RarityFilter value={shardsRarity} onChange={setShardsRarity} />
              <ResetFiltersButton
                onClick={() => {
                  setShardsQuery("");
                  setShardsRarity("all");
                }}
              />
            </div>

            <div className="text-secondary tabular-nums text-fg-muted">
              {isShardsFiltered
                ? `Showing ${filteredShards.length} of ${shards.length} shards`
                : `${inventory.size} shard${inventory.size !== 1 ? "s" : ""} in inventory`}
            </div>

            {filteredShards.length === 0 ? (
              <div className={EMPTY_STATE}>
                {isShardsFiltered ? (
                  <p>No shards match your search</p>
                ) : (
                  <>
                    <Package aria-hidden className="mx-auto mb-2 size-8 text-fg-meta" />
                    <p>No shards in inventory</p>
                    <p className="mt-1 text-secondary text-fg-meta">Import from Hypixel above, or search to add them by hand</p>
                  </>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {filteredShards.map((shard) => {
                  const owned = inventory.get(shard.id) ?? 0;
                  const disabled = disabledShards.has(shard.id);

                  return (
                    <div key={shard.id} className={cn(STATIC_ROW, "space-y-2 p-2", disabled && "opacity-50")}>
                      <div className="flex items-center gap-2">
                        <ShardLabel shard={shard} interactive={false} truncate classNames={{ root: "flex-1 gap-2" }} />
                        <IconButton
                          onClick={() => setShardsDisabled([shard.id], !disabled)}
                          aria-label={`${disabled ? "Enable" : "Disable"} ${shard.name}`}
                          title={disabled ? "Enable shard" : "Disable shard"}
                        >
                          {disabled ? <EyeOff /> : <Eye />}
                        </IconButton>
                      </div>

                      <label className="block">
                        <span className="mb-1 block text-meta text-fg-meta">Qty</span>
                        <KitInput
                          type="number"
                          min="0"
                          value={owned === 0 ? "" : owned}
                          onChange={(e) => handleInventoryChange(shard.id, e.target.value)}
                          onWheel={blurOnWheel}
                          onKeyDown={blockArrowKeys}
                          placeholder="0"
                          className="h-7 w-full tabular-nums pointer-coarse:h-11"
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            )}
          </TabPanel>
        )}

        {activeTab === "attributes" && (
          <TabPanel idPrefix={TABS_ID} value="attributes" className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="flex min-w-48 flex-1">
                <SearchInput value={attrsQuery} onChange={setAttrsQuery} placeholder="Search attributes..." />
              </div>
              <div className="flex gap-2">
                <RarityFilter value={attrsRarity} onChange={setAttrsRarity} />
                <LockFilterDropdown value={attrsLockFilter} onChange={setAttrsLockFilter} />
                <ResetFiltersButton
                  onClick={() => {
                    setAttrsQuery("");
                    setAttrsRarity("all");
                    setAttrsLockFilter("both");
                  }}
                />
              </div>
            </div>

            <div className="text-secondary tabular-nums text-fg-muted">
              Showing {filteredAttributes.length} of {attributesList.length} attributes
            </div>

            {filteredAttributes.length === 0 ? (
              <div className={EMPTY_STATE}>
                <p>No attributes match your search</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {filteredAttributes.map((attr) => {
                  const owned = attr.level > 0;
                  const percentage = owned ? Math.min(100, Math.round((attr.level / attr.max) * 100)) : 0;
                  const body = (
                    <>
                      <span className="flex items-center gap-1.5">
                        <span className="relative shrink-0">
                          <img src={shardIconUrl(attr.id)} alt={attr.title} className="size-8 object-contain" loading="lazy" />
                          {attr.capped && (
                            <span
                              aria-label="Maxed"
                              className="absolute -top-1 -right-1 grid size-3.5 place-items-center rounded-full bg-gain text-surface-page"
                            >
                              <Check aria-hidden className="size-2.5" strokeWidth={4} />
                            </span>
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className={cn("block truncate text-secondary font-medium", getRarityColor(attr.rarity))}>{attr.title}</span>
                          {attr.shardName && <span className="block truncate text-meta text-fg-meta">{attr.shardName}</span>}
                        </span>
                      </span>

                      <span className="block">
                        <span className="mb-1 flex items-center justify-between">
                          <span className="text-label uppercase text-fg-meta">Level</span>
                          <span className={cn("text-secondary font-semibold tabular-nums", owned ? "text-fg" : "text-fg-meta")}>
                            {attr.level}/{attr.max}
                          </span>
                        </span>
                        <span className="block h-1 w-full overflow-hidden rounded-full bg-surface-hover">
                          <span className={cn("block h-full rounded-full", attr.capped ? "bg-gain" : "bg-fg-muted")} style={{ width: `${percentage}%` }} />
                        </span>
                      </span>
                    </>
                  );
                  const card = cn(STATIC_ROW, "block w-full space-y-1.5 p-2 text-left", !owned && "opacity-40");

                  // Clickable when the page can target it: it becomes the calculator's target and the dialog closes.
                  return onShardClick ? (
                    <button
                      key={attr.id}
                      type="button"
                      onClick={() => {
                        onShardClick(attr.id);
                        onClose();
                      }}
                      className={cn(
                        card,
                        "focus-ring cursor-pointer transition-colors duration-(--duration-hover) hover:border-line-strong hover:bg-surface-hover",
                      )}
                    >
                      {body}
                    </button>
                  ) : (
                    <div key={attr.id} className={card}>
                      {body}
                    </div>
                  );
                })}
              </div>
            )}
          </TabPanel>
        )}
      </DialogFrame>
    </ModalDialog>
  );
};
