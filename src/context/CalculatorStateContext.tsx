import React, { useState, useCallback, useEffect, useMemo } from "react";
import type { CalculationFormData } from "../schemas";
import { saveFormData, loadFormData, clearFormData, getSaveEnabled, setSaveEnabled, loadHypixelProfileMeta } from "../utilities";
import { CalculatorStateContext, type CalculatorStateContextType } from "./contexts";
import { initialFormFrom } from "./initialForm";

/** Saved settings over the defaults (Auto Save on), else the defaults plus the last import's values (initialForm.ts). */
const loadInitialForm = (): CalculationFormData => initialFormFrom(getSaveEnabled() ? loadFormData() : null, loadHypixelProfileMeta());

/**
 * Calculator form, lifted above the router so it survives page navigation (the
 * Shards page reads it too). Auto-saves to localStorage while saving is enabled.
 */
export const CalculatorStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [form, setForm] = useState<CalculationFormData>(loadInitialForm);
  const [saveEnabled, setSaveEnabledLocal] = useState(getSaveEnabled);

  useEffect(() => {
    if (saveEnabled) saveFormData(form);
  }, [form, saveEnabled]);

  const setSaveEnabledState = useCallback((enabled: boolean) => {
    setSaveEnabledLocal(enabled);
    setSaveEnabled(enabled);
    // Turning saving off forgets the saved copy but keeps the form on screen.
    if (!enabled) clearFormData();
  }, []);

  const value = useMemo<CalculatorStateContextType>(() => ({ form, setForm, saveEnabled, setSaveEnabledState }), [form, saveEnabled, setSaveEnabledState]);

  return <CalculatorStateContext.Provider value={value}>{children}</CalculatorStateContext.Provider>;
};
