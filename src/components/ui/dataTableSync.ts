import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import { revealDelta, sameLayout, sameWidths, type ColumnWidths, type DataTableLayout } from "./dataTableRules";

// What keeps DataTable's two halves together (DataTable.tsx; measured in the Profits mockup: 0 px between head and body
// column edges at 1920–1024, scrolled or not, with hidden / moved columns). The head is its own sticky layer, so head and
// body are two tables:
// - the body lays its columns out itself (auto layout), each column at least as wide as its head label (`headMins`, measured
//   from the head), and reports the widths it got (`layout`); the head copies them (fixed layout, same table width);
// - one sideways position: the body scrolls, the head follows (its own scroll comes from focus or the wheel), and both
//   carry `data-scrolled` (the sticky column's edge line) and `data-more` (the right-edge fade).

export interface DataTableSync {
  head: RefObject<HTMLDivElement | null>;
  body: RefObject<HTMLDivElement | null>;
  layout: DataTableLayout | null;
  setLayout: (layout: DataTableLayout) => void;
  /** The narrowest each column may be: its head's label, sort chevron, hint and padding. */
  headMins: ColumnWidths | null;
  setHeadMins: (mins: ColumnWidths) => void;
  /** After a sideways scroll of either half (or a resize): the other half follows, the edge flags update. */
  syncFrom: (source: "head" | "body") => void;
}

/**
 * Scrolls `scroller` sideways so the focused `target` is wholly in view, clear of the sticky first column (`stickyWidth`).
 * Controls in the sticky column or in an opened row's detail (`[data-no-reveal]`) never need it.
 */
export const revealFocused = (scroller: HTMLElement | null, target: Element, stickyWidth: number) => {
  if (!scroller || target.closest("[data-no-reveal]")) return;
  const delta = revealDelta(scroller.getBoundingClientRect(), target.getBoundingClientRect(), stickyWidth);
  if (delta !== 0) scroller.scrollLeft += delta;
};

export const useDataTableSync = (): DataTableSync => {
  const head = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const [layout, setLayoutState] = useState<DataTableLayout | null>(null);
  const [headMins, setHeadMinsState] = useState<ColumnWidths | null>(null);
  // Measuring runs after every render; only a real change re-renders (no loop).
  const layoutNow = useRef<DataTableLayout | null>(null);
  const minsNow = useRef<ColumnWidths | null>(null);

  const setLayout = useCallback((next: DataTableLayout) => {
    if (sameLayout(layoutNow.current, next)) return;
    layoutNow.current = next;
    setLayoutState(next);
  }, []);
  const setHeadMins = useCallback((next: ColumnWidths) => {
    if (sameWidths(minsNow.current, next)) return;
    minsNow.current = next;
    setHeadMinsState(next);
  }, []);

  const syncFrom = useCallback((source: "head" | "body") => {
    const from = source === "head" ? head.current : body.current;
    const to = source === "head" ? body.current : head.current;
    if (!from) return;
    const left = from.scrollLeft;
    if (to && Math.abs(to.scrollLeft - left) > 0.5) to.scrollLeft = left;
    const scroller = body.current;
    const more = !!scroller && scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
    for (const node of [head.current, body.current]) {
      if (!node) continue;
      node.dataset.scrolled = String(left > 0.5);
      node.dataset.more = String(more);
    }
  }, []);

  return useMemo(() => ({ head, body, layout, setLayout, headMins, setHeadMins, syncFrom }), [layout, setLayout, headMins, setHeadMins, syncFrom]);
};
