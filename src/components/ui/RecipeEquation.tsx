import type { ReactNode } from "react";
import { cn } from "./cn";

// "= 60x Glacite Walker + 24x Alligator" (docs/design-system/components.md "RecipeEquation"; the Calculator mockup's
// tree/RowParts.tsx Equation): the inputs of a fusion as a line of terms, usually `ShardLabel size="s"
// interactive={false}` with a quantity. A term never breaks inside; a narrow row wraps between terms. The operators are
// drawn, and screen readers hear "made from … plus …" instead.

export interface RecipeEquationProps {
  /** The inputs ("350x Glacite Walker"), in recipe order. */
  terms: ReactNode[];
  /** Before the first term: "=" (default, a tree row), "←" (a pinned recipe after its output), or none. */
  operator?: "=" | "←" | null;
  className?: string;
}

export const RecipeEquation = ({ terms, operator = "=", className }: RecipeEquationProps) => (
  // No min-w-0: the equation is never narrower than its widest term, so a flex row wraps it under the name instead of
  // letting a term run under its neighbours.
  <span className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-secondary text-fg-meta", className)}>
    {terms.map((term, index) => {
      const op = index === 0 ? operator : "+";
      return (
        // Recipe terms have no id of their own and never reorder.
        <span key={index} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {op && (
            <>
              <span aria-hidden>{op}</span>
              <span className="sr-only">{index === 0 ? "made from" : "plus"}</span>
            </>
          )}
          {term}
        </span>
      );
    })}
  </span>
);
