import { useCallback } from "react";

// Focus rescue for the Recipes page: an action that removes the focused control (filter ✕, Clear filter, Show less, the
// no-recipes button, a pick that swaps the page) hands focus to the obvious next control instead of letting it fall to
// <body>. (Names that are not Tab stops: ShardLabel `tabIndex={-1}` on a row's summary line, the question, the headline.)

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
