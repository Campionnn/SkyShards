import { useCallback, useSyncExternalStore } from "react";
import { getYouSnapshot, resetCustomPrices, resetCustomRates, setCustomPrice, setCustomRate, useYou, type YouState } from "../profile";
import type { OverrideKind } from "./model";
import type { OverrideCounts } from "./text";

// The player's own rates and prices, through the You store (features/profile; keys `customRates`, `custom_prices_buy_order`,
// `custom_prices_instant_buy`, formats unchanged): one save per committed edit, Reset all of one kind with its Undo, and a
// row's recent reset (the Undo in the row, NOTES "Number cell": 10 s, held while it has focus).

/** One shard's own value of one kind (undefined = none) in a You snapshot. */
export const ownOf = (you: YouState, kind: OverrideKind, id: string): number | undefined =>
  kind === "rate" ? (Object.hasOwn(you.customRates, id) ? you.customRates[id] : undefined) : you.customPrices[kind].get(id);

/** Every own value of one kind, as [id, value] pairs. */
export const entriesOf = (you: YouState, kind: OverrideKind): [string, number][] =>
  kind === "rate" ? Object.entries(you.customRates) : [...you.customPrices[kind]];

export const countsOf = (you: YouState): OverrideCounts => ({
  rate: Object.keys(you.customRates).length,
  buyOrder: you.customPrices.buyOrder.size,
  instantBuy: you.customPrices.instantBuy.size,
});

/** One shard's own value (re-renders only when it changes). */
export const useOwnValue = (kind: OverrideKind, id: string): number | undefined => useYou((you) => ownOf(you, kind, id));

/** How many overrides each kind has. */
export const useOverrideCounts = (): OverrideCounts => {
  const rate = useYou((you) => Object.keys(you.customRates).length);
  const buyOrder = useYou((you) => you.customPrices.buyOrder.size);
  const instantBuy = useYou((you) => you.customPrices.instantBuy.size);
  return { rate, buyOrder, instantBuy };
};

/**
 * Saves one shard's own value (undefined = back to the default / live value). Rates go through `setCustomRate`, which keeps
 * only the ones that differ from rates.json (`defaults`); prices through `setCustomPrice` of that source.
 */
export const saveOwn = (kind: OverrideKind, id: string, value: number | undefined, defaults: Readonly<Record<string, number>>) => {
  if (kind === "rate") setCustomRate(id, value, defaults);
  else setCustomPrice(kind, id, value);
};

/** Removes every override of one kind; returns what there was (for Undo). */
export const resetKind = (kind: OverrideKind): [string, number][] => {
  const before = entriesOf(getYouSnapshot(), kind);
  if (kind === "rate") resetCustomRates();
  else resetCustomPrices(kind);
  return before;
};

/** Puts back what `resetKind` removed (Reset all's Undo); values changed since stay as they are now. */
export const restoreKind = (kind: OverrideKind, entries: readonly [string, number][], defaults: Readonly<Record<string, number>>) => {
  const you = getYouSnapshot();
  for (const [id, value] of entries) if (ownOf(you, kind, id) === undefined) saveOwn(kind, id, value, defaults);
};

// ─── A row's recent reset (its own Undo) ───

/** How long a row's own Undo stays (the kit toast's action time). */
export const ROW_UNDO_MS = 10_000;

let resets: ReadonlyMap<string, number> = new Map();
const timers = new Map<string, number>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of [...listeners]) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const keyOf = (kind: OverrideKind, id: string) => `${kind}:${id}`;

const forget = (key: string) => {
  window.clearTimeout(timers.get(key));
  timers.delete(key);
  if (!resets.has(key)) return false;
  const next = new Map(resets);
  next.delete(key);
  resets = next;
  return true;
};

/** The row's Undo goes `ROW_UNDO_MS` from now. */
const arm = (key: string) =>
  timers.set(
    key,
    window.setTimeout(() => {
      if (forget(key)) emit();
    }, ROW_UNDO_MS),
  );

/** Resets one row and remembers what it had, for its own Undo. */
export const resetRow = (kind: OverrideKind, id: string, defaults: Readonly<Record<string, number>>) => {
  const own = ownOf(getYouSnapshot(), kind, id);
  if (own === undefined) return;
  saveOwn(kind, id, undefined, defaults);
  const key = keyOf(kind, id);
  forget(key);
  resets = new Map(resets).set(key, own);
  arm(key);
  emit();
};

/** The row's Undo: its value comes back. */
export const undoRowReset = (kind: OverrideKind, id: string, defaults: Readonly<Record<string, number>>) => {
  const key = keyOf(kind, id);
  const value = resets.get(key);
  if (value === undefined) return;
  forget(key);
  emit();
  saveOwn(kind, id, value, defaults);
};

/** An edit of the row forgets its reset (the Undo would throw the edit away). */
export const forgetRowReset = (kind: OverrideKind, id: string) => {
  if (forget(keyOf(kind, id))) emit();
};

/** While its Undo has focus a row's reset doesn't expire (focus would drop to the page); released, it stays `ROW_UNDO_MS` more. */
export const holdRowReset = (kind: OverrideKind, id: string, hold: boolean) => {
  const key = keyOf(kind, id);
  if (!resets.has(key)) return;
  window.clearTimeout(timers.get(key));
  timers.delete(key);
  if (!hold) arm(key);
};

/** The value a row had before its reset just now (its Undo), or undefined. */
export const useRecentReset = (kind: OverrideKind, id: string): number | undefined => {
  const read = useCallback(() => resets.get(keyOf(kind, id)), [kind, id]);
  return useSyncExternalStore(subscribe, read, read);
};
