import { useCallback, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import { useToast } from "../../components/ui";
import { maxQuantityForRarity, remainingToMax } from "../../constants";
import type { Shard } from "../../types/types";
import { addTarget, attributeClickTargets, changeTarget, clampQuantity, replaceTargets, type Target, type TargetChange } from "./targets";

// Every edit of the target list (rail: rows, "Add a shard", Select Shards, Add all unfinished, Clear all; shell: deep links,
// the sheet's Calculate, an optimizer step, a Manage Inventory attribute click), with the Undo toasts of decision 18 / the
// approved labels: "Removed Tiamat", "Removed 3 targets", "Replaced 3 targets".

export interface TargetActions {
  /** What a picked shard starts at: what is left to max its attribute (F20). */
  defaultQuantity: (shardId: string) => number;
  /** The rarity's full amount (the "Max" button, "Set to max (24)"). */
  maxQuantity: (shardId: string) => number;
  /** "Add a shard": adds at `quantity` (default: remaining-to-max); a listed shard gets the quantity; Chameleon replaces (Undo). */
  add: (shardId: string, quantity?: number) => void;
  /** A row's change picker: `to` takes the row's place at its remaining-to-max. */
  change: (from: string, to: string) => void;
  setQuantity: (shardId: string, quantity: number) => void;
  /** Remove a row, with "Removed <Shard> · Undo". */
  remove: (shardId: string) => void;
  /** "Clear all", with "Removed N targets · Undo". */
  clearAll: () => void;
  /** Replace the list (links, the sheet's Calculate, an optimizer step), with "Replaced … · Undo" when a different list goes. */
  replace: (next: Target[]) => void;
  /** Manage Inventory's attribute click: replaces a one-row list, adds to a 2+ list (F76). */
  attributeClick: (shardId: string) => void;
  /** "Add all unfinished (N)": every unfinished attribute not listed yet, at remaining-to-max, after the list. */
  addAllUnfinished: () => void;
  /** Select Shards' "Show Materials": the dialog's picks; rows still picked keep their place, new ones follow. */
  fromSelection: (picked: readonly Target[]) => void;
}

export interface TargetActionsInput {
  targets: Target[];
  setTargets: Dispatch<SetStateAction<Target[]>>;
  byId: ReadonlyMap<string, Shard>;
  /** Owned attribute levels as fused counts (remaining-to-max). */
  attributes: ReadonlyMap<string, number>;
  unfinished: readonly Target[];
}

/** The shell builds these once (`CalculatorApi.targetActions`); blocks read them from `useCalculator()`. */
export const useTargetActionsFor = ({ targets, setTargets, byId, attributes, unfinished }: TargetActionsInput): TargetActions => {
  const { toast } = useToast();
  // Handlers read the latest list (two quick edits in one tick must not lose the first).
  const latest = useRef(targets);
  latest.current = targets;

  const nameOf = useCallback((id: string) => byId.get(id)?.name ?? id, [byId]);
  const defaultQuantity = useCallback((id: string) => remainingToMax(byId.get(id)?.rarity ?? "common", attributes.get(id)), [byId, attributes]);
  const maxQuantity = useCallback((id: string) => maxQuantityForRarity(byId.get(id)?.rarity ?? "common"), [byId]);

  const restore = useCallback(
    (before: Target[]) => {
      latest.current = before;
      setTargets(before);
    },
    [setTargets],
  );

  const apply = useCallback(
    ({ next, replaced }: TargetChange) => {
      latest.current = next;
      setTargets(next);
      if (replaced) {
        const before = replaced;
        toast({
          title: `Replaced ${before.length === 1 ? nameOf(before[0].shard) : `${before.length} targets`}`,
          action: { label: "Undo", onClick: () => restore(before) },
        });
      }
    },
    [setTargets, toast, nameOf, restore],
  );

  /** A bulk add (Add all unfinished, Select Shards): "Added 44 targets · Undo" when it added 2 or more. */
  const added = useCallback(
    (before: Target[], after: Target[]) => {
      const count = after.filter((t) => !before.some((b) => b.shard === t.shard)).length;
      if (count >= 2) toast({ title: `Added ${count} targets`, action: { label: "Undo", onClick: () => restore(before) } });
    },
    [toast, restore],
  );

  return useMemo<TargetActions>(
    () => ({
      defaultQuantity,
      maxQuantity,
      add: (id, quantity) => apply(addTarget(latest.current, { shard: id, quantity: quantity ?? defaultQuantity(id) })),
      change: (from, to) => apply(changeTarget(latest.current, from, { shard: to, quantity: defaultQuantity(to) })),
      setQuantity: (id, quantity) =>
        apply({ next: latest.current.map((t) => (t.shard === id ? { ...t, quantity: clampQuantity(quantity) } : t)), replaced: null }),
      remove: (id) => {
        const before = latest.current;
        if (!before.some((t) => t.shard === id)) return;
        apply({ next: before.filter((t) => t.shard !== id), replaced: null });
        toast({ title: `Removed ${nameOf(id)}`, action: { label: "Undo", onClick: () => restore(before) } });
      },
      clearAll: () => {
        const before = latest.current;
        if (before.length === 0) return;
        apply({ next: [], replaced: null });
        toast({
          title: `Removed ${before.length === 1 ? nameOf(before[0].shard) : `${before.length} targets`}`,
          action: { label: "Undo", onClick: () => restore(before) },
        });
      },
      replace: (next) => apply(replaceTargets(latest.current, next)),
      attributeClick: (id) => apply(attributeClickTargets(latest.current, { shard: id, quantity: defaultQuantity(id) })),
      addAllUnfinished: () => {
        const before = latest.current;
        let list = before;
        for (const target of unfinished) if (!list.some((t) => t.shard === target.shard)) list = addTarget(list, target).next;
        apply({ next: list, replaced: null });
        added(before, list);
      },
      fromSelection: (picked) => {
        const quantities = new Map(picked.map((t) => [t.shard, t.quantity]));
        const before = latest.current;
        const kept = before.filter((t) => quantities.has(t.shard)).map((t) => ({ shard: t.shard, quantity: quantities.get(t.shard) ?? t.quantity }));
        const fresh = picked.filter((p) => !before.some((t) => t.shard === p.shard));
        const { next } = replaceTargets([], [...kept, ...fresh]);
        apply({ next, replaced: null });
        added(before, next);
      },
    }),
    [apply, added, defaultQuantity, maxQuantity, nameOf, restore, toast, unfinished],
  );
};
