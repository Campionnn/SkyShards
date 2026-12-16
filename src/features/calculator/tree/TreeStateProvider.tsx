import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useToast } from "../../../components/ui";
import type { CalculationOutcome } from "../../../pages/calculator/calculations";
import type { Recipe, RecipeOverride } from "../../../types/types";
import { loadTargetSort, loadTreeView, saveTargetSort, saveTreeView, type TreeView } from "../../../utilities";
import { useCalculator } from "../context";
import { ownResults } from "../outcome";
import {
  ALL_TARGETS,
  allCollapsed,
  allFlippedTo,
  allPricingRows,
  allTargetRows,
  hiddenRoots,
  limitRoots,
  rootsOpenFor,
  stepPricingRows,
  stepRootsOf,
} from "./allTargets";
import { collapseAllOf, collapsedIn, flattenTree, visibleRows, type TreeRow } from "./rows";
import { buildSteps, buildStepsOf, type FuseStep } from "./steps";
import { targetEntries, targetListOf, type TargetSort } from "./targetPickerModel";
import { TreeStateContext, type SelectedFrom, type ShownTree, type TreeStateApi } from "./treeState";
import { useWayPricing } from "./useWayPricing";
import { totalText } from "./ways";

/** A pin made through the inspector, waiting for its recalculated plan to say what it did (the toast). */
interface PinTrail {
  shard: string;
  name: string;
  /** The whole plan's total before the pin, and the outcome it came from (the toast waits for a newer one). */
  before: number;
  outcome: CalculationOutcome;
  /** The pin it replaced (Undo puts it back), or null. */
  previous: RecipeOverride | null;
}

const NO_ROWS: never[] = [];
const NONE: ReadonlySet<string> = new Set();

const inventoryModeOf = (outcome: CalculationOutcome) =>
  outcome.mode === "inventory" || (outcome.mode === "standard" && outcome.remainingInventory !== undefined);

/** The shown target's own result and tree (the first target's when `tab` isn't one of the outcome's). */
const shownTreeOf = (outcome: CalculationOutcome | null, targets: Parameters<typeof ownResults>[1], tab: string | null): ShownTree | null => {
  if (!outcome) return null;
  const own = ownResults(outcome, targets);
  const shard = tab && own.has(tab) ? tab : own.keys().next().value;
  const result = shard !== undefined ? own.get(shard) : undefined;
  if (shard === undefined || !result?.tree) return null;
  return {
    shard,
    allTargets: false,
    result,
    tree: result.tree,
    produced: Math.floor(result.totalShardsProduced),
    inventoryMode: outcome.mode === "inventory" || "remainingInventory" in result,
    data: outcome.data,
  };
};

/** All targets: the whole outcome (its totals are Step 1's materials); the trees are the target list's. */
const allShownOf = (outcome: CalculationOutcome | null): ShownTree | null =>
  outcome && {
    shard: ALL_TARGETS,
    allTargets: true,
    result: outcome.result,
    tree: null,
    produced: Math.floor(outcome.result.totalShardsProduced),
    inventoryMode: inventoryModeOf(outcome),
    data: outcome.data,
  };

const toggled = (set: ReadonlySet<string>, id: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

/**
 * The state the Fusion Tree card and the inspector rail share (the shell wraps the whole layout in it): the shown target
 * (All targets by default from 2 targets; back to it when the shown target goes), the selected shard (cleared when the
 * targets or the tab change), the collapsed rows, Tree | Steps (saved), the shown tree's other ways and pinning with its
 * toast.
 */
export const TreeStateProvider = ({ children }: { children: ReactNode }) => {
  const api = useCalculator();
  const { outcome, outcomeTargets, targets, layout, overrides, setOverrides, pending, ironManView, labels, byId } = api;
  const { toast } = useToast();

  // ─── The shown target ────────────────────────────────────────────────────────────────────────────────────────
  // The Sort (saved in `calculator_target_sort`).
  const [targetSort, setTargetSortState] = useState<TargetSort>(loadTargetSort);
  const setTargetSort = useCallback((sort: TargetSort) => {
    setTargetSortState(sort);
    saveTargetSort(sort);
  }, []);
  const targetList = useMemo(
    () =>
      outcomeTargets.length < 2
        ? null
        : targetListOf(
            targetEntries(ownResults(outcome, outcomeTargets), outcomeTargets, (id) => byId.get(id)),
            targetSort,
          ),
    [outcome, outcomeTargets, byId, targetSort],
  );
  const [tabChoice, setTabChoice] = useState<string | null>(null);
  if (tabChoice !== null && tabChoice !== ALL_TARGETS && !targets.some((t) => t.shard === tabChoice)) setTabChoice(null);
  // From 2 targets (tabs or the picker): All targets, which shows what each target takes at once (owner, 2026-12-14: the
  // same at any count); one target: its own tree.
  const firstTab = targetList !== null ? ALL_TARGETS : (outcomeTargets[0]?.shard ?? null);
  const tab = tabChoice === ALL_TARGETS ? firstTab : outcomeTargets.some((t) => t.shard === tabChoice) ? tabChoice : firstTab;
  const allTargets = tab === ALL_TARGETS && targetList !== null;

  const shown = useMemo(() => (allTargets ? allShownOf(outcome) : shownTreeOf(outcome, outcomeTargets, tab)), [allTargets, outcome, outcomeTargets, tab]);
  const rows = useMemo<TreeRow[]>(() => {
    if (!shown) return NO_ROWS;
    if (shown.allTargets) return targetList ? allTargetRows(targetList, shown.data) : NO_ROWS;
    return shown.tree ? flattenTree(shown.tree, shown.produced, shown.data) : NO_ROWS;
  }, [shown, targetList]);
  const steps = useMemo<FuseStep[]>(() => {
    if (!shown) return NO_ROWS;
    if (shown.allTargets) return targetList ? buildStepsOf(stepRootsOf(targetList)) : NO_ROWS;
    return shown.tree ? buildSteps(shown.tree, shown.produced) : NO_ROWS;
  }, [shown, targetList]);

  // ─── Selection and collapsed rows: per target list and tab ───────────────────────────────────────────────────
  const [selection, setSelection] = useState<{ sel: string | null; from: SelectedFrom; all: string | null }>({ sel: null, from: "tree", all: null });
  const [collapsedRows, setCollapsedRows] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** All targets: the top rows (targets' roots, the farmed-directly heading) the reader flipped from their default state. */
  const [flippedTop, setFlippedTop] = useState<ReadonlySet<string>>(NONE);
  const rootsOpen = rootsOpenFor(targets.length);
  const [showAllRoots, setShowAllRoots] = useState(false);
  const scope = `${targets.map((t) => t.shard).join(",")}|${tab ?? ""}`;
  const [seenScope, setSeenScope] = useState(scope);
  if (scope !== seenScope) {
    setSeenScope(scope);
    setSelection({ sel: null, from: "tree", all: null });
    setCollapsedRows(new Map());
    setFlippedTop(NONE);
    setShowAllRoots(false);
  }
  const collapsed = useMemo(() => {
    const inside = collapsedIn(rows, collapsedRows);
    return allTargets ? allCollapsed(rows, flippedTop, inside, rootsOpen) : inside;
  }, [rows, collapsedRows, allTargets, flippedTop, rootsOpen]);
  const visible = useMemo(() => {
    const open = visibleRows(rows, collapsed);
    return allTargets && targetList ? limitRoots(open, targetList, showAllRoots) : open;
  }, [rows, collapsed, allTargets, targetList, showAllRoots]);

  const select = useCallback(
    (shard: string | null, from: SelectedFrom = "tree") =>
      setSelection((s) => ({ sel: shard, from: shard ? from : s.from, all: shard && shard === s.all ? s.all : null })),
    [],
  );
  const setAll = useCallback((shard: string | null) => setSelection((s) => ({ ...s, all: shard })), []);

  const toggle = useCallback(
    (rowId: string) => {
      const row = rows.find((r) => r.id === rowId);
      if (!row) return;
      if (allTargets && row.depth === 0) {
        setFlippedTop((flipped) => toggled(flipped, rowId));
        return;
      }
      setCollapsedRows((c) => {
        const next = new Map(c);
        if (collapsed.has(rowId)) next.delete(rowId);
        else next.set(rowId, row.shard);
        return next;
      });
    },
    [rows, collapsed, allTargets],
  );

  // ─── Tree | Steps ────────────────────────────────────────────────────────────────────────────────────────────
  const [view, setViewState] = useState<TreeView>(loadTreeView);
  const setView = useCallback((next: TreeView) => {
    setViewState(next);
    saveTreeView(next);
  }, []);

  // ─── Other ways ──────────────────────────────────────────────────────────────────────────────────────────────
  // One tree: all its shards, top to bottom. All targets: what is on screen (the open rows, then every target's own row so
  // Show all reveals priced rows; the steps in order), so 44 targets don't price 300 shards up front; opening a target
  // prices its tree next.
  const allRows = useMemo(
    () => (!allTargets ? NO_ROWS : view === "steps" ? stepPricingRows(steps) : allPricingRows(visible, rows)),
    [allTargets, view, steps, visible, rows],
  );
  const pricing = useWayPricing({
    outcome,
    rows: allTargets ? allRows : rows,
    targets: outcomeTargets,
    usedInventory: api.outcomeUsedInventory,
    overrides,
    inventory: api.inventory,
  });

  // ─── Pins and the pin toast ──────────────────────────────────────────────────────────────────────────────────
  const trail = useRef<PinTrail | null>(null);
  const focusAfterPin = useRef<string | null>(null);

  const setPin = useCallback(
    (shard: string, recipe: Recipe | null) =>
      setOverrides((list) =>
        list.some((o) => o.shardId === shard) ? list.map((o) => (o.shardId === shard ? { shardId: shard, recipe } : o)) : [...list, { shardId: shard, recipe }],
      ),
    [setOverrides],
  );
  const unpin = useCallback((shard: string) => setOverrides((list) => list.filter((o) => o.shardId !== shard)), [setOverrides]);

  const pin = useCallback(
    (shard: string, recipe: Recipe | null, { focus = false }: { focus?: boolean } = {}) => {
      if (outcome)
        trail.current = {
          shard,
          name: labels[shard]?.name ?? shard,
          before: outcome.result.totalTime,
          outcome,
          previous: overrides.find((o) => o.shardId === shard) ?? null,
        };
      focusAfterPin.current = focus ? shard : null;
      setPin(shard, recipe);
    },
    [outcome, labels, overrides, setPin],
  );

  useEffect(() => {
    const t = trail.current;
    if (!t) return;
    if (!outcome) {
      trail.current = null;
      return;
    }
    if (pending || outcome === t.outcome) return;
    trail.current = null;
    // No number when the plan before or after it has no finite total (a target with no way at all).
    const change = outcome.result.totalTime - t.before;
    toast({
      title: Number.isFinite(change) ? `${t.name} pinned · ${totalText(change, ironManView)}` : `${t.name} pinned`,
      action: { label: "Undo", onClick: () => (t.previous ? setPin(t.shard, t.previous.recipe) : unpin(t.shard)) },
    });
  }, [outcome, pending, ironManView, toast, setPin, unpin]);

  const takeFocusAfterPin = useCallback((shard: string) => {
    if (focusAfterPin.current !== shard) return false;
    focusAfterPin.current = null;
    return true;
  }, []);

  const hidden = allTargets && targetList ? hiddenRoots(targetList) : 0;
  const state: TreeStateApi = {
    tab: shown?.shard ?? tab,
    setTab: setTabChoice,
    shown,
    targetList,
    targetSort,
    setTargetSort,
    rows,
    steps,
    visible,
    moreRoots: hidden > 0 && targetList ? { total: targetList.count, hidden, showingAll: showAllRoots, toggle: () => setShowAllRoots((s) => !s) } : null,
    sel: selection.sel,
    selFrom: selection.from,
    select,
    // Idle with All targets, the rail lists the pinned recipes (no one target to inspect).
    inspected: layout === "three" ? (selection.sel ?? (allTargets ? null : (rows[0]?.shard ?? null))) : null,
    all: selection.all,
    setAll,
    collapsed,
    toggle,
    expandAll: () => {
      setCollapsedRows(new Map());
      if (allTargets) setFlippedTop(allFlippedTo(rows, true, rootsOpen));
    },
    collapseAll: () => {
      if (allTargets) {
        setFlippedTop(allFlippedTo(rows, false, rootsOpen));
        setCollapsedRows(new Map());
      } else setCollapsedRows(collapseAllOf(rows));
    },
    view,
    setView,
    options: pricing.options,
    optionsPending: pricing.pending,
    pin,
    unpin,
    unpinAll: () => setOverrides([]),
    takeFocusAfterPin,
  };

  return <TreeStateContext.Provider value={state}>{children}</TreeStateContext.Provider>;
};
