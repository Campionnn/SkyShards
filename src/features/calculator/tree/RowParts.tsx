import { RotateCcw } from "lucide-react";
import { Bone, ChipButton, cn, KitTooltip, RecipeEquation } from "../../../components/ui";
import type { RecipeOverride } from "../../../types/types";
import { ShardLabel } from "../../shard/ShardLabel";
import type { LabelSize } from "../../shard/labelParts";
import { useCalculator } from "../context";
import type { TreeInput } from "./rows";
import { useShardLabels } from "./shardLabels";
import type { ChipInfo } from "./ways";

// Small pieces of the Fusion Tree's rows, its steps, the pinned bar and the inspector. Inside a row (a treeitem / a step
// button) nothing is a control of its own: the chevron, the chip and ↺ are pointer shortcuts (aria-hidden); keyboards and
// screen readers get the same through the row (Enter, arrows, its description) and the inspector.

/**
 * A shard name by id: `ShardLabel` with a small `shard` object from the visit's one label table (never a result's
 * `data.shards`: a new table per recalculation, which React 19 dev's render log diffs into memory). Outside the calculator,
 * the table of the ShardLabelsContext around it.
 */
export const Label = ({
  id,
  size,
  quantity,
  interactive = false,
  truncate,
  className,
}: {
  id: string;
  size?: LabelSize;
  quantity?: number | string | null;
  interactive?: boolean;
  truncate?: boolean;
  className?: string;
}) => {
  const s = useShardLabels()[id];
  if (!s) return <span className="text-fg-meta">{id}</span>;
  return (
    <ShardLabel
      shard={{ id, name: s.name, rarity: s.rarity }}
      size={size}
      quantity={quantity}
      interactive={interactive}
      truncate={truncate}
      className={className}
    />
  );
};

/** "= 45x Glacite Walker + 18x Alligator": static labels; a term never breaks inside. */
export const Equation = ({ inputs, operator = "=", className }: { inputs: readonly TreeInput[]; operator?: "=" | "←" | null; className?: string }) => (
  <RecipeEquation
    operator={operator}
    className={className}
    terms={inputs.map((input, index) => (
      <Label key={`${input.shard}-${index}`} id={input.shard} quantity={input.quantity} size="s" />
    ))}
  />
);

/**
 * "68 other ways  +7 sec total": how many other ways and what the best one does to the whole plan. A pointer shortcut to the
 * inspector; a bone while the ways are being priced. Emphasis only when a cheaper way exists (the gain chip); otherwise it
 * stays in the meta tone, so the rows that can be improved stand out (critique 2026-12-09 §4).
 */
export const WaysChip = ({ chip, name, open, onOpen }: { chip: ChipInfo | undefined; name: string; open: boolean; onOpen: () => void }) => {
  if (chip === undefined) return <Bone className="h-6 w-28 animate-pulse motion-reduce:animate-none" />;
  const gain = !!chip.delta?.cheaper;
  return (
    <KitTooltip label={`Compare the ways to make ${name}`} hint={chip.delta ? `The best other way: ${chip.delta.text}` : undefined} side="top">
      <ChipButton
        as="span"
        data-ways-chip
        data-ways-gain={gain || undefined}
        selected={open}
        tone={gain ? "gain" : "neutral"}
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
        className={cn(!open && !gain && "border-line bg-transparent font-normal text-fg-meta")}
      >
        <span>
          {chip.count.toLocaleString("en-US")} other {chip.count === 1 ? "way" : "ways"}
        </span>
        {chip.delta && <span className={cn("tabular-nums", gain && "font-semibold")}>{chip.delta.text}</span>}
      </ChipButton>
    </KitTooltip>
  );
};

/** ↺ on a pinned row: back to the cheapest way (the inspector's "Use the cheapest again" for keyboards). */
export const UnpinShortcut = ({ onUnpin }: { onUnpin: () => void }) => (
  <KitTooltip label="Use the cheapest again" side="top">
    <span
      aria-hidden
      data-unpin-shortcut
      onClick={(e) => {
        e.stopPropagation();
        onUnpin();
      }}
      className="hit-area relative inline-grid size-6 shrink-0 cursor-pointer place-items-center rounded-control text-fg-muted transition-colors duration-(--duration-hover) hover:bg-surface-hover hover:text-fg pointer-coarse:size-11 [&>svg]:size-3.5"
    >
      <RotateCcw />
    </span>
  </KitTooltip>
);

/** A pinned recipe in words: "Caiman ← 2x Alligator + 5x Ghost" (farmed / bought: "← Direct" / "← Bazaar"). */
export const PinText = ({ override }: { override: RecipeOverride }) => {
  const { byId, ironManView } = useCalculator();
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 text-secondary">
      <Label id={override.shardId} size="s" />
      {override.recipe ? (
        <Equation operator="←" inputs={override.recipe.inputs.map((id) => ({ shard: id, quantity: byId.get(id)?.fuse_amount ?? 1 }))} />
      ) : (
        <RecipeEquation
          operator="←"
          terms={[
            <span key="direct" className="text-fg-body">
              {ironManView ? "Direct" : "Bazaar"}
            </span>,
          ]}
        />
      )}
    </span>
  );
};
