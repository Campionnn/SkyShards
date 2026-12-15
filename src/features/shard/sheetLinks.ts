import type { Shard } from "../../types/types";
import { calculatorLink, fusionLinesLink, profitsLink, recipesLink, shardPageLink } from "../links";

// The sheet's actions as router paths (features/links: slugs). Its own module, so every shard label can build them
// without loading the sheet's model.
export interface SheetLinks {
  /** The calculator with the shard as target (and the quantity left to max when some are fused). */
  calculate: string;
  /** Recipes, "how to make it". */
  recipes: string;
  /** Recipes, "what it makes". */
  usedIn: string;
  fusionLine: string;
  /** Profits showing the shard. */
  market: string;
  /** Profits showing the shard with its order book open (the Market section's "Depth chart in Profits", S-LABEL-07). */
  depthChart: string;
  /** /shards/<slug> (D9). */
  page: string;
}

export const sheetLinks = (shard: Pick<Shard, "name">, calculateQuantity: number | null = null): SheetLinks => ({
  calculate: calculatorLink(shard, calculateQuantity ?? undefined),
  recipes: recipesLink(shard, "out"),
  usedIn: recipesLink(shard, "in"),
  fusionLine: fusionLinesLink(shard),
  market: profitsLink({ shard }),
  depthChart: profitsLink({ shard, book: true }),
  page: shardPageLink(shard),
});
