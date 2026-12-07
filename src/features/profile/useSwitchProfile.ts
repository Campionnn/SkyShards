import { useCallback } from "react";
// The file, not the hooks barrel: the barrel's useCustomRates imports this feature.
import { useCalculatorState } from "../../hooks/useCalculatorState";
import type { ProfileType } from "../../utilities";
import { recordProfileChoice } from "./firstRun";

/**
 * Switches Ironman ↔ Normal from outside the calculator form (the header chip): the profile lives in the calculator
 * form (`ironManView`), plus `skyshards_profile_type`, and on a first visit it is the first-run choice too
 * (`recordProfileChoice`). The calculator page recalculates when its form changes from outside (CalculatorPage).
 */
export const useSwitchProfile = (): ((profile: ProfileType) => void) => {
  const { form, setForm } = useCalculatorState();
  return useCallback(
    (profile: ProfileType) => {
      recordProfileChoice(profile);
      const ironManView = profile === "ironman";
      if (form.ironManView !== ironManView) setForm({ ...form, ironManView });
    },
    [form, setForm],
  );
};
