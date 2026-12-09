import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "./cn";
import { KitButton } from "./kit";

// A view's non-result states (docs/design-system/components.md "EmptyState / ErrorState / ProgressLine", patterns.md
// "States"; the Calculator mockup's results/States.tsx). Never show the empty state for an error, and keep the last result
// visible while recalculating (the progress line over its top edge).

export interface EmptyStateProps {
  /** What to do to get a result ("Pick a shard to see how to make it"). */
  title: ReactNode;
  /** The secondary line (a link to the Guide, a hint). */
  children?: ReactNode;
  className?: string;
}

/** Nothing to show yet: a dashed box with a centred title and one secondary line. */
export const EmptyState = ({ title, children, className }: EmptyStateProps) => (
  <div
    data-empty-state
    className={cn("grid min-h-40 place-content-center rounded-container border border-dashed border-line-strong px-6 py-10 text-center", className)}
  >
    <p className="text-body font-medium text-fg">{title}</p>
    {children != null && <div className="mt-1 text-secondary text-fg-muted">{children}</div>}
  </div>
);

export interface ErrorStateProps {
  /** What failed ("Calculation failed"). */
  title: ReactNode;
  /** What it means for the user, in words ("Couldn't load Bazaar prices from Hypixel…"). */
  message?: ReactNode;
  /** The raw error, small (for bug reports). */
  detail?: ReactNode;
  /** Shows the retry button. */
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

/** Something failed: a problem-tone row (`role="alert"`) with the message, the raw detail and a retry button. */
export const ErrorState = ({ title, message, detail, onRetry, retryLabel = "Try again", className }: ErrorStateProps) => (
  <div role="alert" className={cn("flex flex-wrap items-start gap-x-4 gap-y-2 rounded-container border border-problem/25 bg-problem/5 px-4 py-3", className)}>
    <div className="min-w-0 flex-[1_1_16rem]">
      <p className="text-body font-semibold text-problem">{title}</p>
      {message != null && <p className="mt-0.5 text-secondary text-fg-body">{message}</p>}
      {detail != null && <p className="mt-1 break-words text-meta text-fg-meta">{detail}</p>}
    </div>
    {onRetry && (
      <KitButton size="sm" className="pointer-coarse:h-11" onClick={onRetry}>
        <RotateCcw aria-hidden /> {retryLabel}
      </KitButton>
    )}
  </div>
);

export interface ProgressLineProps {
  /** 0–1 for a determinate line; leave it out while the duration is unknown (a pulsing line). */
  value?: number;
  /** Position it (`absolute inset-x-0 -top-2.5` over a result that stays visible). */
  className?: string;
}

/**
 * A 2 px progress line (decorative, `aria-hidden`: say "Calculating…" in a status region or `aria-busy` the result). Without
 * `value` it pulses; reduced motion keeps it static.
 */
export const ProgressLine = ({ value, className }: ProgressLineProps) => {
  const determinate = value !== undefined && Number.isFinite(value);
  return (
    <div
      aria-hidden
      data-progress-line
      className={cn(
        "pointer-events-none h-0.5 overflow-hidden rounded-full",
        determinate ? "bg-line" : "animate-pulse bg-select/80 motion-reduce:animate-none",
        className,
      )}
    >
      {determinate && (
        <div
          className="h-full origin-left rounded-full bg-select transition-transform duration-(--duration-ink) ease-snappy motion-reduce:transition-none"
          style={{ transform: `scaleX(${Math.min(1, Math.max(0, value))})` }}
        />
      )}
    </div>
  );
};
