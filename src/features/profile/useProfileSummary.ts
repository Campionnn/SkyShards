import { useMemo } from "react";
// The file, not the hooks barrel: the barrel's useCustomRates imports this feature.
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { summarizeProfile, type ProfileSummary } from "./profileSummary";
import { useYou } from "./useYou";

/**
 * Everything the header profile chip's popover shows: the store's counts, the import, and the profile + stats from the
 * calculator form. Its own module (not useYou.ts, which every page loads), so the summary code ships with the popover.
 */
export const useProfileSummary = (): ProfileSummary => {
  const you = useYou((state) => state);
  const { form } = useCalculatorState();
  return useMemo(() => summarizeProfile(you, form), [you, form]);
};
