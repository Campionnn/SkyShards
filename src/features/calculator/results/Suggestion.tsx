import { useState } from "react";
import { Callout, KitButton } from "../../../components/ui";
import { useCalculator } from "../context";
import { suggestionOf } from "./derive";

// One quiet suggestion at a time (mockup-spec §3, approved labels): the inventory could help ("You own N of the shards this
// needs" [Use Inventory]), or spare shards may max attributes ([Optimize Inventory]). "Hide this suggestion" hides that
// kind for the rest of the visit.

export const Suggestion = ({ used }: { used: ReadonlyMap<string, number> }) => {
  const { outcome, outcomeTargets, useInventory, setUseInventory, outcomeUsedInventory, inventory, canOptimize, openOptimizer, unfinished } = useCalculator();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const suggestion = suggestionOf({
    outcome,
    targets: outcomeTargets,
    useInventory,
    usedInventory: outcomeUsedInventory,
    owned: inventory.owned,
    disabled: inventory.disabled,
    used,
    canOptimize,
    unfinished: unfinished.length,
  });
  if (!suggestion || hidden.has(suggestion.kind)) return null;
  const hide = () => setHidden((current) => new Set(current).add(suggestion.kind));
  return suggestion.kind === "use-inventory" ? (
    <Callout
      title={`You own ${suggestion.owned.toLocaleString("en-US")} of the shards this needs`}
      actions={
        <KitButton size="sm" className="pointer-coarse:h-11" onClick={() => setUseInventory(true)}>
          Use Inventory
        </KitButton>
      }
      onDismiss={hide}
      dismissLabel="Hide this suggestion"
    />
  ) : (
    <Callout
      title="See which attributes your spare shards can max"
      actions={
        <KitButton size="sm" className="pointer-coarse:h-11" onClick={openOptimizer}>
          Optimize Inventory
        </KitButton>
      }
      onDismiss={hide}
      dismissLabel="Hide this suggestion"
    />
  );
};
