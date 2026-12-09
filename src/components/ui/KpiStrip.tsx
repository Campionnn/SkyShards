import type { ReactNode } from "react";
import { cn } from "./cn";
import { surface } from "./surface";

// Headline numbers (docs/design-system/components.md "KpiStrip"; the Calculator mockup's Results.tsx strip, Greenhouse's
// simulator KpiStrip): one card strip, the hero number large in its role colour, the rest as title-size facts, every
// number with its unit. No icon tiles. Fits by its own width (it is a size container): one wrapping row from 32 rem, a
// two-column grid below (phones, narrow columns). Replaces the legacy SummaryCard grids.

export type KpiTone = "time" | "coin" | "gain" | "problem";

const TONE: Record<KpiTone, string> = {
  time: "text-time",
  coin: "text-coin",
  gain: "text-gain",
  problem: "text-problem",
};

export interface KpiItem {
  /** Today's labels ("Time per Shard", "Total Cost", "Shards Produced"). */
  label: string;
  /** The number ("49", "1.21K", "111"); "—" when there is none. */
  value: ReactNode;
  /** Its unit, in the same style ("sec", "coins"): every coin amount has one. */
  unit?: string;
  /** A labelled detail after the value, small ("1 min crafting"); read after a comma. */
  suffix?: ReactNode;
  /** Role colour of the value: time / coin amounts, gain (> 0 saved), problem. Default `text-fg`. */
  tone?: KpiTone;
  /** The one big number (first in the strip, a rule after it). */
  hero?: boolean;
  /** The exact value on hover (a name / short description, not help). */
  title?: string;
}

export interface KpiStripProps {
  /** The region's name. */
  label?: string;
  items: KpiItem[];
  /** A meta line at the end ("Bazaar prices · 4 min ago"). */
  footer?: ReactNode;
  className?: string;
}

const Kpi = ({ item }: { item: KpiItem }) => (
  // Labels on one line at the top, values on one line at the bottom (the hero is taller). The hero's rule sits in the middle
  // of the 48 px after it; the two-column phone grid drops it.
  <div
    data-kpi={item.hero ? "hero" : undefined}
    className={cn(
      "flex min-w-0 shrink-0 flex-col justify-between gap-1",
      item.hero &&
        "relative mr-6 after:absolute after:-right-6 after:bottom-1 after:h-8 after:w-px after:bg-line @max-[32rem]/kpi:mr-0 @max-[32rem]/kpi:after:hidden",
    )}
  >
    <span className="text-secondary text-fg-muted">{item.label}</span>
    {/* The value and its suffix never split inside; a narrow cell wraps the suffix under the value. */}
    <span className="flex flex-wrap items-baseline gap-x-1.5">
      <span
        title={item.title}
        className={cn("whitespace-nowrap font-semibold tabular-nums", item.hero ? "text-hero" : "text-title", item.tone ? TONE[item.tone] : "text-fg")}
      >
        {item.value}
        {item.unit && ` ${item.unit}`}
      </span>
      {item.suffix != null && (
        <span className="whitespace-nowrap text-secondary font-medium text-fg-meta tabular-nums">
          <span className="sr-only">, </span>
          {item.suffix}
        </span>
      )}
    </span>
  </div>
);

export const KpiStrip = ({ label = "Result", items, footer, className }: KpiStripProps) => (
  <div className={cn("@container/kpi min-w-0", className)}>
    <section
      aria-label={label}
      className={cn(
        surface.card,
        "flex flex-wrap items-stretch gap-x-6 gap-y-3 px-4 py-3.5 @max-[32rem]/kpi:grid @max-[32rem]/kpi:grid-cols-2 @max-[32rem]/kpi:gap-x-4",
      )}
    >
      {items.map((item) => (
        <Kpi key={item.label} item={item} />
      ))}
      {footer != null && <p className="col-span-2 self-end text-meta text-fg-meta @min-[32rem]/kpi:ml-auto">{footer}</p>}
    </section>
  </div>
);
