import { useSyncExternalStore } from "react";
import { isFirstVisit, saveProfileType, setSaveEnabled, type ProfileType } from "../../utilities";

/**
 * The first-run profile choice (connected-site S-YOU-03, decision D8): the calculator's inline "Choose Profile" card shows
 * while this is pending, and the Greenhouse callout waits for it on the calculator. Pending = a first visit
 * (`calculator_save_enabled` never written, `isFirstVisit()`), read once; choosing a profile anywhere (the card, its ✕,
 * the header chip's switch) ends it for every subscriber at once. React-free apart from the hook.
 */

let pending: boolean | null = null;
const listeners = new Set<() => void>();

const read = (): boolean => (pending ??= isFirstVisit());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** True until a profile is chosen on a first visit. */
export const useFirstRunPending = (): boolean => useSyncExternalStore(subscribe, read, () => false);

/**
 * Writes what the Welcome modal's choice wrote (CalculatorPage's handleSelectProfile): `skyshards_profile_type`, and on a
 * first visit `calculator_save_enabled = "true"` (Auto Save on, so the choice is remembered and the card doesn't come
 * back). A player who already set Auto Save keeps their setting. The caller writes `ironManView` into the form.
 */
export const recordProfileChoice = (profile: ProfileType): void => {
  saveProfileType(profile);
  if (isFirstVisit()) setSaveEnabled(true);
  if (read()) {
    pending = false;
    for (const listener of [...listeners]) listener();
  }
};

/** Tests: forget the cached state (the next read asks storage again). */
export const resetFirstRunForTests = (): void => {
  pending = null;
};
