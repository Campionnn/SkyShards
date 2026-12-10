import { useCallback, useRef } from "react";
import { useToast } from "../../../components/ui";
import { useCalculator } from "../context";

// "Don't use my inventory for this" (the inspector and a row's menu): leaves the shard out of the inventory (Manage
// Inventory's eye, `inventory_disabled_shards`), recalculates, and says so with Undo (owner 2026-12-09: Undo toasts, not
// silent changes).

export const useDontUseInventory = (): ((shard: string) => void) => {
  const { inventory, labels } = useCalculator();
  const { toast } = useToast();
  // Undo reads the inventory as it is then (other shards may have been turned off or on since).
  const latest = useRef(inventory);
  latest.current = inventory;
  return useCallback(
    (shard: string) => {
      const now = latest.current;
      now.setDisabled(new Set([...now.disabled, shard]));
      toast({
        title: `${labels[shard]?.name ?? shard} won’t be used from your inventory`,
        action: {
          label: "Undo",
          onClick: () => {
            const then = latest.current;
            then.setDisabled(new Set([...then.disabled].filter((id) => id !== shard)));
          },
        },
      });
    },
    [labels, toast],
  );
};
