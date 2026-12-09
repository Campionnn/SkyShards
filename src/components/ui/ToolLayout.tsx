import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { cn } from "./cn";
import { useRailHeight, type ToolLayoutMode } from "./toolLayoutMode";

// A tool page's frame (docs/design-system/components.md "ToolLayout", patterns.md "Tool page"; the Calculator mockup's
// calcMock/Layout.tsx + Greenhouse StickyRail / calculatorLayout.ts): settings rail · main column · optional right rail, by
// the content column's width (`useToolLayoutMode`). Stacked below 48 rem (settings above results), `17rem | 1fr` below
// 69 rem, `17rem | 1fr | 17rem` from there; the right rail renders only in "three". No outer card: the rails' content draws
// its own groups. Nothing overflows sideways: the stacked layout clips on x (`clip`, not `hidden`, so sticky children keep
// working) 4 px outside its content, which keeps focus rings visible but cuts touch hit areas that would widen the page.

const GRID: Record<ToolLayoutMode, string> = {
  stack: "grid grid-cols-1 gap-6 -mx-1 overflow-x-clip px-1",
  two: "grid grid-cols-[17rem_minmax(0,1fr)] gap-6",
  three: "grid grid-cols-[17rem_minmax(0,1fr)_17rem] gap-6",
};

export interface StickyRailProps {
  /** Names the rail for tools and tests (`data-rail`). The rail is no landmark: its content brings its own (h1, aside). */
  label: string;
  /** Sticky under the page top with its own scroll; false = a plain block (stacked layout). */
  enabled: boolean;
  /**
   * Keep the content's width when the rail scrolls: the scrollbar's gutter is reserved (`scrollbar-gutter: stable`) and the
   * rail grows into the grid gap by exactly that width (0 with overlay scrollbars: macOS, phones). Without it a classic
   * (Windows) scrollbar narrows the column by ~10 px only while it scrolls (S4 verifier: names cut, buttons wrapped).
   */
  reserveGutter?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * A side column that stays in view: sticky `top-4`, at most as tall as the viewport below its grid's top (above the bottom
 * ad), and scrolls on its own when its content is taller. Put it directly in a grid (ToolLayout does). The 20 px bottom padding holds
 * the 44 px touch hit areas (`hit-area`) of the last controls: without it they overflow the rail by a few px and real (non-overlay)
 * scrollbars show a permanent one (S4 verifier).
 */
export const StickyRail = ({ label, enabled, reserveGutter = false, className, children }: StickyRailProps) => {
  const rail = useRef<HTMLDivElement>(null);
  useRailHeight(rail, enabled);
  const reserve = enabled && reserveGutter;
  useLayoutEffect(() => {
    const el = rail.current;
    if (!el || !reserve) return;
    // With a stable gutter this is the gutter's width whether or not the rail scrolls (no borders on the rail).
    const gutter = el.offsetWidth - el.clientWidth;
    el.style.marginRight = gutter > 0 ? `-${gutter}px` : "";
    return () => {
      el.style.marginRight = "";
    };
  }, [reserve]);
  return (
    <div
      ref={rail}
      data-rail={label}
      className={cn(
        "min-w-0",
        enabled && "scrollbar-dark sticky top-4 self-start overflow-x-hidden overflow-y-auto overscroll-contain pb-5",
        reserve && "[scrollbar-gutter:stable]",
        className,
      )}
    >
      {children}
    </div>
  );
};

export interface ToolLayoutProps {
  /** From `useToolLayoutMode(ref)` on this layout (pass the same `ref`) or on an element around it. */
  mode: ToolLayoutMode;
  /** The settings column (stacked first). */
  left: ReactNode;
  /** The results / work column. A size container named `tool-main` (`@min-[36rem]/tool-main:` …). */
  main: ReactNode;
  /** The right rail (an inspector); rendered only in "three". */
  right?: ReactNode;
  leftLabel: string;
  rightLabel?: string;
  className?: string;
  mainClassName?: string;
  ref?: Ref<HTMLDivElement>;
}

export const ToolLayout = ({ mode, left, main, right, leftLabel, rightLabel = "Inspector", className, mainClassName, ref }: ToolLayoutProps) => {
  const stacked = mode === "stack";
  // The root keeps the column's width in every mode (the grid's negative margins live inside it), so measuring it with
  // `useToolLayoutMode` can't flip between two modes.
  return (
    <div ref={ref} data-layout={mode} className={cn("min-w-0", className)}>
      <div className={GRID[mode]}>
        {/* Sticky rails scroll, so they'd clip focus rings: 4 px of room on each side (6 on the right, past the scrollbar). The
            settings rail reserves its scrollbar's gutter in the grid gap (reserveGutter). */}
        <StickyRail label={leftLabel} enabled={!stacked} reserveGutter className={stacked ? undefined : "-ml-1 pr-1.5 pl-1"}>
          {left}
        </StickyRail>
        <div data-tool-main className={cn("@container/tool-main min-w-0", mainClassName)}>
          {main}
        </div>
        {mode === "three" && right != null && (
          <StickyRail label={rightLabel} enabled className="-mx-1 px-1">
            {right}
          </StickyRail>
        )}
      </div>
    </div>
  );
};
