import { useMemo } from "react";
import { Bone, cn, Pill, RecipeEquation } from "../../../components/ui";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { calculateMultipliers } from "../../../services/fusionMath";
import { useCalculator } from "../context";
import { costText, deltaText, isNegligible, rateText } from "../format";
import { Label } from "./RowParts";
import { useTreeState } from "./treeState";
import { hasPlanTotal, usePlanDelta } from "./useWayPricing";
import { partnerOf, wayTotal } from "./waysGroups";

// The pieces the inspector's ways and the Alternative Recipes dialog share: a way as an equation, its cost "each" and its
// "Total:" for the shards the plan makes, a group's partner ("+ 5x Ghost"), and the whole-plan delta (the one number the
// ways are sorted by).

/** "5x Glacite Walker + 2x Alligator → 2x" (one fusion), or "Direct 3,774/hr" / "Bazaar 1,000 coins each". */
export const WayEquation = ({ option, shard, perFusion = false }: { option: RecipeOptionCost; shard: string; perFusion?: boolean }) => {
  const { byId, ironManView } = useCalculator();
  const { shown } = useTreeState();
  if (!option.recipe)
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-secondary">
        <span className="font-medium text-fg-body">{ironManView ? "Direct" : "Bazaar"}</span>
        {/* Ironman: the farming rate ("1,100/hr"; the time each follows). Normal: the price is the "each" beside it already. */}
        {ironManView && <span className="text-fg-meta tabular-nums">{rateText(shown?.data.shards[shard]?.rate ?? 0, true)}</span>}
      </span>
    );
  const { inputs, outputQuantity } = option.recipe;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-secondary">
      <RecipeEquation
        operator={null}
        className="text-secondary"
        terms={inputs.map((id, index) => (
          <span key={`${id}-${index}`} className="inline-flex items-center gap-1.5">
            <Label id={id} quantity={byId.get(id)?.fuse_amount ?? 1} size="s" />
            {/* The output sticks to the last term ("5x Ghost → 2x"). */}
            {index === inputs.length - 1 && <span className="text-fg-meta tabular-nums">→ {outputQuantity}x</span>}
          </span>
        ))}
      />
      {perFusion && <span className="whitespace-nowrap text-fg-meta">per fusion</span>}
    </span>
  );
};

/** "47 sec each" / "1,000 coins each": one shard made this way. */
export const EachText = ({ option, className }: { option: RecipeOptionCost; className?: string }) => {
  const { ironManView } = useCalculator();
  return (
    <span className={cn("whitespace-nowrap tabular-nums", ironManView ? "text-time" : "text-coin", className)}>
      {costText(option.unitCostWithInventory, ironManView)} each
    </span>
  );
};

/** "Total: 1 hr 41 min": making the shards this plan needs this way (the old dialog's per-option total); nothing when none are made. */
export const TotalText = ({ option, need, className }: { option: RecipeOptionCost; need: number; className?: string }) => {
  const { outcome, ironManView } = useCalculator();
  const crocodile = useMemo(() => (outcome ? calculateMultipliers(outcome.params).crocodileMultiplier : 1), [outcome]);
  const total = wayTotal(option, need, crocodile);
  if (total === null) return null;
  return (
    <span className={cn("whitespace-nowrap tabular-nums", ironManView ? "text-time" : "text-coin", className)}>Total: {costText(total, ironManView)}</span>
  );
};

/** A group's other input: "+ 5x Ghost" (with "Reptile" / "Current" where they apply). Static: the row around it is the control. */
export const PartnerText = ({ option, groupKey, tags = true }: { option: RecipeOptionCost; groupKey: string; tags?: boolean }) => {
  const { byId } = useCalculator();
  if (!option.recipe) return null;
  const partner = partnerOf(option.recipe, groupKey);
  const info = byId.get(partner);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-secondary">
      <span aria-hidden className="text-fg-meta">
        +
      </span>
      <span className="sr-only">with</span>
      <Label id={partner} quantity={info?.fuse_amount ?? 1} size="s" truncate className="min-w-0" />
      {tags && info?.family?.includes("Reptile") && <Pill>Reptile</Pill>}
      {tags && option.isCurrent && <Pill tone="select">Current</Pill>}
    </span>
  );
};

/**
 * The way's whole-plan delta: "+4 min on the whole plan" (gain when cheaper). The engine's number for the ways it re-planned
 * (each group's best, farming); a partner picked in a group is re-planned on demand (a bone meanwhile, "—" if it can't be).
 * Not shown while the plan has no finite total (a target with no way at all): no way changes that.
 */
export const PlanDelta = ({ shard, option }: { shard: string; option: RecipeOptionCost }) => {
  const { ironManView, outcome } = useCalculator();
  const value = usePlanDelta(shard, option);
  if (!hasPlanTotal(outcome)) return null;
  const cheaper = typeof value === "number" && value < 0 && !isNegligible(value, ironManView);
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1 text-secondary" aria-busy={value === undefined || undefined}>
      {value === undefined ? (
        <Bone className="inline-block h-4 w-14 animate-pulse motion-reduce:animate-none" />
      ) : (
        <b className={cn("text-body font-semibold tabular-nums", cheaper ? "text-gain" : "text-fg")}>{value === null ? "—" : deltaText(value, ironManView)}</b>
      )}
      <span className="text-fg-muted">on the whole plan</span>
    </span>
  );
};
