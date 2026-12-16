import { useState } from "react";
import { cn, InfoHint, KitButton, KitLabel, KitTooltip, NumberField, Switch } from "../../../components/ui";
import { DEFAULT_SPARE_VALUE_PERCENT, loadSpareValuePercent, saveSpareValuePercent } from "../../../utilities";
import { useCalculator } from "../context";
import { inventoryMeta } from "./values";

// INVENTORY (mockup-spec §2.5; replaces InventoryPanel + CalculatorForm's Use Inventory / Value of spare shards): the meta
// "5 types · 8 attributes" (or "No inventory imported"), Use Inventory + its help (approved rewrite, decision 14), Value of
// spare shards while Use Inventory is on (its value shown; disabled with the reason on Normal), Manage Inventory · Optimize
// Inventory (disabled with "Import an inventory and attributes first"). Phones: one line (Use Inventory + the meta), then
// both buttons at 44 px.

const USE_INVENTORY_HINT =
  "Plans with the shards you own: an owned shard replaces farming or buying it, or the calculator switches to a recipe that uses it, when that saves more than the shard is worth keeping (Value of spare shards). Manage Inventory edits what you own.";
const SPARE_HINT_IRONMAN =
  "How much a shard you own is worth keeping, as a share of what it costs to get one. The calculator only uses an owned shard, or switches to a recipe that uses it, when that saves more than this. 0 %: use anything you own. 100 %: only where it saves its full cost. Shards whose fusion line you've maxed are always used freely.";
const SPARE_NORMAL = "Normal profile: spare shards are valued at their instant-sell price after tax.";
const OPTIMIZE_REASON = "Import an inventory and attributes first";

/**
 * "5 types · 8 attributes"; a shared view: the link's inventory ("Theirs · …") or "Not in this link", until Use Inventory
 * is turned on without one (it then plans with the player's own inventory: its usual meta).
 */
const useMeta = () => {
  const { inventory, shared, useInventory } = useCalculator();
  if (shared && (shared.session.state.inventory || !useInventory)) return shared.session.inventoryMeta;
  return inventoryMeta(inventory.owned.size, inventory.attributes.size);
};

const UseInventory = () => {
  const { useInventory, setUseInventory } = useCalculator();
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Switch checked={useInventory} onChange={setUseInventory} label="Use Inventory" showLabel className="pointer-coarse:min-h-11" />
      <InfoHint title="Use Inventory" label="About Use Inventory" guide="inventory">
        {USE_INVENTORY_HINT}
      </InfoHint>
    </span>
  );
};

/** Value of spare shards: its own slot (an inventory setting, like Use Inventory), read when a run starts, so a change recalculates. */
const SpareValue = () => {
  const { form, recalculate } = useCalculator();
  const [percent, setPercent] = useState(loadSpareValuePercent);
  const normal = !form.ironManView;
  const field = (
    <NumberField
      id="rail-spare-value"
      label="Value of spare shards"
      value={percent}
      onChange={(next) => {
        const value = next ?? DEFAULT_SPARE_VALUE_PERCENT;
        setPercent(value);
        saveSpareValuePercent(value);
        recalculate();
      }}
      emptyValue={DEFAULT_SPARE_VALUE_PERCENT}
      integer
      min={0}
      max={100}
      step={1}
      unit="%"
      width="w-18"
      disabled={normal}
    />
  );
  return (
    <div className="flex min-h-8 min-w-0 items-center gap-1.5">
      <label htmlFor="rail-spare-value" className={cn("min-w-0 truncate text-body text-fg-body", normal && "opacity-40")}>
        Value of spare shards
      </label>
      <InfoHint title="Value of spare shards" label="About Value of spare shards" guide="spare-value">
        {normal ? SPARE_NORMAL : SPARE_HINT_IRONMAN}
      </InfoHint>
      <span className="ml-auto flex shrink-0">
        {/* Disabled on Normal: the reason shows on hover here and in the "?" (keyboard). */}
        {normal ? (
          <KitTooltip label="Value of spare shards" hint={SPARE_NORMAL}>
            {field}
          </KitTooltip>
        ) : (
          field
        )}
      </span>
    </div>
  );
};

const ManageButton = ({ className }: { className?: string }) => {
  const { openManageInventory } = useCalculator();
  return (
    <KitButton onClick={openManageInventory} aria-haspopup="dialog" className={className}>
      Manage Inventory
    </KitButton>
  );
};

/** Optimize Inventory: disabled (still focusable, so its tooltip says why) until there is an inventory and attribute levels. */
const OptimizeButton = ({ className, wide }: { className?: string; wide?: boolean }) => {
  const { canOptimize, openOptimizer } = useCalculator();
  if (canOptimize)
    return (
      <KitButton onClick={openOptimizer} aria-haspopup="dialog" className={className}>
        Optimize Inventory
      </KitButton>
    );
  return (
    <KitTooltip label="Optimize Inventory" hint={OPTIMIZE_REASON} className={wide ? "w-full" : undefined}>
      <KitButton
        aria-disabled
        onClick={(e) => e.preventDefault()}
        className={cn("cursor-default opacity-40 hover:bg-surface-control active:scale-100", wide && "w-full", className)}
      >
        Optimize Inventory
      </KitButton>
    </KitTooltip>
  );
};

export const InventoryGroup = () => {
  const { useInventory } = useCalculator();
  const meta = useMeta();
  return (
    <section aria-label="Inventory" className="space-y-2">
      <KitLabel actions={<span className="min-w-0 truncate text-meta text-fg-meta tabular-nums">{meta}</span>}>Inventory</KitLabel>
      <UseInventory />
      {useInventory && <SpareValue />}
      <div className="flex flex-wrap gap-1.5">
        <ManageButton className="pointer-coarse:h-11" />
        <OptimizeButton className="pointer-coarse:h-11" />
      </div>
    </section>
  );
};

/** Phones: Use Inventory and the inventory's size on one line, the spare value while it is on, then both buttons (44 px). */
export const InventoryLine = () => {
  const { useInventory } = useCalculator();
  const meta = useMeta();
  return (
    <section aria-label="Inventory" className="space-y-2">
      <div className="flex min-w-0 items-center gap-2">
        <UseInventory />
        <span className="ml-auto min-w-0 truncate text-meta text-fg-meta tabular-nums">{meta}</span>
      </div>
      {useInventory && <SpareValue />}
      <div className="grid grid-cols-2 gap-2">
        <ManageButton className="h-11 min-w-0 px-2 text-body" />
        <OptimizeButton wide className="h-11 min-w-0 px-2 text-body" />
      </div>
    </section>
  );
};
