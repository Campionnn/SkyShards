import type { FusionJson } from "../../types/types";
import { fmtInt, fuseOf, nameOf, pickWord, plural, unitText } from "./format";
import { distinctCount, othersOf, partnerOf, type Side } from "./model";
import type { Pricing } from "./pricing";
import type { ShownRow } from "./view";

// What a row says to screen readers and lists in its Shift+F10 menu (pure).

const others = (n: number) => (n > 0 ? ` or ${plural(n, "other")}` : "");

export interface RowFacts {
  /** Output mode: how many other shards each varying side offers. */
  left: number;
  right: number;
  /** Input mode: the lead recipe's partner and how many other partners the row has. */
  partner: string;
  partnerOthers: number;
}

export const rowFacts = (shown: ShownRow, shardId: string): RowFacts => {
  const recipes = shown.variants.map((v) => v.recipe);
  const { left, right } = othersOf(shown.row, recipes);
  return { left, right, partner: partnerOf(shown.lead.recipe, shardId), partnerOthers: distinctCount(recipes.map((r) => partnerOf(r, shardId))) - 1 };
};

/**
 * The row button's name: what it shows, then what it opens, then the menu key. Output: "2x Caiman plus 5x Ghost or 28 others:
 * 4 min 25 sec, Fastest. 29 recipes. Shift+F10: its shards". Input: "Boreal Owl from your Grove plus 5x Bluebird or 18 others:
 * costs 1.3 sec more than usual, usually 1 min 39 sec. 19 recipes. Shift+F10: its shards".
 */
export const rowLabel = (shown: ShownRow, side: Side, shardId: string, fusion: FusionJson, pricing: Pick<Pricing, "pinned" | "ironman">): string => {
  const facts = rowFacts(shown, shardId);
  const { lead } = shown;
  const named = (id: string) => `${fuseOf(fusion, id)}x ${nameOf(fusion, id)}`;
  const what =
    side === "out"
      ? `${named(lead.recipe.input1)}${others(facts.left)} plus ${named(lead.recipe.input2)}${others(facts.right)}: ${
          lead.value !== null ? unitText(lead.value, pricing.ironman) : "not ranked"
        }${shown.pick ? `, ${pickWord(pricing)}` : shown.delta ? `, ${shown.delta}` : ""}`
      : `${nameOf(fusion, shown.row.output)} from your ${nameOf(fusion, shardId)} plus ${named(facts.partner)}${others(facts.partnerOthers)}: ${
          shown.outcome?.text ?? "not ranked"
        }${shown.usually ? `, ${shown.usually}` : ""}`;
  const count = shown.variants.length;
  return `${what}. ${count > 1 ? `${fmtInt(count)} recipes` : "Actions"}. Shift+F10: its shards`;
};

/**
 * Every shard the row shows, each with the quantity it shows ("2x Caiman", "5x Ghost", "2x Tiamat"): output rows list the
 * result too (the question's shard); input rows your shard, the partner (unless it is your shard again) and the result.
 */
export const rowShards = (shown: ShownRow, side: Side, shardId: string, fusion: FusionJson): [id: string, quantity: number][] => {
  const { recipe } = shown.lead;
  if (side === "out")
    return [
      [recipe.input1, fuseOf(fusion, recipe.input1)],
      [recipe.input2, fuseOf(fusion, recipe.input2)],
      [shown.row.output, recipe.quantity],
    ];
  const partner = partnerOf(recipe, shardId);
  return [
    [shardId, fuseOf(fusion, shardId)],
    ...(partner !== shardId ? [[partner, fuseOf(fusion, partner)] as [string, number]] : []),
    [shown.row.output, recipe.quantity],
  ];
};
