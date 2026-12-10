import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useToast } from "../../../components/ui";
import type { CalculationOutcome } from "../../../pages/calculator/calculations";
import type { Recipe, RecipeOverride } from "../../../types/types";
import { loadTreeView, saveTreeView, type TreeView } from "../../../utilities";
import { useCalculator } from "../context";
import { ownResults } from "../outcome";
import { collapseAllOf, collapsedIn, flattenTree } from "./rows";
import { buildSteps } from "./steps";
import { PICKER_MIN_TARGETS, targetEntries, targetListOf, type TargetSort } from "./targetPickerModel";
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

/** The shown target's own result and tree (the first target's when `tab` isn't one of the outcome's). */
const shownTreeOf = (outcome: CalculationOutcome | null, targets: Parameters<typeof ownResults>[1], tab: string | null): ShownTree | null => {
  if (!outcome) return null;
  const own = ownResults(outcome, targets);
  const shard = tab && own.has(tab) ? tab : own.keys().next().value;
  const result = shard !== undefined ? own.get(shard) : undefined;
  if (shard === undefined || !result?.tree) return null;
  return {
    shard,
    result,
    tree: result.tree,
    produced: Math.floor(result.totalShardsProduced),
    inventoryMode: outcome.mode === "inventory" || "remainingInventory" in result,
    data: outcome.data,
  };
};

/**
 * The state the Fusion Tree card and the inspector rail share (the shell wraps the whole layout in it): the shown target
 * (the first by default; back to the first when its target goes), the selected shard (cleared when the targets or the tab
 * change), the collapsed rows, Tree | Steps (saved), the shown tree's other ways and pinning with its toast.
 */
export const TreeStateProvider = ({ children }: { children: ReactNode }) => {
  const api = useCalculator();
  const { outcome, outcomeTargets, targets, layout, overrides, setOverrides, pending, ironManView, labels, byId } = api;
  const { toast } = useToast();

  // ─── The shown target ────────────────────────────────────────────────────────────────────────────────────────
  const [targetSort, setTargetSort] = useState<TargetSort>("longest");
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
  if (tabChoice !== null && !targets.some((t) => t.shard === tabChoice)) setTabChoice(null);
  // 2–4 targets (tabs): the first; from 5 (the picker): the first in its sort.
  const firstTab = outcomeTargets.length >= PICKER_MIN_TARGETS && targetList ? (targetList.order[0] ?? null) : (outcomeTargets[0]?.shard ?? null);
  const tab = outcomeTargets.some((t) => t.shard === tabChoice) ? tabChoice : firstTab;

  const shown = useMemo(() => shownTreeOf(outcome, outcomeTargets, tab), [outcome, outcomeTargets, tab]);
  const rows = useMemo(() => (shown ? flattenTree(shown.tree, shown.produced, shown.data) : NO_ROWS), [shown]);
  const steps = useMemo(() => (shown ? buildSteps(shown.tree, shown.produced) : NO_ROWS), [shown]);

  // ─── Selection and collapsed rows: per target list and tab ───────────────────────────────────────────────────
  const [selection, setSelection] = useState<{ sel: string | null; from: SelectedFrom; all: string | null }>({ sel: null, from: "tree", all: null });
  const [collapsedRows, setCollapsedRows] = useState<ReadonlyMap<string, string>>(() => new Map());
  const scope = `${targets.map((t) => t.shard).join(",")}|${tab ?? ""}`;
  const [seenScope, setSeenScope] = useState(scope);
  if (scope !== seenScope) {
    setSeenScope(scope);
    setSelection({ sel: null, from: "tree", all: null });
    setCollapsedRows(new Map());
  }
  const collapsed = useMemo(() => collapsedIn(rows, collapsedRows), [rows, collapsedRows]);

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
      setCollapsedRows((c) => {
        const next = new Map(c);
        if (collapsed.has(rowId)) next.delete(rowId);
        else next.set(rowId, row.shard);
        return next;
      });
    },
    [rows, collapsed],
  );

  // ─── Tree | Steps ────────────────────────────────────────────────────────────────────────────────────────────
  const [view, setViewState] = useState<TreeView>(loadTreeView);
  const setView = useCallback((next: TreeView) => {
    setViewState(next);
    saveTreeView(next);
  }, []);

  // ─── Other ways ──────────────────────────────────────────────────────────────────────────────────────────────
  const pricing = useWayPricing({
    outcome,
    rows,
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
    toast({
      title: `${t.name} pinned · ${totalText(outcome.result.totalTime - t.before, ironManView)}`,
      action: { label: "Undo", onClick: () => (t.previous ? setPin(t.shard, t.previous.recipe) : unpin(t.shard)) },
    });
  }, [outcome, pending, ironManView, toast, setPin, unpin]);

  const takeFocusAfterPin = useCallback((shard: string) => {
    if (focusAfterPin.current !== shard) return false;
    focusAfterPin.current = null;
    return true;
  }, []);

  const state: TreeStateApi = {
    tab: shown?.shard ?? tab,
    setTab: setTabChoice,
    shown,
    targetList,
    targetSort,
    setTargetSort,
    rows,
    steps,
    sel: selection.sel,
    selFrom: selection.from,
    select,
    inspected: layout === "three" ? (selection.sel ?? rows[0]?.shard ?? null) : null,
    all: selection.all,
    setAll,
    collapsed,
    toggle,
    expandAll: () => setCollapsedRows(new Map()),
    collapseAll: () => setCollapsedRows(collapseAllOf(rows)),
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
