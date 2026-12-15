import { useId, useState, type ReactNode } from "react";
import { KitButton, KitInput, Pill } from "../../components/ui";
import type { PairRecipe } from "../../utilities/recipeUtils";
import { fmtInt, showingText } from "./format";
import type { Variant } from "./view";

// An opened row's recipes, ranked, each with its own number; only the side that varies is shown. 8 first, then pages of
// 25 ("Showing 8 of 5,360"); a group of more than 25 gets its own filter. On a narrow row the numbers wrap under the name
// (never over it).

const VARIANT_ROWS = 8;
const PAGE = 25;

/** The paging line: the kit PagingFooter's look and words, with thousands separators. */
const VariantPaging = ({ shown, total, onMore, onLess }: { shown: number; total: number; onMore: () => void; onLess: () => void }) => {
  const more = Math.min(PAGE, total - shown);
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line py-1.5 text-secondary text-fg-muted tabular-nums">
      <span>{showingText(shown, total)}</span>
      <span className="flex items-center gap-2">
        {shown > VARIANT_ROWS && (
          <KitButton variant="ghost" onClick={onLess}>
            Show less
          </KitButton>
        )}
        {more > 0 && (
          <KitButton variant="neutral" data-paging-more onClick={onMore}>
            Show {fmtInt(more)} more
          </KitButton>
        )}
      </span>
    </div>
  );
};

export const VariantList = ({
  variants,
  side,
  number,
  pickLabel,
  label,
  names,
}: {
  variants: readonly Variant[];
  /** What varies in one recipe ("5x Ghost", or "5x Ghost + 2x Caiman" in a matrix). */
  side: (recipe: PairRecipe) => ReactNode;
  /** The numbers at the right of one recipe (`index`: its rank among the shown ones). */
  number: (variant: Variant, index: number) => ReactNode;
  pickLabel: string;
  label: string;
  /** Names to filter by (the varying side's names). */
  names: (recipe: PairRecipe) => string;
}) => {
  const [shown, setShown] = useState(VARIANT_ROWS);
  const [term, setTerm] = useState("");
  const filterId = useId();
  const q = term.trim().toLowerCase();
  const list = q ? variants.filter((v) => names(v.recipe).toLowerCase().includes(q)) : variants;
  return (
    <>
      {variants.length > PAGE && (
        <div className="relative mb-1 max-w-64">
          <label htmlFor={filterId} className="sr-only">
            Filter these recipes
          </label>
          <KitInput
            id={filterId}
            type="search"
            placeholder={`Filter these ${fmtInt(variants.length)}...`}
            value={term}
            data-variant-filter
            onChange={(e) => {
              setTerm(e.target.value);
              setShown(VARIANT_ROWS);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !term) return;
              // Clears the filter; the next Escape closes the row.
              e.preventDefault();
              e.stopPropagation();
              setTerm("");
            }}
            className="w-full pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
          />
        </div>
      )}
      <ol aria-label={label} className="min-w-0 pr-2 @[48rem]/recipes:pr-9" data-variants>
        {list.slice(0, shown).map((variant, i) => (
          <li
            key={`${variant.recipe.input1}+${variant.recipe.input2}x${variant.recipe.quantity}`}
            data-score={variant.score}
            className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line py-1 last:border-0 pointer-coarse:min-h-11"
          >
            <span className="w-5 shrink-0 text-right text-meta text-fg-meta tabular-nums @[48rem]/recipes:w-6">{i + 1}</span>
            <span className="flex grow basis-24 flex-wrap items-center gap-x-1.5 gap-y-0.5 @[48rem]/recipes:basis-40">{side(variant.recipe)}</span>
            <span className="ml-auto flex shrink-0 items-center gap-2 text-secondary">
              {variant.pick && <Pill tone="select">{pickLabel}</Pill>}
              {number(variant, i)}
            </span>
          </li>
        ))}
      </ol>
      {list.length === 0 && <p className="py-2 text-secondary text-fg-meta">No recipe here matches “{term.trim()}”.</p>}
      {list.length > VARIANT_ROWS && (
        <VariantPaging
          shown={Math.min(shown, list.length)}
          total={list.length}
          onMore={() => setShown((n) => n + PAGE)}
          onLess={() => setShown(VARIANT_ROWS)}
        />
      )}
    </>
  );
};
