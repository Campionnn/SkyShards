import { isNegligible } from "../calculator/format";
import { fmtHours, fmtInt, plural } from "../shard/sheetFormat";
import type { FusionJson } from "../../types/types";
import { formatLargeNumber } from "../../utilities/format";
import type { KeepInfo, Pricing } from "./pricing";
import type { Side } from "./model";

// The page's words and numbers (pure): the shard sheet's time format, ONE coin format for prices and deltas.

export { fmtInt, plural };

/** A per-shard cost in the profile's unit: "4 min 25 sec" (Ironman) or "1.25M" (Normal); "–" when it can't be made. */
export const unitText = (value: number, ironman: boolean): string => (!Number.isFinite(value) ? "–" : ironman ? fmtHours(value) : formatLargeNumber(value));

/** "+22 sec", "−33 sec", "+6.48K", "±0 sec": the same short form as the prices. */
export const deltaOf = (value: number, ironman: boolean): string => {
  if (!Number.isFinite(value)) return "–";
  if (isNegligible(value, ironman)) return ironman ? "±0 sec" : "±0";
  return `${value < 0 ? "−" : "+"}${unitText(Math.abs(value), ironman)}`;
};

/** The pick pill's word, as the sheet: a saved pin reads "Your pick", else Fastest / Cheapest. */
export const pickWord = (pricing: Pick<Pricing, "pinned" | "ironman">): string => (pricing.pinned ? "Your pick" : pricing.ironman ? "Fastest" : "Cheapest");

/** "fastest" / "cheapest". */
export const bestWord = (ironman: boolean): string => (ironman ? "fastest" : "cheapest");

/** The unit under the section heads: "per shard" / "coins per shard" (the sheet's words). */
export const unitHead = (ironman: boolean): string => (ironman ? "per shard" : "coins per shard");

/** Shard name for text (aria labels, buttons). */
export const nameOf = (fusion: Pick<FusionJson, "shards">, id: string): string => fusion.shards[id]?.name ?? id;

/** Shards of it one fusion takes. */
export const fuseOf = (fusion: Pick<FusionJson, "shards">, id: string): number => fusion.shards[id]?.fuse_amount ?? 2;

/** The question: "How to make" / "What can you make with". */
export const questionOf = (side: Side): string => (side === "out" ? "How to make" : "What can you make with");

/** The one-click swap to the other question for the same shard: "What can you make with Tiamat" / "How to make Grove". */
export const swapText = (side: Side, name: string): string => `${questionOf(side === "out" ? "in" : "out")} ${name}`;

/** "42 recipes"; while filtering "6 of 532 recipes". */
export const countText = (total: number, shown: number, filtering: boolean): string =>
  filtering ? `${fmtInt(shown)} of ${plural(total, "recipe")}` : plural(total, "recipe");

/** A section's meta: "39 recipes in 2 rows · per shard" / "3 recipes · coins per shard" / input "… · saves per shard made". */
export const sectionMeta = (rows: number, recipes: number, side: Side, ironman: boolean): string =>
  `${rows === recipes ? plural(recipes, "recipe") : `${plural(recipes, "recipe")} in ${plural(rows, "row")}`} · ${side === "in" ? "saves per shard made" : unitHead(ironman)}`;

/** "Showing 8 of 5,360": the opened row's paging line (thousands separators). */
export const showingText = (shown: number, total: number): string => `Showing ${fmtInt(shown)} of ${fmtInt(total)}`;

/** Input mode: what your X does in a recipe, in words. */
export interface Outcome {
  kind: "saves" | "loss" | "even" | "unknown";
  /** "saves 1 min 30 sec" · "costs 30 sec more than usual" · "same as usual" · "–". */
  text: string;
  /** Phones: "saves 1 min 30 sec" · "costs 30 sec more" (the row's last line has no room for "than usual"). */
  short: string;
}

/** Input mode: what your X does, from saves (per result shard; negative = costs more than the result's usual way). */
export const outcomeOf = (saves: number | null, ironman: boolean): Outcome => {
  if (saves === null || !Number.isFinite(saves)) return { kind: "unknown", text: "–", short: "–" };
  if (isNegligible(saves, ironman)) return { kind: "even", text: "same as usual", short: "same as usual" };
  if (saves > 0) return { kind: "saves", text: `saves ${unitText(saves, ironman)}`, short: `saves ${unitText(saves, ironman)}` };
  return { kind: "loss", text: `costs ${unitText(-saves, ironman)} more than usual`, short: `costs ${unitText(-saves, ironman)} more` };
};

/**
 * The holder's hint: how X was counted (the calculator's keep value, owner decision 8: never free). "counted at your “Value
 * of spare shards” (25 % of its 38 sec)" · "counted at what it sells for (4.9K after tax)" · "counted as worth nothing kept
 * (its fusion line is maxed)"; before the answer: "counted at your “Value of spare shards”".
 */
export const keepCountedText = (keep: KeepInfo | null, ironman: boolean): string => {
  if (!keep) return ironman ? "counted at your “Value of spare shards”" : "counted at what it sells for";
  if (keep.source === "maxed") return "counted as worth nothing kept (its fusion line is maxed)";
  if (keep.source === "sell") return `counted at what it sells for (${unitText(keep.value, false)} after tax)`;
  return `counted at your “Value of spare shards” (${Math.round((keep.share ?? 0) * 100)} % of its ${unitText(keep.minCost, ironman)})`;
};

/** The holder's hint, the whole sentence after "Saves": (one sentence; uses: X per fusion). */
export const holderHintText = (name: string, ironman: boolean, keep: KeepInfo | null): string =>
  `how much less one shard of the result ${ironman ? "takes" : "costs"} when its ${name} comes from your stack, ${keepCountedText(keep, ironman)}, than its usual ${bestWord(ironman)} way${
    ironman ? "" : " (often buying it, so a saving is about your profit)"
  }`;
