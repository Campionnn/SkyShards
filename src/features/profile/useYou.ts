import { useMemo, useSyncExternalStore } from "react";
// The file, not the hooks barrel: the barrel's useCustomRates imports this feature.
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { summarizeProfile, type ProfileSummary } from "./profileSummary";
import { getYouSnapshot, subscribeYou, type YouState } from "./youStore";

/**
 * A part of the player's data (the You store); the component re-renders when that part changes.
 * `selector` must return a part of the state or a primitive, never a new object (React would see a
 * change on every read): derive anything else with `useMemo` from the parts.
 */
export const useYou = <T>(selector: (state: YouState) => T): T => useSyncExternalStore(subscribeYou, () => selector(getYouSnapshot()));

/** Everything the header profile chip shows: the store's counts, the import, and the profile + stats from the calculator form. */
export const useProfileSummary = (): ProfileSummary => {
  const you = useYou((state) => state);
  const { form } = useCalculatorState();
  return useMemo(() => summarizeProfile(you, form), [you, form]);
};
