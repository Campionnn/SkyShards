import type { RecipeOptionCost } from "../../engine/recipeOptions";
import type { ShardUses } from "../../engine/shardUses";
import type { Recipe } from "../../types/types";
import { copiesOf, recipeKey } from "./model";

// What the engine says about one case, in the page's words (pure; the hook is usePricing.ts):
// · How to make X: the `shardSheet` job (the shard sheet's own ranking: every recipe priced per shard with nothing owned,
//   the calculator's pick, a saved pin).
// · What can you make with X (the holder): the `shardUses` job (every recipe using X, priced with X at the player's "Value
//   of spare shards", and each result's usual way).

/** A result's best way: per shard, and whether it is getting it directly (hunt / buy). */
export interface BestWay {
  unitCost: number;
  direct: boolean;
  /** recipeKey of the best recipe; null when getting it directly is best. */
  key: string | null;
}

/** How the holder's X was valued (for the hint): λ per X, X's min cost, and where λ came from. */
export interface KeepInfo {
  value: number;
  minCost: number;
  /** share: a share of the min cost (Ironman's "Value of spare shards"; Normal when the Bazaar doesn't list X) · sell: Normal's sell price after tax · maxed: its fusion line is maxed (worth 0 kept). */
  source: "share" | "sell" | "maxed";
  /** 0–1 for "share". */
  share: number | null;
}

/** loading: nothing yet · failed: the engine failed · unavailable: Normal without Bazaar prices (nothing to rank by). */
export type PricingStatus = "loading" | "ready" | "failed" | "unavailable";

export interface Pricing {
  status: PricingStatus;
  ironman: boolean;
  /** recipeKey → per shard (hours on Ironman, coins on Normal), inputs at their min cost, nothing owned. */
  cost: ReadonlyMap<string, number>;
  /** Input mode: recipeKey → per result shard with your X (X at its keep value, the partner at its min cost). */
  held: ReadonlyMap<string, number>;
  /** Input mode: recipeKey → how many X one fusion takes (fuse amount × copies). */
  uses: ReadonlyMap<string, number>;
  /** Shard id → its best way (output mode: the picked shard; input mode: every result). */
  best: ReadonlyMap<string, BestWay>;
  /** Input mode, Normal: result id → its Bazaar price (the direct way); absent when not sold. */
  bazaar: ReadonlyMap<string, number>;
  /** Input mode: how X was valued. */
  keep: KeepInfo | null;
  /** Output mode: the calculator's pick (a recipe key, "direct", or null). */
  chosenKey: string | null;
  /** Output mode: a saved recipe override pins the shard (the pill reads "Your pick"). */
  pinned: boolean;
}

const EMPTY_MAP: ReadonlyMap<string, never> = new Map<string, never>();

/** Nothing priced (yet). */
export const unpriced = (ironman: boolean, status: PricingStatus = "loading"): Pricing => ({
  status,
  ironman,
  cost: EMPTY_MAP,
  held: EMPTY_MAP,
  uses: EMPTY_MAP,
  best: EMPTY_MAP,
  bazaar: EMPTY_MAP,
  keep: null,
  chosenKey: null,
  pinned: false,
});

/** The key of an engine recipe made into `output`. */
export const engineKey = (output: string, recipe: Pick<Recipe, "inputs" | "outputQuantity">): string =>
  recipeKey(output, recipe.inputs[0], recipe.inputs[1], recipe.outputQuantity);

/** How to make `shardId`: the `shardSheet` answer (options cheapest first, the direct way among them) as the page's prices. */
export const fromShardSheet = (shardId: string, answer: { options: readonly RecipeOptionCost[]; pinned: boolean }, ironman: boolean): Pricing => {
  const cost = new Map<string, number>();
  let chosenKey: string | null = null;
  for (const option of answer.options) {
    if (!option.recipe) {
      if (option.isCurrent) chosenKey = "direct";
      continue;
    }
    const key = engineKey(shardId, option.recipe);
    // Mirrored pairs (A + B, B + A) share a key: the cheaper one counts.
    cost.set(key, Math.min(cost.get(key) ?? Infinity, option.unitCost));
    if (option.isCurrent) chosenKey = key;
  }
  const best = new Map<string, BestWay>();
  const first = answer.options[0];
  if (first) best.set(shardId, { unitCost: first.unitCost, direct: !first.recipe, key: first.recipe ? engineKey(shardId, first.recipe) : null });
  return { ...unpriced(ironman, "ready"), cost, best, chosenKey, pinned: answer.pinned };
};

/**
 * What you can make with `shardId`: the `shardUses` answer as the page's prices. `xFuse`: X per fusion (its fuse amount);
 * `share`: the share of X's min cost the job was given (for the hint's "25 % of its 38 sec").
 */
export const fromShardUses = (
  shardId: string,
  answer: Pick<ShardUses, "minCost" | "keepValue" | "keepSource" | "uses" | "results">,
  ironman: boolean,
  { xFuse, share }: { xFuse: number; share: number },
): Pricing => {
  const cost = new Map<string, number>();
  const held = new Map<string, number>();
  const uses = new Map<string, number>();
  for (const use of answer.uses) {
    const key = engineKey(use.output, use.recipe);
    cost.set(key, use.unitCost);
    held.set(key, use.held);
    uses.set(key, xFuse * copiesOf({ input1: use.recipe.inputs[0], input2: use.recipe.inputs[1] }, shardId));
  }
  const best = new Map<string, BestWay>();
  const bazaar = new Map<string, number>();
  for (const [output, way] of answer.results) {
    best.set(output, { unitCost: way.best.unitCost, direct: !way.best.recipe, key: way.best.recipe ? engineKey(output, way.best.recipe) : null });
    if (way.bazaar !== null) bazaar.set(output, way.bazaar);
  }
  const keep: KeepInfo = { value: answer.keepValue, minCost: answer.minCost, source: answer.keepSource, share: answer.keepSource === "share" ? share : null };
  return { ...unpriced(ironman, "ready"), cost, held, uses, best, bazaar, keep };
};
