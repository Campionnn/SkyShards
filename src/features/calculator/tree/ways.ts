import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { deltaText, isNegligible } from "../format";

// The "other ways" to make a shard (engine `recipeOptions`, priced per shard of the shown tree) as the tree's chips and the
// inspector read them (mockup-spec §3): the whole-plan delta of the best other way is the main number ("+7 sec total", gain
// when cheaper); without one, the per-shard share against the current way ("+4% each").

export interface WaysView {
  /** Finite ways, cheapest first (the engine's order). */
  options: RecipeOptionCost[];
  current: RecipeOptionCost | null;
  /** Finite ways other than the current one, cheapest first. */
  others: RecipeOptionCost[];
  /** The other way with the best whole-plan delta (or the cheapest per shard when none has one). */
  best: RecipeOptionCost | null;
  /** Its whole-plan delta (negative = the plan gets cheaper), or null when the engine gave none. */
  planDelta: number | null;
  /** Its per-shard delta as a % of the current way (only when there is no plan delta). */
  pct: number | null;
  /** Finite recipes ("All N recipes"; farming / buying is not a recipe). */
  recipes: number;
  /** Ways that can't be made with these settings. */
  impossible: number;
  /** Farming / buying it, when possible. */
  direct: RecipeOptionCost | null;
}

const finite = (option: RecipeOptionCost) => Number.isFinite(option.unitCostWithInventory);

/** One view per options array (an answer is never changed; common shards have thousands of ways and every row reads them). */
const views = new WeakMap<readonly RecipeOptionCost[], WaysView>();

export const viewWays = (all: readonly RecipeOptionCost[] | null | undefined): WaysView | null => {
  if (!all) return null;
  let view = views.get(all);
  if (!view) views.set(all, (view = computeWays(all)));
  return view;
};

const computeWays = (all: readonly RecipeOptionCost[]): WaysView => {
  const options = all.filter(finite);
  const current = options.find((option) => option.isCurrent) ?? null;
  const others = options.filter((option) => !option.isCurrent);
  const planned = others.filter((option) => option.planDelta !== undefined);
  const best = planned.length ? planned.reduce((a, b) => (b.planDelta! < a.planDelta! ? b : a)) : (others[0] ?? null);
  const base = current?.unitCostWithInventory ?? 0;
  return {
    options,
    current,
    others,
    best,
    planDelta: best?.planDelta ?? null,
    pct: best && best.planDelta === undefined && base > 0 ? (best.delta / base) * 100 : null,
    recipes: options.filter((option) => option.recipe).length,
    impossible: all.length - options.length,
    direct: options.find((option) => option.recipe === null) ?? null,
  };
};

/** A per-shard delta as a share of the current way: "+4%", "−2%", "+<1%"; twice the cost or more: "×18". */
export const pctText = (pct: number): string => {
  if (pct >= 100) return `×${Math.round(1 + pct / 100)}`;
  const whole = Math.round(pct);
  if (whole === 0) return pct === 0 ? "±0%" : pct > 0 ? "+<1%" : "−<1%";
  return whole > 0 ? `+${whole}%` : `−${Math.abs(whole)}%`;
};

/** The cheapest other way per shard against the current one (the "≥ 2× the cost" test for Direct / Bazaar rows). */
const cheapestRatio = (w: WaysView): number => {
  const current = w.current?.unitCostWithInventory ?? 0;
  const cheapest = w.others[0]?.unitCostWithInventory ?? Infinity;
  return current > 0 ? cheapest / current : Infinity;
};

/**
 * Whether a row shows its "N other ways · +7 sec total" chip: not without another way, and not on a Direct / Bazaar row
 * whose cheapest other way costs twice as much or more (the row and its menu still open the inspector).
 */
export const showsChip = (w: WaysView, direct: boolean): boolean => w.others.length > 0 && !(direct && cheapestRatio(w) >= 2);

export interface DeltaView {
  text: string;
  /** Cheaper than the current way (shown as a gain). */
  cheaper: boolean;
}

/** The chip's delta: the whole-plan delta ("+7 sec total"), or the per-shard % when there is none ("+4% each"). */
export const chipDelta = (w: WaysView, ironManView: boolean): DeltaView | null => {
  if (w.planDelta !== null) {
    // A tie reads "same total" (not "±0 sec total": verifier2 P2).
    if (isNegligible(w.planDelta, ironManView)) return { text: "same total", cheaper: false };
    return { text: `${deltaText(w.planDelta, ironManView)} total`, cheaper: w.planDelta < 0 };
  }
  if (w.pct !== null) return { text: `${pctText(w.pct)} each`, cheaper: w.pct < -0.5 };
  return null;
};

export interface ChipInfo {
  /** Other ways ("68 other ways"). */
  count: number;
  delta: DeltaView | null;
}

/**
 * A row's chip: undefined while its ways are being priced, null when the row shows none (no other way, or a Direct /
 * Bazaar row whose other ways cost 2× or more).
 */
export const chipOf = (options: readonly RecipeOptionCost[] | undefined, direct: boolean, ironManView: boolean): ChipInfo | null | undefined => {
  if (!options) return undefined;
  const w = viewWays(options);
  if (!w || !showsChip(w, direct)) return null;
  return { count: w.others.length, delta: chipDelta(w, ironManView) };
};

/** The chip in words (the row's description): "68 other ways, +7 sec total". */
export const chipWords = (chip: ChipInfo | null | undefined): string | null =>
  chip ? `${chip.count.toLocaleString("en-US")} other ${chip.count === 1 ? "way" : "ways"}${chip.delta ? `, ${chip.delta.text}` : ""}` : null;

export interface OptionDelta extends DeltaView {
  /** A whole-plan delta ("on the whole plan"); else a per-shard % ("per shard"). */
  plan: boolean;
}

/** An option's delta in the inspector: its whole-plan delta as the main number, or the per-shard % against the current way. */
export const optionDelta = (option: RecipeOptionCost, w: WaysView, ironManView: boolean): OptionDelta | null => {
  if (option.isCurrent) return null;
  if (option.planDelta !== undefined)
    return { text: deltaText(option.planDelta, ironManView), cheaper: option.planDelta < 0 && !isNegligible(option.planDelta, ironManView), plan: true };
  const base = w.current?.unitCostWithInventory ?? 0;
  if (base <= 0) return null;
  const pct = (option.delta / base) * 100;
  return { text: pctText(pct), cheaper: pct < -0.5, plan: false };
};

/** The pin toast's number: what the pin did to the whole plan ("+40 min total", "−3 sec total", "±0 sec total"). */
export const totalText = (value: number, ironManView: boolean): string => `${deltaText(value, ironManView)} total`;

/** "All N recipes": filter the ways by an input's name ("direct", "bazaar", "farm" find farming / buying). */
export const filterWays = (options: readonly RecipeOptionCost[], query: string, nameOf: (id: string) => string): RecipeOptionCost[] => {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((option) =>
    option.recipe
      ? option.recipe.inputs.some((id) => nameOf(id).toLowerCase().includes(q))
      : ["direct", "bazaar", "farm", "buy"].some((word) => word.includes(q)),
  );
};
