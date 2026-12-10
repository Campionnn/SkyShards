import { groupRecipeOptions } from "../../../engine/recipeGroups";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { craftsForQuantity, getEffectiveOutputQuantity } from "../../../services/fusionMath";
import type { Recipe, Shard } from "../../../types/types";

// The inspector's grouped "other ways" (owner 2026-12-09: "the grouping ... was an important UX"; the old Alternative
// Recipes dialog, d50df21^ modals/alternativeOptions.ts): the shard's recipes grouped by their most common input
// (engine/recipeGroups, the same grouping the engine re-plans one option of per group with planScope "groups"), farming /
// buying apart and first. One number, one order: each group shows one way (its best other than the one in use, which the
// engine re-planned) with its whole-plan delta, the groups are sorted by that number, and the tree's chip shows the top one.
// A group's partner list is best first ("each" only; the way in use marked "Current"), with the interchangeable partners of
// a reptile line moved to the bottom so they don't crowd the top.

export type ShardInfo = Pick<Shard, "name" | "family" | "rarity">;
export type ShardInfoOf = (id: string) => ShardInfo | undefined;

export interface WaysGroup {
  /** The shared input ("Caiman (39 recipes)"). */
  key: string;
  /** Its recipes that can be made, in the partner list's order: best first, reptile lines' other partners last. */
  options: RecipeOptionCost[];
  /** The cheapest per shard. */
  best: RecipeOptionCost;
  /** The recipe in use, when this group holds it. */
  current: RecipeOptionCost | null;
  /** The way the group shows: its cheapest other than the one in use (the one the engine re-planned); the current one only in a group of just it. */
  shown: RecipeOptionCost;
  /** The shown way's whole-plan delta (the group's number and sort key); null when the engine gave none. */
  planDelta: number | null;
}

export interface WaysGroups {
  /** Farming / buying it, when possible and not the way in use (listed first). */
  direct: RecipeOptionCost | null;
  /** The groups, by their number (cheapest plan first). */
  groups: WaysGroup[];
}

const finite = (option: RecipeOptionCost) => Number.isFinite(option.unitCostWithInventory);

/** Cheapest per shard first; the current recipe leads a tie. */
const byCostThenCurrent = (a: RecipeOptionCost, b: RecipeOptionCost) =>
  a.unitCostWithInventory - b.unitCostWithInventory || (a.isCurrent === b.isCurrent ? 0 : a.isCurrent ? -1 : 1);

/** The recipe's other input than the group's (the group shard itself for "X + X"). */
export const partnerOf = (recipe: Recipe, key: string): string => (recipe.inputs[0] === key ? recipe.inputs[1] : recipe.inputs[0]);

/** Recipe partners from the same reptile line are interchangeable: only the best of each line stays near the top. */
const REPTILE_LINES: Record<string, string[]> = {
  Turtle: ["shellwise", "leatherback", "tortoise", "megalith"],
  Amphibian: ["newt", "salamander", "lizard king", "leviathan"],
  Snake: ["viper", "python", "king cobra", "basilisk"],
  Lizard: ["gecko", "iguana", "komodo dragon", "wyvern"],
  Crocodilian: ["crocodile", "alligator", "caiman", "tiamat"],
};

const RARITY_ORDER: Record<string, number> = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };

const reptileLineOf = (info: ShardInfo | undefined): string | null => {
  if (!info?.family?.toLowerCase().includes("reptile")) return null;
  const name = info.name.toLowerCase();
  return Object.keys(REPTILE_LINES).find((line) => REPTILE_LINES[line].some((member) => name.includes(member))) ?? "Other";
};

/**
 * A group's partner list (the old dialog's `dropdownOrder`, best first instead of current first): by cost per shard, except
 * that all but the best partner of each reptile line (on a tie, the lower rarity) go to the bottom.
 */
export const partnerOrder = (options: readonly RecipeOptionCost[], key: string, infoOf: ShardInfoOf): RecipeOptionCost[] => {
  // Ties keep the given order (cheapest first, as the engine grouped them).
  const at = new Map(options.map((option, index) => [option, index]));
  const byCost = (a: RecipeOptionCost, b: RecipeOptionCost) => byCostThenCurrent(a, b) || at.get(a)! - at.get(b)!;
  const lines = new Map<string, RecipeOptionCost[]>();
  const plain: RecipeOptionCost[] = [];
  for (const option of options) {
    if (!option.recipe) continue;
    const line = reptileLineOf(infoOf(partnerOf(option.recipe, key)));
    if (line === null) plain.push(option);
    else lines.set(line, [...(lines.get(line) ?? []), option]);
  }
  const rarity = (option: RecipeOptionCost) => RARITY_ORDER[infoOf(partnerOf(option.recipe!, key))?.rarity ?? ""] ?? 99;
  const kept: RecipeOptionCost[] = [];
  const demoted: RecipeOptionCost[] = [];
  for (const members of lines.values()) {
    members.sort((a, b) => byCostThenCurrent(a, b) || rarity(a) - rarity(b) || at.get(a)! - at.get(b)!);
    kept.push(members[0]);
    demoted.push(...members.slice(1));
  }
  const ordered = [...[...plain, ...kept].sort(byCost), ...demoted.sort(byCost)];
  // The cheapest (the one the engine re-planned) leads, even when a reptile line's tie on rarity would demote it.
  const best = options[0];
  return best && ordered[0] !== best ? [best, ...ordered.filter((option) => option !== best)] : ordered;
};

/** The group's number for sorting: its plan delta, unpriced ones after every priced one (by cost per shard). */
const byNumber = (a: WaysGroup, b: WaysGroup) => {
  if (a.planDelta !== null && b.planDelta !== null) return a.planDelta - b.planDelta || byCostThenCurrent(a.shown, b.shown);
  if (a.planDelta !== null) return -1;
  if (b.planDelta !== null) return 1;
  return byCostThenCurrent(a.shown, b.shown);
};

/** One group's view over some of its recipes (all of them, or a search's matches); null when none can be made. */
const groupView = (key: string, recipes: readonly RecipeOptionCost[], infoOf: ShardInfoOf, ordered: boolean): WaysGroup | null => {
  // The current recipe and its mirror (inputs swapped) are both "current": one stays.
  const made = recipes.filter(finite).sort(byCostThenCurrent);
  const first = made.findIndex((option) => option.isCurrent);
  if (first >= 0) for (let i = made.length - 1; i > first; i--) if (made[i].isCurrent) made.splice(i, 1);
  if (made.length === 0) return null;
  const current = made.find((option) => option.isCurrent) ?? null;
  // Its best way other than the one in use ("In this plan" shows that; the engine re-plans this one): only a group of just
  // the current recipe shows it.
  const shown = made.find((option) => !option.isCurrent) ?? made[0];
  return {
    key,
    options: ordered ? partnerOrder(made, key, infoOf) : made,
    best: made[0],
    current,
    shown,
    planDelta: shown.planDelta ?? null,
  };
};

/** "direct", "farm", "bazaar", "buy" find farming / buying. */
const DIRECT_WORDS = ["direct", "farm", "bazaar", "buy"];

/** Name or family (the old dialog's NAME_AND_FAMILY search). */
const matches = (info: ShardInfo | undefined, q: string) => !!info && (info.name.toLowerCase().includes(q) || !!info.family?.toLowerCase().includes(q));

/**
 * The grouped view of a shard's priced ways (the engine's `recipeOptions` answer). `query` (the "Search by input shard name
 * or family..." field) keeps the recipes either of whose inputs matches, in their groups; farming / buying only for its words.
 */
export const groupWays = (all: readonly RecipeOptionCost[], infoOf: ShardInfoOf, query = ""): WaysGroups => {
  // Grouped over every option, as the engine did: the same groups, so each group's best carries its plan delta.
  const { direct, groups } = groupRecipeOptions(all);
  const q = query.trim().toLowerCase();
  const views: WaysGroup[] = [];
  for (const group of groups) {
    const recipes = q ? group.options.filter((option) => option.recipe!.inputs.some((id) => matches(infoOf(id), q))) : group.options;
    const view = groupView(group.key, recipes, infoOf, !q);
    if (view) views.push(view);
  }
  const farm = direct && finite(direct) && !direct.isCurrent && (!q || DIRECT_WORDS.some((word) => word.includes(q))) ? direct : null;
  return { direct: farm, groups: views.sort(byNumber) };
};

/** The entries the inspector lists in order: farming / buying first, then the groups. */
export type WaysEntry = { kind: "direct"; option: RecipeOptionCost } | { kind: "group"; group: WaysGroup };

export const waysEntries = ({ direct, groups }: WaysGroups): WaysEntry[] => [
  ...(direct ? [{ kind: "direct" as const, option: direct }] : []),
  ...groups.map((group) => ({ kind: "group" as const, group })),
];

/** A group's partner list filtered by the partner's name or family (the picker's own search); the list's order kept. */
export const filterPartners = (group: WaysGroup, query: string, infoOf: ShardInfoOf): RecipeOptionCost[] => {
  const q = query.trim().toLowerCase();
  if (!q) return group.options;
  return group.options.filter((option) => matches(infoOf(partnerOf(option.recipe!, group.key)), q));
};

/**
 * What making `need` shards this way costs (the old dialog's "Total:" per option): whole fusions, so a recipe that makes 2
 * (or a reptile one Crocodile multiplies) rounds up; farming / buying is per shard. null when nothing is to be made.
 */
export const wayTotal = (option: Pick<RecipeOptionCost, "recipe" | "unitCostWithInventory">, need: number, crocodileMultiplier: number): number | null => {
  if (!(need > 0) || !Number.isFinite(option.unitCostWithInventory)) return null;
  if (!option.recipe) return option.unitCostWithInventory * need;
  const output = getEffectiveOutputQuantity(option.recipe, crocodileMultiplier);
  return option.unitCostWithInventory * craftsForQuantity(need, output) * output;
};

/** The other ways the entries list (farming / buying and every recipe but the one in use): the dialog's count. */
export const waysCount = ({ direct, groups }: WaysGroups): number =>
  (direct ? 1 : 0) + groups.reduce((sum, group) => sum + group.options.filter((option) => !option.isCurrent).length, 0);

/** A stable key for an option (React keys, the on-demand plan delta cache). */
export const optionKey = (option: Pick<RecipeOptionCost, "recipe">): string =>
  option.recipe ? `${option.recipe.inputs[0]}+${option.recipe.inputs[1]}x${option.recipe.outputQuantity}` : "direct";
