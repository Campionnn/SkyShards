import { useCallback, useEffect, useRef, useState } from "react";
import type { CalculationFormData } from "../../schemas";
import type { RecipeOverride } from "../../types/types";
import { isAbortError, type WorkerProgress } from "../../services";
import { calculateInventory, calculateStandard, type CalculationOutcome, type InventoryInputs, type RunCallbacks } from "./calculations";

export interface CalculationInputs extends InventoryInputs {
  customRates: { [shardId: string]: number | undefined };
  recipeOverrides: RecipeOverride[];
  useInventory: boolean;
}

/** Failures that just mean "nothing to show" (or "a newer run took over") rather than a bug worth logging. */
const isExpectedFailure = (err: unknown) =>
  isAbortError(err) || (err instanceof Error && (err.message === "Worker calculation failed" || err.message.includes("not found")));

/** A run that takes longer than this gets a visible "recalculating" indicator over the result it will replace. */
const SLOW_RUN_MS = 150;

/**
 * Debounced, cancellable calculation runs for the calculator page.
 *
 * `schedule` cancels whatever is pending or running and starts a fresh run after `delay`;
 * only the latest run ever writes state. The last outcome stays available (with the form
 * it was calculated from) until the new run replaces it, so results don't unmount while
 * recalculating. The form is passed in, everything else is read from the latest `inputs`
 * when the run starts.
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
    const { customRates, recipeOverrides, useInventory, ...inventoryInputs } = inputsRef.current;

    const callbacks: RunCallbacks = {
      signal,
      onStart: (initialProgress) => {
        setIsCalculating(true);
        setProgress(initialProgress);
        // A run that supersedes a slow one keeps its indicator instead of restarting the wait.
        slowTimerRef.current ??= setTimeout(() => setIsSlow(true), SLOW_RUN_MS);
      },
      onProgress: (next) => !signal.aborted && setProgress(next),
    };

    try {
      // A single target with the inventory has its own planner; multi-shard mode plans every target on one shared inventory.
      const next =
        useInventory && !formData.materialsOnly
          ? await calculateInventory(formData, customRates, recipeOverrides, inventoryInputs, callbacks)
          : await calculateStandard(formData, customRates, recipeOverrides, callbacks, useInventory ? inventoryInputs : undefined);
      if (!signal.aborted) setLatest(next ? { outcome: next, form: formData } : null);
    } catch (err) {
      if (!signal.aborted) {
        // Never leave the previous result on screen as if it were this one.
        setLatest(null);
        if (!isExpectedFailure(err)) console.error("Calculation failed:", err);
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
      setIsPending(true);
      timerRef.current = setTimeout(() => void run(formData), delay);
    },
    [cancel, run],
  );

  useEffect(
    () => () => {
      cancel();
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = undefined;
    },
    [cancel],
  );

  return { outcome: latest?.outcome ?? null, outcomeForm: latest?.form ?? null, isCalculating, isSlow, isPending, progress, schedule };
};
