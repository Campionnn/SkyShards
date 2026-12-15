import type { ReactNode } from "react";
import { Bone, RecipeEquation, cn } from "../../components/ui";
import type { FusionJson } from "../../types/types";
import type { PairRecipe } from "../../utilities/recipeUtils";
import { shardIconUrl } from "../../utilities/shardIcon";
import { ShardLabel } from "../shard/ShardLabel";
import { fuseOf, plural, unitText } from "./format";

// The recipe lines on the kit RecipeEquation (every name a ShardLabel) and a price.

type Size = "s" | "m";

/** A term after the inputs ("→ 2x Boreal Owl"): never breaks inside; screen readers hear the word. */
const Term = ({ op, word, children }: { op: string; word: string; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <span aria-hidden className="text-fg-meta">
      {op}
    </span>
    <span className="sr-only">{word}</span>
    {children}
  </span>
);

const Others = ({ count }: { count: number }) =>
  count > 0 ? <span className="whitespace-nowrap text-secondary font-normal text-fg-meta">or {plural(count, "other")}</span> : null;

interface LineProps {
  fusion: FusionJson;
  size?: Size;
  /** -1: the names stay clickable (peek, menu) but are not Tab stops (a row's summary line, the headline: the row is the stop). */
  tabIndex?: number;
  /** Inside the line's wrap, after the last term: a row's numbers end the equation's last line on phones. */
  trailing?: ReactNode;
  className?: string;
}

/**
 * "5x Caiman or 28 others + 2x Ghost": a row's lead recipe (its best when priced), each varying side with "or N others".
 * The inputs are the kit RecipeEquation flattened into this line (`contents`), so the numbers wrap with them; terms never
 * break inside. Rows leave the output out (the question names it; the section says how many it makes).
 */
export const OutEquation = ({
  lead,
  leftOthers,
  rightOthers,
  fusion,
  size = "m",
  tabIndex,
  trailing,
  className,
}: LineProps & { lead: PairRecipe; leftOthers: number; rightOthers: number }) => (
  <span className={cn("flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1", className)}>
    <RecipeEquation
      operator={null}
      className="contents"
      terms={[
        <>
          <ShardLabel shardId={lead.input1} shards={fusion.shards} quantity={fuseOf(fusion, lead.input1)} size={size} tabIndex={tabIndex} />
          <Others count={leftOthers} />
        </>,
        <>
          <ShardLabel shardId={lead.input2} shards={fusion.shards} quantity={fuseOf(fusion, lead.input2)} size={size} tabIndex={tabIndex} />
          <Others count={rightOthers} />
        </>,
      ]}
    />
    {trailing}
  </span>
);

/** The picked shard as an icon with its quantity (the sheet's Used in): "2x ‹Grove icon›", named for screen readers, no Tab stop. */
export const HeldIcon = ({ shardId, fusion, copies = 1 }: { shardId: string; fusion: FusionJson; copies?: number }) => {
  const name = fusion.shards[shardId]?.name ?? shardId;
  const quantity = fuseOf(fusion, shardId) * copies;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={`${quantity}x ${name} (yours)`}>
      <span aria-hidden className="text-secondary text-fg-muted tabular-nums">
        {quantity}x
      </span>
      <img src={shardIconUrl(shardId)} alt="" aria-hidden loading="lazy" draggable={false} className="size-5 shrink-0 object-contain" />
      <span className="sr-only">
        {quantity}x {name}
      </span>
    </span>
  );
};

/**
 * Input mode, the true equation (the sheet's Used in): "2x ‹Grove› + 5x Bluebird or 18 others → 2x Boreal Owl". The
 * picked shard is an icon (not a Tab stop, not repeated as a name); X + X reads "4x ‹Grove›".
 */
export const InEquation = ({
  held,
  partner,
  others,
  output,
  quantity,
  fusion,
  size = "m",
  tabIndex,
  trailing,
  className,
}: LineProps & { held: string; partner: string; others: number; output: string; quantity: number }) => (
  <span className={cn("flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1", className)}>
    <RecipeEquation
      operator={null}
      className="contents"
      terms={
        partner === held && others === 0
          ? [<HeldIcon key="x" shardId={held} fusion={fusion} copies={2} />]
          : [
              <HeldIcon key="x" shardId={held} fusion={fusion} />,
              <>
                <ShardLabel shardId={partner} shards={fusion.shards} quantity={fuseOf(fusion, partner)} size={size} tabIndex={tabIndex} />
                <Others count={others} />
              </>,
            ]
      }
    />
    <Term op="→" word="makes">
      <ShardLabel shardId={output} shards={fusion.shards} quantity={quantity} size={size} tabIndex={tabIndex} />
    </Term>
    {trailing}
  </span>
);

/** A per-shard cost in its role colour; a bone while the engine works, "–" when it can't be made or isn't priced. */
export const Price = ({ value, ironman, loading, className }: { value: number | null; ironman: boolean; loading: boolean; className?: string }) =>
  value === null && loading ? (
    <Bone className={cn("inline-block h-3 w-14 align-middle", className)} />
  ) : value === null || !Number.isFinite(value) ? (
    <span className={cn("text-fg-meta", className)}>–</span>
  ) : (
    <span className={cn("tabular-nums", ironman ? "text-time" : "text-coin", className)}>{unitText(value, ironman)}</span>
  );
