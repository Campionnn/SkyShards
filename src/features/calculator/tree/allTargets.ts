import type { Data } from "../../../types/types";
import { flattenTree, type TreeRow } from "./rows";
import type { FuseStep, StepRoot } from "./steps";
import { orderedEntries, PICKER_MIN_TARGETS, type TargetEntry, type TargetList } from "./targetPickerModel";

// "All targets" (S4 follow-up; the first tab / picker entry and the default from 2 targets, owner 2026-12-14): every
// target's tree in one Fusion Tree — one root row per target in the chosen sort (open with 2–4 targets, closed from 5), the
// targets that are one farmed (bought) row under an open "Farmed directly (N)" heading where the sort places the group, the
// first 10 targets until "Show all N targets". Row ids are prefixed with the target ("L6:r-0") so the same place in two
// trees never collides; everything else (chips, the inspector, the keyboard) works on them as on one tree. Pure.

/** The tab that shows every target at once (shard ids are a rarity letter + number, never this). */
export const ALL_TARGETS = "all";
/** Target roots shown before "Show all N targets". */
export const ALL_ROOTS_LIMIT = 10;
/** The "Farmed directly (N)" heading's row id (target rows always hold a ":"). */
export const DIRECT_GROUP_ROW = "direct";

/** One target's rows under `outer` (the group heading for a farmed target): ids prefixed, depth shifted, `target` set. */
const targetRows = (entry: TargetEntry, data: Data, outer: readonly string[]): TreeRow[] => {
  if (!entry.tree) return [];
  const prefix = `${entry.shard}:`;
  return flattenTree(entry.tree, entry.produced, data).map((row) => ({
    ...row,
    id: prefix + row.id,
    depth: row.depth + outer.length,
    ancestors: [...outer, ...row.ancestors.map((id) => prefix + id)],
    target: entry.shard,
  }));
};

/** Every target's tree as rows in the list's order: the fused targets, the farmed-directly heading and its targets at the group's place. */
export const allTargetRows = (list: TargetList, data: Data): TreeRow[] => {
  const before = list.fused.slice(0, list.groupAt).flatMap((entry) => targetRows(entry, data, []));
  const after = list.fused.slice(list.groupAt).flatMap((entry) => targetRows(entry, data, []));
  if (list.direct.length === 0) return [...before, ...after];
  const heading: TreeRow = {
    id: DIRECT_GROUP_ROW,
    depth: 0,
    shard: "",
    quantity: list.direct.length,
    kind: "group",
    recipe: null,
    inputs: [],
    crafts: 0,
    hasChildren: true,
    ancestors: [],
  };
  return [...before, heading, ...list.direct.flatMap((entry) => targetRows(entry, data, [DIRECT_GROUP_ROW])), ...after];
};

/** A target's own top row (it carries the target's time): "<target>:r". */
export const isTargetRoot = (row: TreeRow): boolean => row.target !== undefined && row.id === `${row.target}:r`;

/** The targets' roots start open with 2–4 targets (a few trees read best open, as the first tab showed them), closed from 5. */
export const rootsOpenFor = (targetCount: number): boolean => targetCount < PICKER_MIN_TARGETS;

/** Whether a top row starts open: the farmed-directly heading always (owner, 2026-12-14); a target's root when `rootsOpen`. */
export const opensByDefault = (row: TreeRow, rootsOpen: boolean): boolean => row.kind === "group" || rootsOpen;

/** The top rows that fold: the targets' roots with a tree under them, the heading. */
const topRows = (rows: readonly TreeRow[]) => rows.filter((row) => row.depth === 0 && row.hasChildren);

/**
 * What is folded with All targets: each top row whose state is closed — its default (opensByDefault) unless the reader
 * flipped it (`flipped`) — plus what was folded inside the trees.
 */
export const allCollapsed = (rows: readonly TreeRow[], flipped: ReadonlySet<string>, inside: ReadonlySet<string>, rootsOpen: boolean): Set<string> => {
  const folded = new Set(inside);
  for (const row of topRows(rows)) if (opensByDefault(row, rootsOpen) === flipped.has(row.id)) folded.add(row.id);
  return folded;
};

/** The flips that leave every top row open ("Expand All", `open` true) or closed ("Collapse All"). */
export const allFlippedTo = (rows: readonly TreeRow[], open: boolean, rootsOpen: boolean): Set<string> =>
  new Set(
    topRows(rows)
      .filter((row) => opensByDefault(row, rootsOpen) !== open)
      .map((row) => row.id),
  );

/** How many fused targets "Show all" reveals (0: none hidden). */
export const hiddenRoots = (list: TargetList): number => Math.max(0, list.fused.length - ALL_ROOTS_LIMIT);

/** The rows shown: unless showing all, only the first ALL_ROOTS_LIMIT fused targets (the farmed-directly heading stays). */
export const limitRoots = (visible: readonly TreeRow[], list: TargetList, showAll: boolean): TreeRow[] => {
  if (showAll || hiddenRoots(list) === 0) return [...visible];
  const hidden = new Set(list.fused.slice(ALL_ROOTS_LIMIT).map((entry) => entry.shard));
  return visible.filter((row) => row.target === undefined || !hidden.has(row.target));
};

/**
 * All targets' pricing order: what is on screen first, then every other target's own row (≤ one per target, never their
 * trees), so "Show all" and the heading reveal rows whose chips are already there instead of rows that grow under the
 * pointer as their chips arrive.
 */
export const allPricingRows = (visible: readonly TreeRow[], rows: readonly TreeRow[]): TreeRow[] => {
  const shown = new Set(visible.map((row) => row.id));
  return [...visible, ...rows.filter((row) => isTargetRoot(row) && !shown.has(row.id))];
};

/** Rows standing for the steps, in the Steps view's order, so their shards get priced top to bottom (what the chips show). */
export const stepPricingRows = (steps: readonly FuseStep[]): TreeRow[] =>
  steps.map((step) => ({
    id: step.key,
    depth: 0,
    shard: step.shard,
    quantity: step.quantity,
    kind: step.kind === "cycle" ? "cycle" : "recipe",
    recipe: step.recipe,
    inputs: step.inputs,
    crafts: step.crafts,
    hasChildren: false,
    ancestors: [],
  }));

/** Every target's tree for the merged fusion order (All targets' Steps), in the list's order. */
export const stepRootsOf = (list: TargetList): StepRoot[] =>
  orderedEntries(list).flatMap((entry) => (entry.tree ? [{ tree: entry.tree, rootQuantity: entry.produced }] : []));

/** The picker's ‹ › order: All targets first, then the sorted targets. */
export const pickerOrder = (list: TargetList): string[] => [ALL_TARGETS, ...list.order];

/** The tab ‹ (by −1) or › (by 1) goes to, All targets included, or null at that end. */
export const stepPicker = (list: TargetList, tab: string | null, by: -1 | 1): string | null => {
  const order = pickerOrder(list);
  const at = tab === null ? -1 : order.indexOf(tab);
  return at < 0 ? null : (order[at + by] ?? null);
};
