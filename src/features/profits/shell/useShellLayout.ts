import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { floatingLayers } from "../../../components/ui/contextMenuContext";
import { searchShortcutKind } from "../../search/useSearchShortcut";

// The Profits shell's DOM measuring (approved mockup, research/profits-revamp/mockup/shell/NOTES.md): the content width
// (phone < 48 rem, the short hidden-rows line < 1,000 px), the sticky bar's height (the table head sticks under it), the
// phone tabs line (the selected tab scrolled into view, an edge fade where more tabs follow), and "/" for the search.

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
/** Before the page is measured: the ad frame's content column, else the window (a phone never flashes the desktop bar). */
const guessWidth = () => (typeof window === "undefined" ? 1280 : document.querySelector(".pn-content")?.getBoundingClientRect().width || window.innerWidth);

/** The phone layout below this many rem of content (the kit's ToolLayout stack width). */
export const PHONE_REM = 48;

/** The width of the page's own content column (the ad frame's `.pn-content` is narrower than the window). */
export const useContentWidth = (ref: RefObject<HTMLElement | null>): { width: number; phone: boolean } => {
  const [width, setWidth] = useState(guessWidth);
  const [rem, setRem] = useState(16);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = el.getBoundingClientRect().width;
      if (next > 0) setWidth(next);
      setRem(remPx());
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return { width, phone: width < PHONE_REM * rem };
};

/**
 * The sticky bar: the tabs row sticks at the top, the panel's filter bar right under it (`top` = the tabs row's height);
 * their height is `--prf-sticky-h` on `scope` (the element around the tabs and the panel), where the table head sticks.
 * Focus and scrollIntoView land under the bar and the head (`scroll-padding-top` on the document), not behind them.
 */
export const useStickyBar = ({
  scope,
  tabsRow,
  panelBar,
  phone,
}: {
  scope: RefObject<HTMLElement | null>;
  tabsRow: RefObject<HTMLElement | null>;
  panelBar: RefObject<HTMLElement | null>;
  phone: boolean;
}): number => {
  const [tabsHeight, setTabsHeight] = useState(0);
  const sticky = useRef(0);
  const padScroll = useCallback(() => {
    const head = scope.current?.querySelector("[data-table-head]");
    const headHeight = head ? Math.round(head.getBoundingClientRect().height) : 0;
    document.documentElement.style.scrollPaddingTop = `${sticky.current + headHeight + 8}px`;
  }, [scope]);
  // After every render: the head comes and goes with the table's states.
  useLayoutEffect(padScroll);
  useLayoutEffect(() => {
    const root = scope.current;
    const tabsEl = tabsRow.current;
    const barEl = panelBar.current;
    if (!root || !tabsEl) return;
    const previous = document.documentElement.style.scrollPaddingTop;
    const measure = () => {
      const tabs = Math.round(tabsEl.getBoundingClientRect().height);
      const bar = barEl ? Math.round(barEl.getBoundingClientRect().height) : 0;
      setTabsHeight(tabs);
      sticky.current = tabs + bar;
      root.style.setProperty("--prf-sticky-h", `${tabs + bar}px`);
      padScroll();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tabsEl);
    if (barEl) observer.observe(barEl);
    return () => {
      observer.disconnect();
      document.documentElement.style.scrollPaddingTop = previous;
    };
  }, [scope, tabsRow, panelBar, phone, padScroll]);
  return tabsHeight;
};

/** The phone tabs line's edge fade (a mask, so the ink and the page colour stay as they are). */
export const TABS_FADE = {
  none: "",
  right: "[mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)]",
  left: "[mask-image:linear-gradient(to_left,black_calc(100%-2.5rem),transparent)]",
  both: "[mask-image:linear-gradient(to_right,transparent,black_2.5rem,black_calc(100%-2.5rem),transparent)]",
} as const;

/** Phone: the selected tab scrolls into the tabs line (Inventory sits past the edge at 390 px), and the line fades at an
 *  edge where more tabs follow (audit P2-9). */
export const usePhoneTabs = (tabsRow: RefObject<HTMLElement | null>, tab: string, phone: boolean): keyof typeof TABS_FADE => {
  useLayoutEffect(() => {
    const list = tabsRow.current?.querySelector<HTMLElement>("[role=tablist]");
    const button = list?.querySelector<HTMLElement>(`[data-tab-value="${tab}"]`);
    if (!list || !button) return;
    const left = button.offsetLeft;
    const right = left + button.offsetWidth;
    if (left < list.scrollLeft) list.scrollLeft = Math.max(0, left - 8);
    else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 8;
  }, [tabsRow, tab, phone]);

  const [fade, setFade] = useState<keyof typeof TABS_FADE>("none");
  useEffect(() => {
    const list = tabsRow.current?.querySelector<HTMLElement>("[role=tablist]");
    if (!list || !phone) {
      setFade("none");
      return;
    }
    const measure = () => {
      const left = list.scrollLeft > 1;
      const right = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
      setFade(left && right ? "both" : left ? "left" : right ? "right" : "none");
    };
    measure();
    list.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => {
      list.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [tabsRow, phone]);
  return fade;
};

/** "/" outside a field focuses and selects the search (the header's search keeps Ctrl+K); off in dialogs and menus. */
export const useSlashSearch = (search: RefObject<HTMLInputElement | null>) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || searchShortcutKind(event, event.target) !== "slash") return;
      if (floatingLayers.length || document.querySelector("dialog[open], [aria-modal='true']") || !search.current) return;
      event.preventDefault();
      search.current.focus();
      search.current.select();
    };
    // On document, so it runs before the header search's window listener (which leaves prevented keys alone).
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [search]);
};
