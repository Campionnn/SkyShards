import React, { useState, useCallback, useEffect, useMemo } from "react";
import type { CalculationFormData } from "../schemas";
import {
  saveFormData,
  loadFormData,
  clearFormData,
  getSaveEnabled,
  setSaveEnabled,
  loadHypixelProfileMeta,
  loadCalculatorTargets,
  saveCalculatorTargets,
  clearCalculatorTargets,
  targetsFromSavedForm,
  type SavedTarget,
} from "../utilities";
import { CalculatorStateContext, type CalculatorStateContextType } from "./contexts";
import { initialFormFrom } from "./initialForm";

/** Saved settings over the defaults (Auto Save on), else the defaults plus the last import's values (initialForm.ts). */
const loadInitialForm = (): CalculationFormData => initialFormFrom(getSaveEnabled() ? loadFormData() : null, loadHypixelProfileMeta());

/**
 * The remembered target list (Auto Save on; owner decision 6), or, from a build before the list, the Multi-Shard selection
 * the saved form held. Auto Save off remembers nothing, like the form.
 */
const loadInitialTargets = (): SavedTarget[] => (getSaveEnabled() ? (loadCalculatorTargets() ?? targetsFromSavedForm(loadFormData())) : []);

/**
 * Calculator form and target list, lifted above the router so they survive page navigation (the
 * Shards page reads the form too). Auto-saved to localStorage while saving is enabled.
 */
export const CalculatorStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [form, setForm] = useState<CalculationFormData>(loadInitialForm);
  const [targets, setTargets] = useState<SavedTarget[]>(loadInitialTargets);
  const [saveEnabled, setSaveEnabledLocal] = useState(getSaveEnabled);

  useEffect(() => {
    if (saveEnabled) saveFormData(form);
  }, [form, saveEnabled]);

  // An empty list removes the entry (nothing is written on a visit that never picks a target).
  useEffect(() => {
    if (!saveEnabled) return;
    if (targets.length > 0) saveCalculatorTargets(targets);
    else clearCalculatorTargets();
  }, [targets, saveEnabled]);

  const setSaveEnabledState = useCallback((enabled: boolean) => {
    setSaveEnabledLocal(enabled);
    setSaveEnabled(enabled);
    // Turning saving off forgets the saved copies but keeps the form and the targets on screen.
    if (!enabled) {
      clearFormData();
      clearCalculatorTargets();
    }
  }, []);

  const value = useMemo<CalculatorStateContextType>(
    () => ({ form, setForm, saveEnabled, setSaveEnabledState, targets, setTargets }),
    [form, saveEnabled, setSaveEnabledState, targets],
  );

  return <CalculatorStateContext.Provider value={value}>{children}</CalculatorStateContext.Provider>;
};
