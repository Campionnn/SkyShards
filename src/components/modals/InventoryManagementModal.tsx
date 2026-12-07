import { type KeyboardEvent, useEffect, useMemo, useState, type WheelEvent } from "react";
import { RefreshCw, User, AlertTriangle, Check, Eye, EyeOff, Package, Trash2 } from "lucide-react";
import { cn, DialogFrame, Dropdown, IconButton, KitButton, KitInput, MenuItem, ModalDialog, TabPanel, Tabs } from "../ui";
import { hypixelService } from "../../services";
import type { HypixelProfileResponse, ProfileData } from "../../services";
import { useShards } from "../../hooks";
import { setProfileMeta, useYou } from "../../features/profile";
import { ShardLabel } from "../../features/shard";
import { compareShardKeys, getRarityColor, getShardSearchText, shardIconUrl, sortByShardKey, type HypixelProfileMeta } from "../../utilities";
import { LEVELED_SHARDS, fusedCountToTierLevel, maxQuantityForRarity, type ShardLevelKey } from "../../constants";
import { useShardDescriptions } from "../../data/useShardDescriptions";
import type { CalculationFormData } from "../../schemas";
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
  /** The leveled shards' levels, derived from the imported profile's attributes. */
  onShardLevelsImport?: (levels: Partial<Pick<CalculationFormData, ShardLevelKey>>) => void;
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

/**
 * The profile to import first: the one Hypixel marks selected (the player's active profile), else the server's pick,
 * else the newest shard capture (`last_save`, only an activity hint: it is not a save time).
 */
const defaultProfile = (data: HypixelProfileResponse): ProfileData | undefined =>
  data.profiles.find(({ profile }) => profile.selected === true) ??
  data.profiles.find(({ profile }) => profile.profile_id === data.selected_profile_id) ??
  data.profiles.reduce<ProfileData | undefined>(
    (prev, curr) => (prev === undefined || curr.profile.last_save > prev.profile.last_save ? curr : prev),
    undefined,
  );

/** "Banana (ironman) · active": the mode as Hypixel names it, and which profile is the active one. */
const profileLabel = (profile: ProfileData["profile"]) =>
  `${profile.cute_name}${profile.game_mode ? ` (${profile.game_mode})` : ""}${profile.selected ? " · active" : ""}`;

const LockFilterDropdown = ({ value, onChange }: { value: LockFilter; onChange: (value: LockFilter) => void }) => (
  <Dropdown
    label={`Progress: ${LOCK_FILTER_LABELS[value]}`}
    width={176}
    className="h-8 shrink-0 gap-2 px-2.5"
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
 * Imports a player's shards and attribute levels from Hypixel, and lets them edit
 * quantities, exclude owned shards, and jump to an attribute to finish maxing it.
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
  onShardLevelsImport,
}: InventoryManagementModalProps) => {
  const { shards } = useShards();
  const [activeTab, setActiveTab] = useState<TabType>("shards");

  // Shards tab filters
  const [shardsQuery, setShardsQuery] = useState("");
  const [shardsRarity, setShardsRarity] = useState("all");

  // Attributes tab filters
  const [attrsQuery, setAttrsQuery] = useState("");
  const [attrsRarity, setAttrsRarity] = useState("all");
  const [attrsLockFilter, setAttrsLockFilter] = useState<LockFilter>("both");

  // Profile import
  const profileMeta = useYou((you) => you.profileMeta);
  const [username, setUsername] = useState(() => profileMeta?.username ?? "");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<HypixelProfileResponse | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);

  // Reset transient state when the modal opens or closes.
  useEffect(() => {
    if (open) {
      setError(null);
      setImportSuccess(false);
    } else {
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
  // The active profile first, then the most recent shard capture first.
  const sortedProfiles = useMemo(() => {
    if (!profileData) return [];
    return [...profileData.profiles].sort(
      (a, b) => Number(b.profile.selected === true) - Number(a.profile.selected === true) || b.profile.last_save - a.profile.last_save,
    );
  }, [profileData]);

  // Replace the inventory and attributes with the profile's, and derive the leveled shards' levels.
  const importProfileData = (profile: ProfileData, playerName: string) => {
    const levelOf = (shardId: string) => profile.attributes.find((attr) => attr.id.toUpperCase() === shardId.toUpperCase())?.level ?? 0;
    const levels: Partial<Pick<CalculationFormData, ShardLevelKey>> = Object.fromEntries(
      LEVELED_SHARDS.map(({ shardId, rarity, key }) => [key, fusedCountToTierLevel(levelOf(shardId), rarity)]),
    );
    onShardLevelsImport?.(levels);

    onInventoryChange(new Map(profile.shards.filter((shard) => shard.amount > 0).map((shard) => [shard.id, shard.amount])));
    onOwnedAttributesChange(new Map(profile.attributes.filter((attr) => attr.level > 0).map((attr) => [attr.id, attr.level])));

    const { profile_id: profileId, cute_name: profileName, game_mode: gameMode } = profile.profile;
    // The levels persist with the import (not with Auto Save, A10). Values an earlier import of this same profile set
    // stay recorded; another player or profile starts afresh.
    const previous = profileMeta?.username.toLowerCase() === playerName.toLowerCase() && profileMeta.profileId === profileId ? profileMeta.fields : undefined;
    const fields = onShardLevelsImport ? { ...previous, ...levels } : previous;
    const meta: HypixelProfileMeta = { username: playerName, profileName, lastImportTime: Date.now(), profileId, gameMode, ...(fields && { fields }) };
    setProfileMeta(meta);
    setImportSuccess(true);
  };
  // Handle import button click
  const handleImport = async () => {
    if (!username.trim()) return;

    setIsLoading(true);
    setError(null);
    setImportSuccess(false);

    try {
      const data = await hypixelService.fetchPlayerProfile(username.trim());
      setProfileData(data);

      const profile = defaultProfile(data);
      if (!profile) {
        setError("No SkyBlock profiles found for this player");
        return;
      }

      setSelectedProfileId(profile.profile.profile_id);
      importProfileData(profile, data.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch profile");
    } finally {
      setIsLoading(false);
    }
  };

  // Handle profile change from dropdown
  const handleProfileChange = (profileId: string) => {
    setSelectedProfileId(profileId);
    if (profileData) {
      const profile = profileData.profiles.find((p) => p.profile.profile_id === profileId);
      if (profile) {
        importProfileData(profile, profileData.username);
      }
    }
  };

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
  const handleClearAll = () => {
    if (confirm("Are you sure you want to clear all inventory data?")) {
      onInventoryChange(new Map());
      onOwnedAttributesChange(new Map());
      onDisabledShardsChange(new Set());
      setProfileMeta(null);
      setUsername("");
      setProfileData(null);
      setSelectedProfileId(null);
      setImportSuccess(false);
    }
  };

  if (!open) return null;

  const selectedProfile = sortedProfiles.find(({ profile }) => profile.profile_id === selectedProfileId)?.profile;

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
            {/* Import */}
            <div className="flex gap-2">
              <label className="relative min-w-0 flex-1">
                <User aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-meta" />
                <KitInput
                  type="text"
                  placeholder="Minecraft username..."
                  aria-label="Minecraft username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleImport()}
                  className="w-full pl-8"
                />
              </label>
              <KitButton variant="accent" size="md" onClick={handleImport} disabled={!username.trim() || isLoading}>
                <RefreshCw className={cn(isLoading && "animate-spin motion-reduce:animate-none")} />
                <span>{isLoading ? "Importing..." : "Import"}</span>
              </KitButton>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-control border border-problem/25 bg-problem/5 px-2.5 py-2 text-secondary text-problem"
              >
                <AlertTriangle aria-hidden className="size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {importSuccess && profileData && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-gain/25 bg-gain/5 px-2.5 py-1.5">
                <span role="status" className="flex items-center gap-2 text-secondary text-fg-body">
                  <Check aria-hidden className="size-4 shrink-0 text-gain" />
                  <span>
                    Imported from <span className="font-medium text-fg">{profileMeta?.profileName}</span>
                  </span>
                </span>
                {sortedProfiles.length > 1 && (
                  <Dropdown
                    label={`Profile: ${selectedProfile ? profileLabel(selectedProfile) : "none"}`}
                    width={280}
                    align="end"
                    className="max-w-full text-secondary"
                    button={<span className="truncate">{selectedProfile ? profileLabel(selectedProfile) : ""}</span>}
                  >
                    {(close) =>
                      sortedProfiles.map(({ profile }) => (
                        <MenuItem
                          key={profile.profile_id}
                          checked={profile.profile_id === selectedProfileId}
                          onSelect={() => {
                            handleProfileChange(profile.profile_id);
                            close();
                          }}
                        >
                          {profileLabel(profile)}
                        </MenuItem>
                      ))
                    }
                  </Dropdown>
                )}
              </div>
            )}

            <Tabs<TabType>
              value={activeTab}
              onChange={setActiveTab}
              idPrefix={TABS_ID}
              label="Inventory"
              // Sits on the toolbar's bottom edge: the toolbar's own line is the tab line.
              className="-mb-3 border-b-0"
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
            ) : (
              <div className="mr-auto text-secondary text-fg-muted">
                {profileMeta && (
                  <span>
                    Last imported: {profileMeta.username} ({profileMeta.profileName}) - {new Date(profileMeta.lastImportTime).toLocaleDateString()}
                  </span>
                )}
              </div>
            )}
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
                    <p className="mt-1 text-secondary text-fg-meta">Enter your username above to import</p>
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
                          className="h-7 w-full tabular-nums"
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
