import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./cn";
import type { TocEntry } from "../../content/types";
import { centerCurrent, isPlainClick, keepCurrentInView } from "./headingSpy";

// The page's contents ("On this page": every h2 and every h3, always — the list never changes shape while you scroll, and it
// is the page's map: "Value of spare shards" is findable without scrolling the page). Two forms of one list:
// - ContentsRail: a sticky side rail beside the prose when the column is wide (the layout decides), scrolling on its own and
//   keeping the current entry in view;
// - ContentsBar: on narrow columns a 44 px sticky bar at the top ("On this page · <current section>") that opens the list over
//   the page; Escape / outside press / a pick close it.
// The current section is marked with the `select` role (a 2 px bar + select-fg text, aria-current="location"); it follows the
// scroll position with no animation. Links are real anchors (middle-click, copy link address); a plain click jumps.

export interface ContentsProps {
  toc: readonly TocEntry[];
  /** The heading the reader is in (useHeadingSpy). */
  active: string | null;
  /** The href of an entry (default `#id`). */
  hrefFor?: (id: string) => string;
  onJump: (id: string) => void;
  className?: string;
}

const defaultHref = (id: string) => `#${id}`;

type ListSize = "rail" | "touch";

const ENTRY: Record<ListSize, string> = {
  rail: "py-1 text-secondary",
  touch: "flex min-h-11 items-center py-1.5 text-body",
};
const INDENT: Record<TocEntry["level"], string> = { 2: "pl-3", 3: "pl-6" };
const TONE: Record<TocEntry["level"], string> = { 2: "text-fg-body", 3: "text-fg-muted" };

const ContentsList = ({
  toc,
  active,
  hrefFor,
  onJump,
  size,
  onPicked,
}: Required<Pick<ContentsProps, "toc" | "active" | "hrefFor" | "onJump">> & { size: ListSize; onPicked?: () => void }) => (
  <ul className="border-l border-line">
    {toc.map((entry) => {
      const current = entry.id === active;
      return (
        <li key={entry.id}>
          <a
            href={hrefFor(entry.id)}
            aria-current={current ? "location" : undefined}
            data-toc-entry={entry.id}
            onClick={(event) => {
              if (!isPlainClick(event)) return;
              event.preventDefault();
              onPicked?.();
              onJump(entry.id);
            }}
            className={cn(
              "focus-ring-inset -ml-px block rounded-r-inner border-l-2 pr-2 break-words",
              ENTRY[size],
              INDENT[entry.level],
              current ? "border-select text-select-fg" : cn("border-transparent hover:border-line-control hover:text-fg", TONE[entry.level]),
            )}
          >
            {entry.text}
          </a>
        </li>
      );
    })}
  </ul>
);

/** The wide form: sticky beside the prose, its own scroll; the current entry is kept in view (scrolling the rail only). */
export const ContentsRail = ({ toc, active, hrefFor = defaultHref, onJump, className }: ContentsProps) => {
  const box = useRef<HTMLDivElement>(null);
  const labelId = useId();

  useEffect(() => keepCurrentInView(box.current), [active]);

  return (
    <nav
      aria-labelledby={labelId}
      className={cn("sticky top-4 flex max-h-[calc(100dvh-2rem-var(--ad-bottom,0px))] min-w-0 flex-col", className)}
      data-contents="rail"
    >
      <p id={labelId} className="mb-2 shrink-0 text-secondary font-semibold text-fg">
        On this page
      </p>
      <div ref={box} className="relative min-h-0 overflow-y-auto overscroll-contain">
        <ContentsList toc={toc} active={active} hrefFor={hrefFor} onJump={onJump} size="rail" />
      </div>
    </nav>
  );
};

export interface ContentsBarProps extends ContentsProps {
  /** Open on first render (the mockup's #toc=open). */
  defaultOpen?: boolean;
}

/** The bar's name for the current entry: an h3 with its h2 ("Profits › Inventory": "Inventory" exists twice). */
const trailOf = (toc: readonly TocEntry[], active: string | null): { parent: string | null; text: string } | null => {
  const at = toc.findIndex((entry) => entry.id === active);
  if (at < 0) return null;
  const entry = toc[at];
  if (entry.level === 2) return { parent: null, text: entry.text };
  const parent = toc
    .slice(0, at)
    .reverse()
    .find((e) => e.level === 2);
  return { parent: parent?.text ?? null, text: entry.text };
};

/** The open list's height: down to 8 px above the viewport bottom or the adhesion ad (`--ad-bottom`), at most 32 rem. */
const fitPanel = (bar: HTMLElement | null, panel: HTMLElement | null) => {
  if (!bar || !panel) return;
  const top = Math.round(bar.getBoundingClientRect().bottom);
  panel.style.maxHeight = `min(32rem, calc(100dvh - ${top}px - var(--ad-bottom, 0px) - 0.5rem))`;
};

/**
 * The narrow form: a sticky 44 px bar (full column width, the page's own surface + hairlines) naming the current section;
 * it opens the whole list below it, over the page (panel surface, own scroll, the current entry in the middle). It closes on
 * a pick, Escape (focus back to the bar), an outside press, or focus leaving it (Tab past the last entry). Bleeds to the
 * screen edges through the main padding (Layout: px-3, sm:px-2).
 */
export const ContentsBar = ({ toc, active, hrefFor = defaultHref, onJump, defaultOpen = false, className }: ContentsBarProps) => {
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const trail = trailOf(toc, active);

  // Open: fit above the ad, and put the current entry in the middle (layout offsets, after the DOM is there).
  useLayoutEffect(() => {
    if (!open) return;
    fitPanel(root.current, panel.current);
    centerCurrent(panel.current);
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onScroll = () => fitPanel(root.current, panel.current);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  return (
    <nav
      ref={root}
      aria-label="On this page"
      // Focus leaving the bar and its list closes the list, so nothing focused ends up under it (WCAG 2.4.11).
      // A press on the list's own padding blurs to nothing (relatedTarget null): that is not leaving it, and presses
      // outside are the pointerdown listener's job (audit pass 2, P2).
      onBlur={(event) => {
        const to = event.relatedTarget as Node | null;
        if (open && to && !root.current?.contains(to)) setOpen(false);
      }}
      className={cn("sticky top-0 z-(--z-sticky) -mx-3 border-y border-line bg-surface-page px-3 sm:-mx-2 sm:px-2", className)}
      data-contents="bar"
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((was) => !was)}
        className="focus-ring-inset flex h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-control text-left"
      >
        <span className="shrink-0 text-secondary font-medium text-fg-muted">On this page</span>
        {trail && (
          <>
            <span aria-hidden className="shrink-0 text-fg-meta">
              ·
            </span>
            <span className="min-w-0 flex-1 truncate text-body text-fg">
              {trail.parent && <span className="text-fg-muted">{trail.parent} › </span>}
              {trail.text}
            </span>
          </>
        )}
        <ChevronDown aria-hidden className={cn("ml-auto size-4 shrink-0 text-fg-muted", open && "rotate-180")} />
      </button>
      {open && (
        <div
          ref={panel}
          id={panelId}
          className="kit-pop-in absolute inset-x-0 top-full max-h-[min(60dvh,32rem)] origin-top overflow-y-auto overscroll-contain border-b border-line-strong bg-surface-panel px-3 pt-1 pb-3 shadow-raised sm:px-2"
        >
          <ContentsList toc={toc} active={active} hrefFor={hrefFor} onJump={onJump} size="touch" onPicked={() => setOpen(false)} />
        </div>
      )}
    </nav>
  );
};
