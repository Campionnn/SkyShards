import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "./cn";
import type { Tone } from "./kit";

// A Pill you can press (docs/design-system/components.md "PillButton"; audit-2 P2-7, the mockup's rail/Provenance.tsx
// "edited" badge): the Pill look plus hover, the focus ring and a 24 px (44 px on touch) hit area. For provenance badges
// ("imported" / "edited" / "custom") that open a popover or a hint. `as="span"`: the same look without a button, for an
// InfoHint's `trigger` (the hint brings its own button).

const TONE: Record<Tone, string> = {
  neutral: "bg-fg-muted/10 text-fg-muted hover:bg-fg-muted/20 hover:text-fg-body",
  go: "bg-go/15 text-go-fg hover:bg-go/25",
  select: "bg-select/15 text-select-fg hover:bg-select/25",
  warn: "bg-warn/10 text-warn hover:bg-warn/20",
  problem: "bg-problem/15 text-problem hover:bg-problem/25",
};

export type PillButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: Tone;
  /** An uppercase label-style pill. */
  strong?: boolean;
  /** `span`: the look only (inside another button, e.g. an InfoHint trigger). */
  as?: "button" | "span";
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

export const PillButton = ({ tone = "neutral", strong, as = "button", className, children, type = "button", ref, ...rest }: PillButtonProps) => {
  const look = cn(
    "inline-flex shrink-0 items-center gap-1 rounded-inner px-1.5 py-px transition-colors duration-(--duration-hover) [&>svg]:size-3",
    strong ? "text-label uppercase" : "text-meta font-medium",
    TONE[tone],
    className,
  );
  if (as === "span") return <span className={look}>{children}</span>;
  return (
    <button ref={ref} type={type} {...rest} className={cn("hit-area focus-ring cursor-pointer disabled:pointer-events-none disabled:opacity-40", look)}>
      {children}
    </button>
  );
};
