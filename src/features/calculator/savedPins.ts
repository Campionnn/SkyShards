import type { RecipeOverride } from "../../types/types";
import { saveRecipeOverrides } from "../../utilities";

// The pinned recipes (`recipe_overrides`) replaced from outside the calculator page (S8: a shared link's "Use in my
// calculator" and its Undo). They are saved at once, so a calculator that mounts later loads them; a mounted one (the
// Undo arrives after the page has moved to "/") gets them handed over and holds them in its state, which it saves.

type Listener = (pins: RecipeOverride[]) => void;

const listeners = new Set<Listener>();

/** Saves `pins` as the player's pinned recipes and hands them to the calculator page, if it is open. */
export const replaceSavedPins = (pins: RecipeOverride[]): void => {
  saveRecipeOverrides(pins);
  for (const listener of [...listeners]) listener(pins);
};

/** The player's own calculator listens while it is mounted; returns the unsubscribe. */
export const subscribeSavedPins = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
