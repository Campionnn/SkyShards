import { useCallback, useEffect, useRef, useState } from "react";

// Where the reader is on a long content page (the contents list's "current" entry), how a contents link jumps, and which
// heading a jump landed on. No motion: jumps are instant, the highlight follows the scroll position, nothing animates.

/** The reading line: a quarter of the way down the viewport (never above a heading's own landing spot + 8 px). */
const READING_LINE = 0.25;
const LINE_SLACK = 8;
/** A pinned jump target lets go once the page has moved this far from where the jump put it (any scroll: wheel, keys, drag). */
const PIN_SLACK = 2;

export interface HeadingSpy {
  /** The id of the heading the reader is in, or null above the first one. */
  active: string | null;
  /** The heading a jump (or a deep link) landed on, while it is on screen; null after the reader scrolls it away. */
  landed: string | null;
  /** Scrolls the heading to the top (its scroll-margin), focuses it, keeps it current and marked until the reader scrolls. */
  jump: (id: string) => boolean;
}

/**
 * The current heading among `ids` (document order): the last one whose top has passed the reading line (25 % of the viewport,
 * at least its scroll-margin-top + 8 px); at the very bottom of the page, the last one on screen (short last sections never
 * reach the line). After a jump the target stays current until the page moves at all (a wheel tick, a key, a scrollbar drag,
 * find-in-page), so a short section near the end isn't skipped; it stays `landed` until it leaves the screen or the next jump.
 */
export const useHeadingSpy = (ids: readonly string[]): HeadingSpy => {
  const [active, setActive] = useState<string | null>(null);
  const [landed, setLanded] = useState<string | null>(null);
  const pin = useRef<{ id: string; y: number } | null>(null);
  const landedRef = useRef<string | null>(null);
  const key = ids.join("\n");

  useEffect(() => {
    const list = key ? key.split("\n") : [];
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (landedRef.current) {
        const rect = document.getElementById(landedRef.current)?.getBoundingClientRect();
        if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) {
          landedRef.current = null;
          setLanded(null);
        }
      }
      if (pin.current && Math.abs(window.scrollY - pin.current.y) > PIN_SLACK) pin.current = null;
      if (pin.current) return setActive(pin.current.id);
      const headings = list.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
      if (headings.length === 0) return setActive(null);
      const margin = Number.parseFloat(getComputedStyle(headings[0]).scrollMarginTop) || 0;
      const line = Math.max(margin + LINE_SLACK, window.innerHeight * READING_LINE);
      let current: string | null = null;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top > line) break;
        current = heading.id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        for (const heading of headings) if (heading.getBoundingClientRect().top < window.innerHeight) current = heading.id;
      }
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [key]);

  const jump = useCallback((id: string) => {
    const heading = document.getElementById(id);
    if (!heading) return false;
    heading.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
    pin.current = { id, y: window.scrollY };
    landedRef.current = id;
    setActive(id);
    setLanded(id);
    return true;
  }, []);

  return { active, landed, jump };
};

/** Lands on `id` once it is in the document (a deep link: /guide#settings, the mockup's #at=). */
export const useLanding = (id: string | null, jump: (id: string) => boolean) => {
  useEffect(() => {
    if (!id) return;
    let tries = 0;
    let frame = requestAnimationFrame(function land() {
      if (jump(id) || ++tries > 30) return;
      frame = requestAnimationFrame(land);
    });
    return () => cancelAnimationFrame(frame);
  }, [id, jump]);
};

/** The current entry of a contents list and its top inside `box` (layout offsets: transforms such as kit-pop-in don't count). */
const currentIn = (box: HTMLElement | null): { item: HTMLElement; top: number } | null => {
  const item = box?.querySelector<HTMLElement>('[aria-current="location"]');
  if (!box || !item) return null;
  let top = 0;
  for (let el: HTMLElement | null = item; el && el !== box; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
  return { item, top };
};

/** Scrolls `box` (only it, never the page) so its current entry is in view, 8 px clear of the edges. */
export const keepCurrentInView = (box: HTMLElement | null) => {
  const found = currentIn(box);
  if (!box || !found) return;
  const bottom = found.top + found.item.offsetHeight;
  if (found.top < box.scrollTop) box.scrollTop = Math.max(0, found.top - 8);
  else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 8;
};

/** Scrolls `box` so its current entry sits in the middle (a list that just opened). */
export const centerCurrent = (box: HTMLElement | null) => {
  const found = currentIn(box);
  if (!box || !found) return;
  box.scrollTop = Math.max(0, found.top - (box.clientHeight - found.item.offsetHeight) / 2);
};

/** True for a plain left click (modified clicks keep the browser's own behaviour: a new tab, a download). */
export const isPlainClick = (event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
