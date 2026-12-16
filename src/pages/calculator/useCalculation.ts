import { useCallback, useEffect, useRef, useState } from "react";
import type { CalculationFormData } from "../../schemas";
import type { RecipeOverride } from "../../types/types";
import { isAbortError, type WorkerProgress } from "../../services";
import { calculateInventory, calculateStandard, type CalculationOutcome, type InventoryInputs, type RunCallbacks } from "./calculations";

export interface CalculationInputs extends InventoryInputs {
  customRates: { [shardId: string]: number | undefined };
  /**
   * Normal profile's price overrides for the form's price source. Left out: the player's saved ones (their own
   * calculator). A shared link's view passes the link's, so it never reads the viewer's saved prices (S8).
   */
  customPrices?: Map<string, number>;
  recipeOverrides: RecipeOverride[];
  useInventory: boolean;
}

/** A run that takes longer than this gets a visible "recalculating" indicator over the result it will replace. */
const SLOW_RUN_MS = 150;

/**
 * Debounced, cancellable calculation runs for the calculator page.
 *
 * `schedule` cancels whatever is pending or running and starts a fresh run after `delay`;
 * only the latest run ever writes state. The last outcome stays available (with the form
 * it was calculated from) until the new run replaces it, so results don't unmount while
 * recalculating. A failed run leaves no result but its `error` (until a run succeeds), and
 * `retry` runs the last scheduled form again. The form is passed in, everything else is read
 * from the latest `inputs` when the run starts.
 */
export const useCalculation = (inputs: CalculationInputs) => {
  const [latest, setLatest] = useState<{ outcome: CalculationOutcome; form: CalculationFormData } | null>(null);
  /** A run has started (it is past its debounce). */
  const [isCalculating, setIsCalculating] = useState(false);
  /** The running run has taken longer than SLOW_RUN_MS. */
  const [isSlow, setIsSlow] = useState(false);
  /** A run is scheduled or running: what is shown is about to be replaced. */
  const [isPending, setIsPending] = useState(false);
  const [progress, setProgress] = useState<WorkerProgress | null>(null);
  /** Why the latest run failed (failed Bazaar fetch, engine error); null once a run succeeds. */
  const [error, setError] = useState<Error | null>(null);
  const lastFormRef = useRef<CalculationFormData | null>(null);

  const inputsRef = useRef(inputs);
  useEffect(() => {
    inputsRef.current = inputs;
  });

  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const runRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    clearTimeout(timerRef.current);
    runRef.current?.abort();
    runRef.current = null;
  }, []);

  const run = useCallback(async (formData: CalculationFormData) => {
    const controller = new AbortController();
    runRef.current = controller;
    const { signal } = controller;
    const { customRates, customPrices, recipeOverrides, useInventory, ...inventoryInputs } = inputsRef.current;

    // From the start of the run, not from onStart: building the params waits on the Bazaar fetch on the Normal profile,
    // and a slow fetch must show the indicator too. A run that supersedes a slow one keeps its indicator.
    slowTimerRef.current ??= setTimeout(() => setIsSlow(true), SLOW_RUN_MS);
    const callbacks: RunCallbacks = {
      signal,
      onStart: (initialProgress) => {
        setIsCalculating(true);
        setProgress(initialProgress);
      },
      onProgress: (next) => !signal.aborted && setProgress(next),
    };

    try {
      // A single target with the inventory has its own planner; multi-shard mode plans every target on one shared inventory.
      const next =
        useInventory && !formData.materialsOnly
          ? await calculateInventory(formData, customRates, recipeOverrides, inventoryInputs, callbacks, customPrices)
          : await calculateStandard(formData, customRates, recipeOverrides, callbacks, useInventory ? inventoryInputs : undefined, customPrices);
      if (!signal.aborted) {
        setLatest(next ? { outcome: next, form: formData } : null);
        setError(null);
      }
    } catch (err) {
      // An aborted or superseded run is not a failure: a newer run took over.
      if (!signal.aborted && !isAbortError(err)) {
        console.error("Calculation failed:", err);
        // Never leave the previous result on screen as if it were this one.
        setLatest(null);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      // A superseded run leaves the indicator to its successor, so it doesn't flicker off between runs.
      if (!signal.aborted) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = undefined;
        setIsCalculating(false);
        setIsSlow(false);
        setIsPending(false);
        setProgress(null);
      }
    }
  }, []);

  const schedule = useCallback(
    (formData: CalculationFormData, delay: number) => {
      cancel();
      lastFormRef.current = formData;
      setIsPending(true);
      timerRef.current = setTimeout(() => void run(formData), delay);
    },
    [cancel, run],
  );

  const retry = useCallback(() => {
    if (lastFormRef.current) schedule(lastFormRef.current, 0);
  }, [schedule]);

  useEffect(
    () => () => {
      cancel();
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = undefined;
    },
    [cancel],
  );

  return { outcome: latest?.outcome ?? null, outcomeForm: latest?.form ?? null, error, isCalculating, isSlow, isPending, progress, schedule, retry };
};
