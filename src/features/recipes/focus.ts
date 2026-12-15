import { useCallback, useLayoutEffect, type RefObject } from "react";

// Focus helpers for the Recipes page.
// · Names that are not Tab stops: on a row's summary line (and the question, the headline) a shard name stays a button you
//   can click (peek, right-click menu) but leaves the Tab order to the row's own button (one stop per row; the row's
//   Shift+F10 menu lists its shards for keyboards).
// · Focus rescue: an action that removes the focused control (filter ✕, Clear filter, Show less, the no-recipes button, a
//   pick that swaps the page) hands focus to the obvious next control instead of letting it fall to <body>.

/** Every shard name inside `ref` stays clickable but is not a Tab stop. Runs after every render (names come and go). */
export const useNamesOutOfTabOrder = (ref: RefObject<HTMLElement | null>) => {
  useLayoutEffect(() => {
    ref.current?.querySelectorAll<HTMLButtonElement>("button[data-shard-label]").forEach((button) => {
      if (button.tabIndex !== -1) button.tabIndex = -1;
    });
  });
};

const lost = () => !document.activeElement || document.activeElement === document.body;

/** After the next paint: if focus fell to <body>, focus the first of `targets` that exists. */
export const useFocusRescue = () =>
  useCallback((...targets: (() => HTMLElement | null | undefined)[]) => {
    const attempt = (tries: number) =>
      requestAnimationFrame(() => {
        if (!lost()) return;
        const element = targets.map((target) => target()).find((el) => el && el.isConnected);
        if (element) element.focus({ preventScroll: false });
        else if (tries > 0) attempt(tries - 1);
      });
    attempt(3);
  }, []);
