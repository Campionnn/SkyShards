import { useLayoutEffect, useState, type RefObject } from "react";

// ToolLayout's measuring (docs/design-system/components.md "ToolLayout"; Greenhouse calculatorLayout.ts): the layout follows
// the width of the page's own content column (the ad frame's `.pn-content` is narrower than the window), so one tree renders
// and nothing is hidden with CSS.

/** `stack`: settings → results (phones). `two`: a 17 rem rail beside the main column. `three`: a rail on each side. */
export type ToolLayoutMode = "stack" | "two" | "three";

/** Content widths (rem) where the layout changes: below `TWO` stacked, below `THREE` two columns, else three. */
export const TOOL_LAYOUT_TWO_REM = 48;
export const TOOL_LAYOUT_THREE_REM = 69;

/** The layout for a content column `width` px wide (`rem` = the root font size in px). */
export const toolLayoutModeOf = (width: number, rem = 16): ToolLayoutMode =>
  width < TOOL_LAYOUT_TWO_REM * rem ? "stack" : width < TOOL_LAYOUT_THREE_REM * rem ? "two" : "three";

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** Before the element is measured: the ad frame's content column, else the window. */
const guessWidth = () => document.querySelector(".pn-content")?.getBoundingClientRect().width || window.innerWidth;

/**
 * The layout for the element in `ref` (the tool's root, as wide as the content column), from its width (ResizeObserver).
 * The first render already guesses from `.pn-content` / the window, so a phone never flashes the three-zone grid.
 */
export const useToolLayoutMode = (ref: RefObject<HTMLElement | null>): ToolLayoutMode => {
  const [mode, setMode] = useState<ToolLayoutMode>(() => (typeof window === "undefined" ? "three" : toolLayoutModeOf(guessWidth(), remPx())));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) setMode(toolLayoutModeOf(width, remPx()));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return mode;
};

/** The gap a sticky rail keeps from the viewport's top and bottom (its `top-4`). */
const RAIL_GAP = 16;
/** A rail is never squeezed below this (a short window scrolls the page instead). */
const RAIL_MIN = 240;

/** px of the viewport bottom covered by Mediavine's adhesion ad (`--ad-bottom` on <html>, useBottomAdInset). */
const adBottom = () => parseFloat(document.documentElement.style.getPropertyValue("--ad-bottom")) || 0;

/**
 * Caps `rail` (a sticky grid item) to the viewport below max(gap, its grid's top), above the bottom ad: written to the DOM,
 * not state, so scrolling doesn't re-render. The grid is the rail's parent element. `enabled` false (stacked) clears it.
 */
export const useRailHeight = (rail: RefObject<HTMLElement | null>, enabled: boolean) => {
  useLayoutEffect(() => {
    const r = rail.current;
    const grid = r?.parentElement;
    if (!r || !grid) return;
    if (!enabled) {
      r.style.maxHeight = "";
      return;
    }
    let frame = 0;
    const fit = () => {
      frame = 0;
      const top = Math.max(RAIL_GAP, grid.getBoundingClientRect().top);
      r.style.maxHeight = `${Math.max(RAIL_MIN, Math.round(window.innerHeight - RAIL_GAP - adBottom() - top))}px`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    // Content above (the leaderboard ad) can move the grid; the bottom ad changes `--ad-bottom` on <html>.
    const ro = new ResizeObserver(schedule);
    ro.observe(document.body);
    const mo = new MutationObserver(schedule);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      r.style.maxHeight = "";
    };
  }, [rail, enabled]);
};
