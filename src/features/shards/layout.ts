import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

// The page's DOM measuring: its content column in rem (phone < 48 rem; the table's column widths) and the sticky toolbar
// (the table head sticks under it; focus and scrollIntoView land below both: audit P1-2).

/** The phone layout below this many rem of content (the kit's ToolLayout stack width). */
export const PHONE_REM = 48;

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
/** Before the page is measured: the ad frame's content column, else the window (a phone never flashes the desktop bar). */
const guessWidth = () => document.querySelector(".pn-content")?.getBoundingClientRect().width || window.innerWidth;

/** The width of the page's own content column in rem (the ad frame's `.pn-content` is narrower than the window). */
export const useColumnRem = (ref: RefObject<HTMLElement | null>): number => {
  const [rem, setRem] = useState(() => guessWidth() / 16);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) setRem(width / remPx());
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return rem;
};

/**
 * The sticky toolbar's height as `--shd-sticky-h` on `scope` (the table head sticks under it) and the document's scroll
 * padding: the bar and the table head + 8 px. `layout` re-runs it when the bar or the head is a new element (phone switch,
 * the table mounting after the bones).
 */
export const useStickyBar = (scope: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, layout: string) => {
  useEffect(() => {
    const root = scope.current;
    const el = bar.current;
    if (!root || !el) return;
    const previous = document.documentElement.style.scrollPaddingTop;
    const head = root.querySelector<HTMLElement>("[data-table-head]");
    const measure = () => {
      const height = Math.round(el.getBoundingClientRect().height);
      root.style.setProperty("--shd-sticky-h", `${height}px`);
      document.documentElement.style.scrollPaddingTop = `${height + (head ? Math.round(head.getBoundingClientRect().height) : 0) + 8}px`;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (head) observer.observe(head);
    return () => {
      observer.disconnect();
      document.documentElement.style.scrollPaddingTop = previous;
    };
  }, [scope, bar, layout]);
};
