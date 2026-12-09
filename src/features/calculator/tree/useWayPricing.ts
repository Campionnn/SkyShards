import { useEffect, useRef, useState } from "react";
import { DEFAULT_KEEP_VALUE_SHARE } from "../../../engine/plan/keepValue";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import type { CalculationOutcome } from "../../../pages/calculator/calculations";
import { DataService } from "../../../services/dataService";
import { engineClient, isAbortError } from "../../../services/engineClient";
import type { CalculationParams, RecipeOverride } from "../../../types/types";
import { loadSpareValuePercent } from "../../../utilities";
import type { CalculatorInventory } from "../context";
import type { Target } from "../targets";
import { pricedShards, type TreeRow } from "./rows";

// The shown tree's "other ways", priced by the engine's `recipeOptions` job one shard at a time on the alternatives channel
// (top to bottom), with the outcome's targets so each option carries its whole-plan delta, and — when the outcome used the
// inventory — the owned shards at their keep value, valued like the calculation itself (pages/calculator/calculations.ts).
// Options already priced for the outcome are kept (switching tabs prices only the new tree's shards); a new outcome keeps
// the old ones on screen until each is re-priced. A request superseded by another on the channel is tried again.

export interface WayPricingInput {
  outcome: CalculationOutcome | null;
  /** The shown tree's rows (a new array per outcome / tab). */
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
      const { targets, usedInventory, overrides, inventory } = latest.current;
      try {
        const valuation = usedInventory ? await valuationOf(outcome.params, inventory) : {};
        for (const { shard, recipe } of todo) {
          let options: RecipeOptionCost[] = [];
          for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
            if (signal.aborted) return;
            try {
              const answer = await engineClient.request(
                {
                  kind: "recipeOptions",
                  params: outcome.params,
                  overrides: [...overrides],
                  shardId: shard,
                  currentRecipe: recipe,
                  targets: targets.map(({ shard, quantity }) => ({ shard, quantity })),
                  ...valuation,
                },
                { signal },
              );
              options = answer.options;
              break;
            } catch (error) {
              if (signal.aborted) return;
              // A failed shard gets no ways (its chip goes) instead of stopping the rest.
              if (!isAbortError(error)) break;
              await wait(RETRY_MS, signal);
            }
          }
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
