import { createContext, useContext } from "react";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import type { Data, InventoryRecipeTree, Recipe } from "../../../types/types";
import type { TreeView } from "../../../utilities";
import type { AnyResult } from "../outcome";
import type { TreeRow } from "./rows";
import type { FuseStep } from "./steps";
import type { TargetList, TargetSort } from "./targetPickerModel";

// What the Fusion Tree card and the inspector rail share (TreeStateProvider; the shell wraps the whole layout in it): the
// shown target, its tree as rows and steps, the selected shard, the collapsed rows, Tree | Steps, the shown tree's other
// ways (priced shard by shard on the engine's alternatives channel) and pinning with the "pinned · +40 min total" toast.

/** The shown target's tree, or every target's ("All targets"). */
export interface ShownTree {
  /** The target ("tab") it belongs to; ALL_TARGETS for every target at once. */
  shard: string;
  /** Every target's tree at once ("All targets": the first tab, or the picker's first entry). */
  allTargets: boolean;
  /** That target's own result (Copy Tree, the tab's numbers); with All targets the whole outcome's (Step 1's materials). */
  result: AnyResult;
  /** Its tree; null with All targets (each target's is in `targetList`). */
  tree: InventoryRecipeTree | null;
  /** Shards it yields, floored (the root row's quantity); with All targets every target's. */
  produced: number;
  /** An inventory tree (the inventory exports of Copy Tree). */
  inventoryMode: boolean;
  /** The outcome's shard table (rates are the effective ones: shards / hour, or coins). */
  data: Data;
}

export type SelectedFrom = "tree" | "steps";

export interface TreeStateApi {
  /**
   * The target whose tree / steps are shown, or ALL_TARGETS (allTargets.ts; 2+ targets); null without a result. By default
   * All targets from 2 targets (tabs or the picker), the one target's tree otherwise.
   */
  tab: string | null;
  /** Shows a target's tree, or ALL_TARGETS (stable: the KPI strip's "Most of the time" links use it too). */
  setTab: (tab: string) => void;
  shown: ShownTree | null;
  /** 2+ targets: the targets in the chosen sort (the farmed-directly group at its place); null with fewer. */
  targetList: TargetList | null;
  /**
   * The Sort on the picker line / under the All targets tab ("Longest Time" by default; saved in `calculator_target_sort`):
   * All targets' roots, the picker list, ‹ ›.
   */
  targetSort: TargetSort;
  setTargetSort: (sort: TargetSort) => void;
  /**
   * The shown tree as rows (collapsed ones included; All targets: every target's, ids prefixed "<target>:") and its fusion
   * order (All targets: one order over every target).
   */
  rows: TreeRow[];
  steps: FuseStep[];
  /** The rows a reader sees: folded branches hidden (All targets: closed roots, and past the first 10 targets until Show all). */
  visible: TreeRow[];
  /** All targets past 10 fused targets: `hidden` of `total` are folded away until "Show all". */
  moreRoots: { total: number; hidden: number; showingAll: boolean; toggle: () => void } | null;

  /** The selected shard (the inspector: the row panel or the rail); cleared when the targets or the tab change. */
  sel: string | null;
  /** Which list the selection was made in (the row panel opens there). */
  selFrom: SelectedFrom;
  select: (shard: string | null, from?: SelectedFrom) => void;
  /** What the rail inspects (layout "three"): the selection, else the shown tree's target (none with All targets). */
  inspected: string | null;
  /** The inspector's "All N recipes" open for this shard. */
  all: string | null;
  setAll: (shard: string | null) => void;

  /** Collapsed rows (ids) of the shown tree. */
  collapsed: ReadonlySet<string>;
  toggle: (rowId: string) => void;
  expandAll: () => void;
  collapseAll: () => void;

  /** Tree | Steps (saved in `calculator_tree_view`). */
  view: TreeView;
  setView: (view: TreeView) => void;

  /** The shown tree's ways to make each shard, as they are priced (kept while re-pricing). */
  options: ReadonlyMap<string, RecipeOptionCost[]>;
  /** Shards of the shown tree still being priced. */
  optionsPending: boolean;

  /**
   * Use this / Farm instead (recipe null): pins it, recalculates, then toasts what it did to the whole plan (with Undo).
   * `focus`: pinned from the inspector, which then keeps focus on its "Use the cheapest again".
   */
  pin: (shard: string, recipe: Recipe | null, options?: { focus?: boolean }) => void;
  unpin: (shard: string) => void;
  unpinAll: () => void;
  /** The inspector that pinned should focus its "Use the cheapest again" once (true once per pin). */
  takeFocusAfterPin: (shard: string) => boolean;
}

export const TreeStateContext = createContext<TreeStateApi | null>(null);

export const useTreeState = (): TreeStateApi => {
  const api = useContext(TreeStateContext);
  if (!api) throw new Error("useTreeState outside TreeStateProvider");
  return api;
};
