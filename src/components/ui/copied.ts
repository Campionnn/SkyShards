import { useCallback, useEffect, useRef, useState } from "react";

// A copy button's "Copied" state and the manual-copy fallback (CopyField, the heading "#" in Prose).

/** How long a copy button says "Copied" (Greenhouse AgentGuide `useCopied`). */
export const COPIED_MS = 2000;

/**
 * A copy button's "Copied" state: `mark()` turns it on for COPIED_MS (a second press restarts the time). `initial` shows the
 * state until the first press (galleries and mockups: #copied=…).
 */
export const useCopied = (initial = false): [boolean, () => void] => {
  const [copied, setCopied] = useState(initial);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const mark = useCallback(() => {
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  }, []);
  return [copied, mark];
};

/** Selects an element's text, for copying by hand when the clipboard is refused. */
export const selectText = (element: HTMLElement | null) => {
  const selection = window.getSelection();
  if (!element || !selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
};
