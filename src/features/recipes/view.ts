import type { FusionJson } from "../../types/types";
import type { PairRecipe } from "../../utilities/recipeUtils";
import { deltaOf, fmtInt, nameOf, outcomeOf, plural, unitText, type Outcome } from "./format";
import { CATEGORIES, pairKey, recipeMatches, type Category, type RecipeResult, type RecipeRowModel, type Side } from "./model";
import type { Pricing } from "./pricing";

// What the page shows for one case (pure): today's groups, filtered by recipe (a row shows only the recipes the filter
// names), each row's recipes ranked, rows ranked best first. Output mode ranks by time / coins per shard (the shard
// sheet's ranking). Input mode (the holder) ranks by what your X saves against the result's usual way, most first; rows
// that read the same outcome go cheapest result first.

/** One recipe of a row, with the number it ranks by. */
export interface Variant {
  recipe: PairRecipe;
  /** Output mode: per shard. Input mode: saves (the result's usual way − with your X), negative = costs more. */
  value: number | null;
  /** Sorts ascending (output: the cost; input: −saves); Infinity when unpriced. */
  score: number;
  /** Output mode: the calculator's pick. Input mode: the result's usual way. */
  pick: boolean;
  /** Input mode: X per fusion. */
  uses: number | null;
  /** Input mode: per result shard with your X. */
  withYours: number | null;
}

export interface ShownRow {
  row: RecipeRowModel;
  /** The row's recipes the filter names, best first. */
  variants: Variant[];
  lead: Variant;
  /** Output mode: the calculator's pick is one of the row's recipes. */
  pick: boolean;
  /** Output mode: "+22 sec" against the fastest / cheapest way (null on the pick's row, or unpriced). */
  delta: string | null;
  /** Input mode. */
  outcome: Outcome | null;
  /** Input mode: "usually 1 min 39 sec" (the result's usual way). */
  usually: string | null;
  /** Input mode, Normal: the result's Bazaar price (shown in the opened row only). */
  bazaar: string | null;
  score: number;
}

export interface ShownSection {
  type: Category;
  heading: string;
  sub: string;
  rows: ShownRow[];
  /** Recipes shown (matches only while filtering). */
  recipes: number;
}

export interface View {
  sections: ShownSection[];
  recipes: number;
  rows: number;
  /** Every price is in: rows are in their final order (before that the page shows bones, so nothing reshuffles). */
  ranked: boolean;
  /** The best row overall (input mode: the most saved; output mode: the cheapest); null until ranked. */
  top: ShownRow | null;
}

const finite = (n: number | null | undefined): n is number => n !== null && n !== undefined && Number.isFinite(n);

export interface ViewInput {
  result: RecipeResult;
  side: Side;
  shardId: string;
  pricing: Pricing;
  filter: string;
  fusion: FusionJson;
}

/** Input mode: saves of one recipe (null while unpriced). */
const savesOf = (pricing: Pricing, recipe: PairRecipe): number | null => {
  const usual = pricing.best.get(recipe.output);
  const withYours = pricing.held.get(pairKey(recipe));
  return finite(withYours) && usual && finite(usual.unitCost) ? usual.unitCost - withYours : null;
};

const variantOf = (side: Side, pricing: Pricing) => {
  return (recipe: PairRecipe, at: number): Variant & { at: number } => {
    const key = pairKey(recipe);
    if (side === "out") {
      const cost = pricing.cost.get(key) ?? null;
      return { recipe, value: cost, score: cost ?? Infinity, pick: pricing.chosenKey === key, uses: null, withYours: null, at };
    }
    const saves = savesOf(pricing, recipe);
    return {
      recipe,
      value: saves,
      score: finite(saves) ? -saves : Infinity,
      pick: pricing.best.get(recipe.output)?.key === key,
      uses: pricing.uses.get(key) ?? null,
      withYours: pricing.held.get(key) ?? null,
      at,
    };
  };
};

/** Rows that read the same outcome ("costs 2.5 sec more than usual" ×10) go cheapest result first; stable otherwise. */
export const breakTies = <T extends { outcome: Outcome | null; usualCost: number; index: number }>(rows: T[]): T[] => {
  const out = [...rows];
  for (let start = 0; start < out.length;) {
    let end = start + 1;
    while (end < out.length && out[end].outcome?.text === out[start].outcome?.text) end++;
    if (end - start > 1) out.splice(start, end - start, ...out.slice(start, end).sort((a, b) => a.usualCost - b.usualCost || a.index - b.index));
    start = end;
  }
  return out;
};

export const buildView = ({ result, side, shardId, pricing, filter, fusion }: ViewInput): View => {
  const ironman = pricing.ironman;
  const ranked = pricing.status === "ready";
  const toVariant = variantOf(side, pricing);
  const overallBest = side === "out" ? pricing.best.get(shardId)?.unitCost : undefined;

  let top: ShownRow | null = null;
  let recipes = 0;
  let rowCount = 0;
  const sections: ShownSection[] = [];
  for (const category of CATEGORIES) {
    let shown: (ShownRow & { index: number; usualCost: number })[] = [];
    result.rows[category.type].forEach((row, index) => {
      const matching = row.recipes.filter((r) => recipeMatches(r, filter, fusion));
      if (matching.length === 0) return;
      const variants = matching
        .map(toVariant)
        .sort((a, b) => a.score - b.score || a.at - b.at)
        .map(({ recipe, value, score, pick, uses, withYours }): Variant => ({ recipe, value, score, pick, uses, withYours }));
      const lead = variants[0];
      const pick = side === "out" && variants.some((v) => v.pick);
      let delta: string | null = null;
      let outcome: Outcome | null = null;
      let usually: string | null = null;
      let bazaar: string | null = null;
      if (side === "out") {
        if (!pick && finite(lead.value) && finite(overallBest)) delta = deltaOf(lead.value - overallBest, ironman);
      } else {
        outcome = ranked ? outcomeOf(lead.value, ironman) : null;
        const way = pricing.best.get(row.output);
        if (way && finite(way.unitCost)) usually = `usually ${unitText(way.unitCost, ironman)}`;
        const price = pricing.bazaar.get(row.output);
        if (!ironman && finite(price)) bazaar = unitText(price, false);
      }
      const usualCost = side === "in" ? (pricing.best.get(row.output)?.unitCost ?? Infinity) : Infinity;
      shown.push({ row, variants, lead, pick, delta, outcome, usually, bazaar, score: lead.score, index, usualCost });
    });
    if (shown.length === 0) continue;
    if (ranked) {
      shown.sort((a, b) => a.score - b.score || a.index - b.index);
      if (side === "in") shown = breakTies(shown);
    }
    const count = shown.reduce((n, r) => n + r.variants.length, 0);
    recipes += count;
    rowCount += shown.length;
    for (const r of shown) if (finite(r.score) && (!top || r.score < top.score)) top = r;
    sections.push({ ...category, rows: shown, recipes: count });
  }
  return { sections, recipes, rows: rowCount, ranked, top: ranked ? top : null };
};

/** The best way's equation for the output headline: the row recipe the engine ranks first (null when getting it directly is best). */
export const bestRecipe = (result: RecipeResult, pricing: Pricing, shardId: string): PairRecipe | null => {
  const key = pricing.best.get(shardId)?.key;
  if (!key) return null;
  for (const category of CATEGORIES) for (const row of result.rows[category.type]) for (const r of row.recipes) if (pairKey(r) === key) return r;
  return null;
};

/** What a screen reader hears, politely, when ranking finishes or the filter changes the count. */
export const announcement = ({
  view,
  top,
  pricing,
  filter,
  total,
  side,
  name,
}: {
  view: View | null;
  top: ShownRow | null;
  pricing: Pricing;
  filter: string;
  total: number;
  side: Side | null;
  name: string | null;
}): string => {
  if (!view || !side) return "";
  if (filter.trim()) return view.rows === 0 ? `No recipes match “${filter.trim()}”` : `${fmtInt(view.recipes)} of ${plural(total, "recipe")}`;
  if (pricing.status === "loading") return "Ranking with your stats…";
  if (pricing.status !== "ready") return "";
  if (side === "out") return `Ranked ${plural(total, "recipe")}, ${pricing.ironman ? "fastest" : "cheapest"} first.`;
  return top?.outcome?.kind === "saves"
    ? `Ranked. Best use of your ${name}: ${top.outcome.text} per shard.`
    : `Ranked. Nothing made with ${name} beats its usual way.`;
};

/** Shard name helper for row labels: "2x Caiman". */
export const namedQuantity = (fusion: FusionJson, id: string, quantity: number): string => `${quantity}x ${nameOf(fusion, id)}`;
