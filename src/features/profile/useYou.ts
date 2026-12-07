import { useSyncExternalStore } from "react";
import { getYouSnapshot, subscribeYou, type YouState } from "./youStore";

/**
 * A part of the player's data (the You store); the component re-renders when that part changes.
 * `selector` must return a part of the state or a primitive, never a new object (React would see a
 * change on every read): derive anything else with `useMemo` from the parts.
 */
export const useYou = <T>(selector: (state: YouState) => T): T => useSyncExternalStore(subscribeYou, () => selector(getYouSnapshot()));
