import type { ReactNode, Ref } from "react";
import { cn } from "./cn";

// PageHeader (components.md "Content pages"; built for the content pages, S7, for every page). The page's one <h1> in the hero
// role, an optional meta line that carries data only ("Updated 15 Dec 2026", "325 shards · 12 custom rates"; never an
// explanation: that goes in `hint`, an InfoHint glued to the title), and optional actions on the right. No icon tile, no
// eyebrow label. The row wraps the actions under the title when narrow and never overflows (left group shrinks, right fixed).

export interface PageHeaderProps {
  /** The h1's text. Exactly one PageHeader (one h1) per page. */
  title: ReactNode;
  /** Data only, under the title (`text-secondary text-fg-meta`, tabular). */
  meta?: ReactNode;
  /** An `InfoHint` (the page's one explanation), kept on the title's last line. */
  hint?: ReactNode;
  /** Buttons or links on the right (they wrap under the title on narrow columns). */
  actions?: ReactNode;
  headingId?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  className?: string;
}

export const PageHeader = ({ title, meta, hint, actions, headingId, headingRef, className }: PageHeaderProps) => (
  <header className={cn("flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}>
    <div className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {/* tabIndex -1: a route change can move focus here (screen readers start at the page's name); no ring for that. */}
        <h1 id={headingId} ref={headingRef} tabIndex={-1} className="min-w-0 text-hero break-words text-fg outline-none">
          {title}
        </h1>
        {hint}
      </div>
      {meta != null && <p className="mt-1 text-secondary text-fg-meta tabular-nums">{meta}</p>}
    </div>
    {actions != null && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </header>
);
