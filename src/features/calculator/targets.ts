import type { CalculationFormData } from "../../schemas";
import { NON_ATTRIBUTE_SHARDS } from "../../services/attributeOptimizer";
import type { Shard } from "../../types/types";
import { MAX_TARGET_QUANTITY, type SavedTarget } from "../../utilities";

// The calculator's target list (P5, docs/revamp/calculator-revamp.md §4 phase 0 + decision 18), as pure functions: the
// list is the source of truth for what is made (CalculatorStateContext.targets); the form keeps the fields the engine
// routing and older builds read, projected from it (`formWithTargets`).

/** One thing to make: a shard id ("L6") and how many. */
export type Target = SavedTarget;

/** Shards that are only ever made on their own (Chameleon, L4: no attribute, never offered by Select Shards). */
export const isSingleOnly = (shardId: string): boolean => NON_ATTRIBUTE_SHARDS.has(shardId);

export const clampQuantity = (quantity: number): number => Math.min(MAX_TARGET_QUANTITY, Math.max(1, Math.round(quantity) || 1));

export const sameTargets = (a: readonly Target[], b: readonly Target[]): boolean =>
  a.length === b.length && a.every((t, i) => t.shard === b[i].shard && t.quantity === b[i].quantity);

/**
 * The form for a target list. One target: `shard` (its name, what the single / inventory runs resolve) + `quantity`; 2+:
 * Multi-Shard's `materialsOnly` + `selectedShardKeys` + `shardQuantities` (multi / plan runs, and what older builds load);
 * none: no target. Returns `form` itself when nothing changes, so effects can compare by identity. Targets whose shard
 * isn't in `byId` (not loaded yet) are left out.
 */
export const formWithTargets = (form: CalculationFormData, targets: readonly Target[], byId: ReadonlyMap<string, Shard>): CalculationFormData => {
  const known = targets.filter((t) => byId.has(t.shard));
  const next: Pick<CalculationFormData, "shard" | "quantity" | "materialsOnly" | "selectedShardKeys" | "shardQuantities"> =
    known.length === 1
      ? { shard: byId.get(known[0].shard)!.name, quantity: known[0].quantity, materialsOnly: false, selectedShardKeys: [], shardQuantities: [] }
      : known.length > 1
        ? {
            shard: "",
            quantity: form.quantity,
            materialsOnly: true,
            selectedShardKeys: known.map((t) => t.shard),
            shardQuantities: known.map((t) => ({ shard: { id: t.shard }, quantity: t.quantity })),
          }
        : { shard: "", quantity: form.quantity, materialsOnly: false, selectedShardKeys: [], shardQuantities: [] };
  const sameKeys = JSON.stringify(next.selectedShardKeys) === JSON.stringify(form.selectedShardKeys ?? []);
  const sameQuantities =
    JSON.stringify(next.shardQuantities?.map((q) => [q.shard.id, q.quantity])) ===
    JSON.stringify((form.shardQuantities ?? []).map((q) => [q.shard.id, q.quantity]));
  const same = next.shard === form.shard && next.quantity === form.quantity && next.materialsOnly === form.materialsOnly && sameKeys && sameQuantities;
  return same ? form : { ...form, ...next };
};

/**
 * The list a form describes: Multi-Shard's selection (a missing quantity counts as 1, as the calculation does), else its
 * single target by name. For the shown result's own targets (its tabs) and for tests.
 */
export const targetsOfForm = (form: CalculationFormData, idOfName: (name: string) => string | undefined): Target[] => {
  if (form.materialsOnly) {
    const quantities = new Map((form.shardQuantities ?? []).map(({ shard, quantity }) => [shard.id, quantity]));
    return (form.selectedShardKeys ?? []).map((shard) => ({ shard, quantity: quantities.get(shard) || 1 }));
  }
  const id = form.shard.trim() ? idOfName(form.shard) : undefined;
  return id ? [{ shard: id, quantity: form.quantity }] : [];
};

/** How a change to the list went: the new list, and whether it replaced a non-empty different one (→ an Undo toast). */
export interface TargetChange {
  next: Target[];
  /** The list it replaced (for Undo), when the change replaced rather than added to it. */
  replaced: Target[] | null;
}

/**
 * Adds a shard (picked in "Add a shard", a Manage Inventory attribute click on a 2+ list): a shard already listed gets the
 * new quantity in place. Chameleon is single-target only (decision 18): adding it to a non-empty list, or adding anything
 * to a Chameleon list, replaces the list.
 */
export const addTarget = (list: readonly Target[], target: Target): TargetChange => {
  const quantity = clampQuantity(target.quantity);
  if (list.some((t) => t.shard === target.shard)) return { next: list.map((t) => (t.shard === target.shard ? { ...t, quantity } : t)), replaced: null };
  if (list.length > 0 && (isSingleOnly(target.shard) || list.some((t) => isSingleOnly(t.shard))))
    return { next: [{ shard: target.shard, quantity }], replaced: [...list] };
  return { next: [...list, { shard: target.shard, quantity }], replaced: null };
};

/** Replaces the list (a deep link, the shard sheet's Calculate, an optimizer step): an Undo when a different list goes. */
export const replaceTargets = (list: readonly Target[], next: readonly Target[]): TargetChange => {
  const clean = dedupe(next.map((t) => ({ shard: t.shard, quantity: clampQuantity(t.quantity) })));
  const single = clean.find((t) => isSingleOnly(t.shard));
  const result = single && clean.length > 1 ? clean.filter((t) => !isSingleOnly(t.shard)) : clean;
  return { next: result, replaced: list.length > 0 && !sameTargets(list, result) ? [...list] : null };
};

/** A Manage Inventory attribute click (decision 18, F76): replaces a one-row (or empty) list, adds to a 2+ list. */
export const attributeClickTargets = (list: readonly Target[], target: Target): TargetChange =>
  list.length >= 2 ? addTarget(list, target) : replaceTargets(list, [target]);

/** Changes one row's shard (the row's change picker), keeping its place; the new shard starts at `quantity`. */
export const changeTarget = (list: readonly Target[], from: string, to: Target): TargetChange => {
  if (isSingleOnly(to.shard) && list.length > 1) return { next: [{ shard: to.shard, quantity: clampQuantity(to.quantity) }], replaced: [...list] };
  const next = list
    .filter((t) => t.shard !== to.shard || t.shard === from)
    .map((t) => (t.shard === from ? { shard: to.shard, quantity: clampQuantity(to.quantity) } : t));
  return { next, replaced: null };
};

const dedupe = (list: Target[]): Target[] => {
  const seen = new Set<string>();
  return list.filter((t) => !seen.has(t.shard) && seen.add(t.shard));
};
