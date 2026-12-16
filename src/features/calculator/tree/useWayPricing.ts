import { useEffect, useRef, useState } from "react";
import { DEFAULT_KEEP_VALUE_SHARE } from "../../../engine/plan/keepValue";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import type { CalculationOutcome } from "../../../pages/calculator/calculations";
import { DataService } from "../../../services/dataService";
import { engineClient, isAbortError } from "../../../services/engineClient";
import type { CalculationParams, Recipe, RecipeOverride } from "../../../types/types";
import { loadSpareValuePercent } from "../../../utilities";
import { useCalculator, type CalculatorInventory } from "../context";
import type { Target } from "../targets";
import { pricedShards, type TreeRow } from "./rows";
import { optionKey } from "./waysGroups";

// The shown tree's "other ways", priced by the engine's `recipeOptions` job one shard at a time on the alternatives channel
// (top to bottom), with the outcome's targets so the inspector's grouped ways carry their whole-plan delta (planScope
// "groups": the best of each recipe group, farming and the current one) and — when the outcome used the inventory — the owned
// shards at their keep value, valued like the calculation itself (pages/calculator/calculations.ts). Options already priced
// for the outcome are kept (switching tabs prices only the new tree's shards); a new outcome keeps the old ones on screen
// until each is re-priced. A request superseded by another on the channel is tried again. `usePlanDelta` re-plans one more
// way on demand (a partner picked in a group: planScope "current").

export interface WayPricingInput {
  outcome: CalculationOutcome | null;
  /** The rows to price (a new array per outcome / tab / shown rows). */
  rows: readonly TreeRow[];
  /** The targets the outcome was calculated for. */
  targets: readonly Target[];
  /** The outcome used the inventory. */
  usedInventory: boolean;
  /** The pins the outcome was calculated with. */
  overrides: readonly RecipeOverride[];
  inventory: CalculatorInventory;
}

export interface WayPricing {
  options: ReadonlyMap<string, RecipeOptionCost[]>;
  pending: boolean;
}

const NO_OPTIONS: ReadonlyMap<string, RecipeOptionCost[]> = new Map();
/** Tries per shard when another request on the alternatives channel supersedes it. */
const ATTEMPTS = 4;
const RETRY_MS = 250;

/** What owned shards are worth kept for the re-plans: as the calculation values them (keep value D5). */
const valuationOf = async (params: CalculationParams, inventory: CalculatorInventory) => ({
  inventory: new Map([...inventory.forResult].filter(([id, count]) => count > 0 && !inventory.disabled.has(id))),
  ownedAttributes: new Map(inventory.attributes),
  keepValueShare: params.rateAsCoinValue ? DEFAULT_KEEP_VALUE_SHARE : loadSpareValuePercent() / 100,
  sellPrices: params.rateAsCoinValue ? await DataService.getInstance().loadShardCosts(false) : undefined,
});

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    const stop = () => {
      window.clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", stop, { once: true });
  });

type PlanInputs = Omit<WayPricingInput, "rows">;
type Valuation = Partial<Awaited<ReturnType<typeof valuationOf>>>;

/**
 * One shard's ways from the engine, retried when another request on the channel supersedes it; null when it failed or
 * `signal` stopped it.
 */
const requestWays = async (
  outcome: CalculationOutcome,
  { targets, overrides }: PlanInputs,
  valuation: Valuation,
  shard: string,
  recipe: Recipe | null,
  planScope: "groups" | "current",
  signal: AbortSignal,
): Promise<RecipeOptionCost[] | null> => {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (signal.aborted) return null;
    try {
      const answer = await engineClient.request(
        {
          kind: "recipeOptions",
          params: outcome.params,
          overrides: [...overrides],
          shardId: shard,
          currentRecipe: recipe,
          targets: targets.map(({ shard, quantity }) => ({ shard, quantity })),
          planScope,
          ...valuation,
        },
        { signal },
      );
      return answer.options;
    } catch (error) {
      if (signal.aborted || !isAbortError(error)) return null;
      await wait(RETRY_MS, signal);
    }
  }
  return null;
};

export const useWayPricing = (input: WayPricingInput): WayPricing => {
  const [state, setState] = useState<WayPricing>({ options: NO_OPTIONS, pending: false });
  // The outcome's own inputs are read when its pricing starts, not re-run on every edit (an edit recalculates first).
  const latest = useRef(input);
  latest.current = input;
  const fresh = useRef<{ outcome: CalculationOutcome | null; done: Set<string> }>({ outcome: null, done: new Set() });
  const { outcome, rows } = input;

  useEffect(() => {
    if (!outcome || rows.length === 0) {
      setState((s) => (s.pending ? { ...s, pending: false } : s));
      return;
    }
    if (fresh.current.outcome !== outcome) fresh.current = { outcome, done: new Set() };
    const done = fresh.current.done;
    const todo = pricedShards(rows).filter(({ shard }) => !done.has(shard));
    if (todo.length === 0) {
      setState((s) => (s.pending ? { ...s, pending: false } : s));
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setState((s) => (s.pending ? s : { ...s, pending: true }));
    void (async () => {
      const inputs = latest.current;
      try {
        const valuation = inputs.usedInventory ? await valuationOf(outcome.params, inputs.inventory) : {};
        for (const { shard, recipe } of todo) {
          // A failed shard gets no ways (its chip goes) instead of stopping the rest.
          const options = (await requestWays(outcome, inputs, valuation, shard, recipe, "groups", signal)) ?? [];
          if (signal.aborted) return;
          done.add(shard);
          setState((s) => ({ ...s, options: new Map(s.options).set(shard, options) }));
        }
        if (!signal.aborted) setState((s) => ({ ...s, pending: false }));
      } catch (error) {
        if (!signal.aborted && !isAbortError(error)) setState((s) => ({ ...s, pending: false }));
      }
    })();
    return () => controller.abort();
  }, [outcome, rows]);

  return state;
};

/** Plan deltas re-planned on demand, per outcome: "<shard>|<option key>" → the delta (null: the engine couldn't). */
const onDemand = new WeakMap<CalculationOutcome, Map<string, number | null>>();

/** Whether the outcome's plan has a finite total, so a way can have a whole-plan delta (not with a target that has no way at all). */
export const hasPlanTotal = (outcome: CalculationOutcome | null): boolean => outcome !== null && Number.isFinite(outcome.result.totalTime);

/**
 * One way's whole-plan delta: the engine's when it re-planned it (the best of each group, farming, the current one), else
 * re-planned on demand (a partner picked in a group). undefined while it is being priced; null when it can't be (also
 * when the plan has no finite total: nothing is asked then).
 */
export const usePlanDelta = (shard: string, option: RecipeOptionCost | null): number | null | undefined => {
  const { outcome, outcomeTargets, outcomeUsedInventory, overrides, inventory } = useCalculator();
  const inputs = useRef<PlanInputs>({ outcome, targets: outcomeTargets, usedInventory: outcomeUsedInventory, overrides, inventory });
  inputs.current = { outcome, targets: outcomeTargets, usedInventory: outcomeUsedInventory, overrides, inventory };
  const [, setAnswered] = useState(0);
  const key = option ? `${shard}|${optionKey(option)}` : null;
  const known =
    !option || !hasPlanTotal(outcome) ? null : option.planDelta !== undefined ? option.planDelta : outcome && key ? onDemand.get(outcome)?.get(key) : null;
  const recipe = option?.recipe ?? null;
  const ask = known === undefined && outcome !== null && key !== null;

  useEffect(() => {
    if (!ask || !outcome || !key) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const latest = inputs.current;
      let options: RecipeOptionCost[] | null = null;
      try {
        const valuation = latest.usedInventory ? await valuationOf(outcome.params, latest.inventory) : {};
        options = await requestWays(outcome, latest, valuation, shard, recipe, "current", signal);
      } catch {
        // Prices that didn't load: no delta ("—").
      }
      if (signal.aborted) return;
      const delta = options?.find((o) => o.isCurrent)?.planDelta;
      const answers = onDemand.get(outcome) ?? new Map<string, number | null>();
      onDemand.set(outcome, answers.set(key, delta ?? null));
      setAnswered((n) => n + 1);
    })();
    return () => controller.abort();
  }, [ask, outcome, key, shard, recipe]);

  return known;
};
