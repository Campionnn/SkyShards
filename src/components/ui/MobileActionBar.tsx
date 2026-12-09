import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "./cn";

// A phone's bottom action bar (docs/design-system/components.md "MobileActionBar"; patterns.md "Phones"; corrections.md
// Greenhouse #10): fixed at the viewport bottom but docked above Mediavine's adhesion ad (`--ad-bottom`), one 44 px row on
// the panel surface. While it is mounted it keeps `--bar-inset` on <html> = its height + the ad, which the site chrome turns
// into the page's bottom padding and `scroll-padding-bottom` (the footer and focused controls stay clear of it, WCAG
// 2.4.11). Render it only in the stacked (phone) layout.

const INSET = "--bar-inset";

export interface MobileActionBarProps {
  /** One row: a shrinking left group (`min-w-0 flex-1`, truncating) + a fixed right group (`size="touch"` buttons). */
  children: ReactNode;
  className?: string;
  /** Names the bar as a region landmark ("Result"). */
  label?: string;
}

export const MobileActionBar = ({ children, className, label }: MobileActionBarProps) => {
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const html = document.documentElement;
    const fit = () => html.style.setProperty(INSET, `calc(${Math.ceil(el.getBoundingClientRect().height)}px + var(--ad-bottom, 0px))`);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => {
      ro.disconnect();
      html.style.removeProperty(INSET);
    };
  }, []);
  return (
    <div
      ref={bar}
      role={label ? "region" : undefined}
      aria-label={label}
      data-mobile-action-bar
      className={cn(
        "fixed inset-x-0 bottom-[var(--ad-bottom,0px)] z-(--z-bar) box-border border-t border-line-strong bg-surface-panel px-3 pt-2",
        // The home-indicator inset, less what the ad already covers (the ad sits in the safe area, not the bar).
        "pb-[max(0.5rem,calc(env(safe-area-inset-bottom,0px)_-_var(--ad-bottom,0px)))]",
        className,
      )}
    >
      <div className="flex min-h-11 items-center gap-3">{children}</div>
    </div>
  );
};
