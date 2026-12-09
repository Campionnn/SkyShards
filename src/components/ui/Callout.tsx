import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import { InfoHint } from "./InfoHint";
import { IconButton } from "./kit";

// Callout (docs/design-system/components.md "Callout"): an inline notice in place of an onboarding or promo modal (the
// calculator's first-run "Choose Profile", the Greenhouse promo). A heading (its explanation behind the "?", named
// "About <title>"), one short line under it, actions, and a dismiss button in the corner; an optional body under it
// (choices). No icon before the title, no explanation paragraph. Tones by role only: info is neutral, warn / problem
// use their role tints. Narrow: the actions wrap under the text, the dismiss button stays in the corner. The caller
// remembers a dismissal (a localStorage slot).

export type CalloutTone = "info" | "warn" | "problem";

const TONE: Record<CalloutTone, string> = {
  info: "border-line-strong bg-surface-card",
  warn: "border-warn/25 bg-warn/5",
  problem: "border-problem/25 bg-problem/5",
};

export interface CalloutProps {
  title: string;
  /** The explanation, behind the "?" next to the title (named "About <title>"). */
  hint?: ReactNode;
  /** The hint's heading (default: the title). */
  hintTitle?: ReactNode;
  /** One short line under the title. */
  meta?: ReactNode;
  actions?: ReactNode;
  /** Shows the dismiss button. */
  onDismiss?: () => void;
  dismissLabel?: string;
  tone?: CalloutTone;
  /** The title's level in the page outline (default 2). */
  headingLevel?: 2 | 3;
  className?: string;
  /** Under the text (a choice). */
  children?: ReactNode;
}

export const Callout = ({
  title,
  hint,
  hintTitle,
  meta,
  actions,
  onDismiss,
  dismissLabel = "Close",
  tone = "info",
  headingLevel = 2,
  className,
  children,
}: CalloutProps) => {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <section aria-label={title} className={cn("min-w-0 rounded-container border py-2 pr-2 pl-3", TONE[tone], className)}>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 py-0.5">
          <div className={cn("min-w-0", meta ? "flex-[1_1_16rem]" : "flex-auto")}>
            <Heading className="flex min-h-7 items-center gap-1.5 text-body font-semibold text-fg">
              {title}
              {hint && (
                <InfoHint title={hintTitle ?? title} label={`About ${title}`} width={300}>
                  {hint}
                </InfoHint>
              )}
            </Heading>
            {meta && <p className="text-secondary text-fg-muted">{meta}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
        {onDismiss && (
          <IconButton aria-label={dismissLabel} onClick={onDismiss} className="shrink-0">
            <X />
          </IconButton>
        )}
      </div>
      {children && <div className="mt-2 mb-1 min-w-0 pr-1">{children}</div>}
    </section>
  );
};
