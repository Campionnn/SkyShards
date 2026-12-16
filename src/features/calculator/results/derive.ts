import type { AcquisitionMethod } from "../../../data/shardSourceTypes";
import type { CalculationOutcome } from "../../../pages/calculator/calculations";
import { huntingFortune, shardSource } from "../../../services/rateModel";
import type { CalculationParams, Data, InventoryRecipeTree } from "../../../types/types";
import type { MaterialsSort } from "../../../utilities";
import { METHOD_WORDS } from "../../shard/methodWords";
import type { CalculatorStatus } from "../context";
import { coinsText, costText, isNegligible } from "../format";
import { ownResults } from "../outcome";
import type { Target } from "../targets";

// The results column's numbers, read off the shown outcome (pure; the blocks in results/*.tsx render them). Every number is
// the one today's components printed — ResultSummaryCards, MaterialsNeeded, ShardsUsed, CalculationResults' multi-shard
// coins saved (pinned by services/characterization.test.ts) — only the wording is new (approved labels,
// research/calculator-revamp/review/labels.md).

// ─── KPI strip ───────────────────────────────────────────────────────────────────────────────────────────────

export interface KpiNumbers {
  /** How many targets the outcome was for (2+: totals only, the hero is the total). */
  targets: number;
  /** Time (hours) or cost (coins) per shard: the result's own `timePerShard`. */
  perShard: number;
  total: number;
  produced: number;
  fusions: number;
  /** The craft penalty's share of the total (hours or coins). */
  craftTime: number;
  /** Normal only: every target's produced shards at its own Bazaar price − the total cost; null when a target has no price. */
  coinsSaved?: number | null;
}

/** A target's Bazaar price (the coin-mode table's rate), or null when the Bazaar doesn't price it. */
const priceOf = (data: Data, shard: string): number | null => {
  const price = data.shards[shard]?.rate;
  return price !== undefined && Number.isFinite(price) && price > 0 ? price : null;
};

/**
 * "Total Coins Saved" as today: Σ per target (its produced × its own price) − the total cost (one target: the result's
 * produced × the target's price − its cost). Today printed a meaningless number (±Infinity, or the price taken as 0) when a
 * target has no Bazaar price; that is null now ("—").
 */
export const coinsSavedOf = (outcome: CalculationOutcome, targets: readonly Target[]): number | null => {
  const own = ownResults(outcome, targets);
  if (own.size === 0) return null;
  let value = 0;
  for (const [shard, result] of own) {
    const price = priceOf(outcome.data, shard);
    if (price === null) return null;
    value += result.totalShardsProduced * price;
  }
  return value - outcome.result.totalTime;
};

export const kpiOf = (outcome: CalculationOutcome | null, targets: readonly Target[], ironManView: boolean): KpiNumbers | null => {
  if (!outcome) return null;
  const { result } = outcome;
  const kpi: KpiNumbers = {
    targets: Math.max(1, targets.length),
    perShard: result.timePerShard,
    total: result.totalTime,
    produced: result.totalShardsProduced,
    fusions: result.craftsNeeded,
    craftTime: result.craftTime,
  };
  return ironManView ? kpi : { ...kpi, coinsSaved: coinsSavedOf(outcome, targets) };
};

/**
 * The headline in words: "49 sec per shard" (one target), "24 min total" (2+); the screen-reader status after a run. Null
 * when it isn't a finite number (a target with no way at all).
 */
export const heroText = (kpi: KpiNumbers, ironManView: boolean): string | null => {
  const value = kpi.targets > 1 ? kpi.total : kpi.perShard;
  if (!Number.isFinite(value)) return null;
  return kpi.targets > 1 ? `${costText(value, ironManView)} total` : `${costText(value, ironManView)} per shard`;
};

/**
 * The results' polite status line: "Updated · 49 sec per shard" when a result is up ("Updated" alone when the headline isn't
 * a number), "Recalculating…" / "Calculating…" only once a run is visibly slow (a fast run would just flicker it), nothing
 * otherwise (the error state is an alert itself).
 */
export const statusText = (status: CalculatorStatus, slow: boolean, kpi: KpiNumbers | null, ironManView: boolean): string => {
  if (status === "result" && kpi) {
    const hero = heroText(kpi, ironManView);
    return hero === null ? "Updated" : `Updated · ${hero}`;
  }
  if (status === "recalc" && slow) return "Recalculating…";
  if (status === "loading" && slow) return "Calculating…";
  return "";
};

/** Shards Produced: reptile recipes over-produce by fractions (7.2 is right), so up to two decimals, grouped. */
export const producedText = (produced: number): string => produced.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** A coin amount split for the KPI strip's value + unit: "29.02K" + "coins"; "—" alone when it isn't finite. */
export const coinParts = (value: number): { value: string; unit?: string } => {
  const text = coinsText(value);
  const at = text.lastIndexOf(" ");
  return at < 0 ? { value: text } : { value: text.slice(0, at), unit: text.slice(at + 1) };
};

// ─── Materials Needed ────────────────────────────────────────────────────────────────────────────────────────

export interface MaterialRow {
  shard: string;
  /** To farm (Ironman) or buy (Normal): what is left once the inventory is used. */
  quantity: number;
  /** Ironman: shards per hour; Normal: coins per shard. */
  rate: number;
  /** Ironman: hours to farm `quantity`; Normal: coins to buy it. */
  cost: number;
  /** Use Inventory: how many the plan also takes from the inventory, on top of `quantity` (0 = none; corrections #12). */
  fromInventory: number;
  /** 2+ targets: each target's share of `quantity`, in target order, only the targets that need it. */
  byTarget: Target[];
  /** How the shard is obtained (`SHARD_SOURCES` rateMethod); null when it has no source entry ("Other"). */
  method: AcquisitionMethod | null;
}

/**
 * Materials Needed: what is farmed / bought (the result's `totalQuantities`), most first (ties in the engine's order, as
 * today), with what the inventory covers of each (`used`, from the trees) and, with 2+ targets, the per-target split
 * (`materialBreakdown`, which today's Material Usage Breakdown dialog showed). [] = nothing left to farm (the card hides, F65).
 */
export const materialsOf = (
  outcome: CalculationOutcome | null,
  targets: readonly Target[],
  ironManView: boolean,
  used: ReadonlyMap<string, number> = new Map(),
): MaterialRow[] => {
  if (!outcome) return [];
  const { result, data } = outcome;
  const breakdown = targets.length > 1 && "materialBreakdown" in result ? result.materialBreakdown : undefined;
  return [...result.totalQuantities]
    .filter(([shard, quantity]) => data.shards[shard] && quantity > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([shard, quantity]) => {
      const { rate } = data.shards[shard];
      const split = breakdown?.get(shard);
      return {
        shard,
        quantity,
        rate,
        cost: ironManView ? quantity / rate : quantity * rate,
        fromInventory: used.get(shard) ?? 0,
        byTarget: split ? targets.flatMap((t) => ((split.get(t.shard) ?? 0) > 0 ? [{ shard: t.shard, quantity: split.get(t.shard)! }] : [])) : [],
        method: shardSource(data.shards[shard].internal_id)?.rateMethod ?? null,
      };
    });
};

/** Everything the listed materials take: hours to farm them (Ironman) or coins to buy them (Normal). */
export const materialsTotal = (rows: readonly MaterialRow[]): number => rows.reduce((sum, row) => sum + row.cost, 0);

/** "Pocket Black Hole", "Fishing with Wooden Bait"…; "Other" for a shard without a source. */
export const methodText = (method: AcquisitionMethod | null): string => (method ? METHOD_WORDS[method] : "Other");

/** Biggest time / cost first (ties keep the amount order): "Time" (Normal "Cost") and inside a method's section. */
const byCost = (rows: readonly MaterialRow[]): MaterialRow[] => [...rows].sort((a, b) => b.cost - a.cost);

/** The rows in the card's order: "time" = biggest time / cost first, "amount" = most first (today's order, `materialsOf`). */
export const sortMaterials = (rows: readonly MaterialRow[], sort: MaterialsSort): MaterialRow[] => (sort === "amount" ? [...rows] : byCost(rows));

export interface MaterialGroup {
  method: AcquisitionMethod | null;
  /** The section's name ("Pocket Black Hole", "Other"). */
  label: string;
  /** Biggest time / cost first (cut by `cutGroups` for a long list). */
  rows: MaterialRow[];
  /** All its rows, and their sum (kept when the rows are cut: the header says the whole section). */
  count: number;
  cost: number;
}

/** "Method": sections by how the shards are obtained, the biggest section first, "Other" (no source) last. */
export const materialGroups = (rows: readonly MaterialRow[]): MaterialGroup[] => {
  const groups = new Map<AcquisitionMethod | null, MaterialRow[]>();
  for (const row of rows) groups.set(row.method, [...(groups.get(row.method) ?? []), row]);
  return [...groups]
    .map(([method, list]) => ({ method, label: methodText(method), rows: byCost(list), count: list.length, cost: materialsTotal(list) }))
    .sort((a, b) => Number(a.method === null) - Number(b.method === null) || b.cost - a.cost);
};

/** Long lists show their first `MATERIAL_ROWS` from `MATERIAL_LIST_AT` rows on, then "Show all 38 shards" (Greenhouse NeedPanel). */
export const MATERIAL_LIST_AT = 13;
export const MATERIAL_ROWS = 10;

/** How many rows a list of `count` shows (all of them below `MATERIAL_LIST_AT` or with Show all on). */
export const shownRowCount = (count: number, all: boolean): number => (all || count < MATERIAL_LIST_AT ? count : MATERIAL_ROWS);

/** The first `budget` rows across the sections, in order; a section with none left is dropped (its header keeps its full totals). */
export const cutGroups = <G extends { rows: readonly unknown[] }>(groups: readonly G[], budget: number): G[] => {
  const out: G[] = [];
  let left = budget;
  for (const group of groups) {
    if (left <= 0) break;
    out.push(left >= group.rows.length ? group : { ...group, rows: group.rows.slice(0, left) });
    left -= group.rows.length;
  }
  return out;
};

/** "Show all 38 shards" / "Show fewer" (null: a short list), for any list of `noun`s. */
export const showAllText = (count: number, all: boolean, noun: string): string | null =>
  count < MATERIAL_LIST_AT ? null : all ? "Show fewer" : `Show all ${count.toLocaleString("en-US")} ${noun}s`;

/** A material row shows this many target icons; past one more, the first ones and "+N" (2026-12-14, owner: icons, not names). */
export const TARGET_ICONS = 5;

/**
 * 2+ targets: the targets that need a material, as icons ("for [Tiamat] [Lizard King]"; the row's per-target split says it
 * in words): the biggest share first, up to `TARGET_ICONS` (all of them when only one more would be left), the rest counted
 * as "+N". Null when no target needs it but the material itself (a target that is farmed directly).
 */
export const materialTargets = (row: MaterialRow, max = TARGET_ICONS): { shown: Target[]; more: Target[] } | null => {
  if (row.byTarget.length === 0 || (row.byTarget.length === 1 && row.byTarget[0].shard === row.shard)) return null;
  const ranked = [...row.byTarget].sort((a, b) => b.quantity - a.quantity);
  return ranked.length <= max + 1 ? { shown: ranked, more: [] } : { shown: ranked.slice(0, max), more: ranked.slice(max) };
};

/**
 * A material row's meta, in phrases: how it is obtained (unless the sections already say it) and what the inventory does —
 * "170 needed · 100 from inventory" when the plan takes some (corrections #12), "you own 404" when the plan didn't use the
 * inventory and the player owns some. (Which targets need it: `materialTargets`, as icons.)
 */
export const materialPhrases = (row: MaterialRow, { method, owned }: { method: boolean; owned: number }): string[] => {
  const phrases: string[] = [];
  if (method && row.method) phrases.push(methodText(row.method));
  if (row.fromInventory > 0)
    phrases.push(`${(row.quantity + row.fromInventory).toLocaleString("en-US")} needed`, `${row.fromInventory.toLocaleString("en-US")} from inventory`);
  else if (owned > 0) phrases.push(`you own ${owned.toLocaleString("en-US")}`);
  return phrases;
};

/**
 * The card's last line, which reconciles its total with the KPI strip: the crafting share and the KPI's total, from the
 * KPI's own numbers ("+ 28 min crafting = 3 d 7 hr 11 min"; Normal "+ 63K coins crafting = 2.04M coins"). Null without crafting.
 */
export const craftingParts = (kpi: KpiNumbers | null, ironManView: boolean): { craft: string; total: string } | null =>
  kpi && kpi.craftTime > 0 && !isNegligible(kpi.craftTime, ironManView)
    ? { craft: costText(kpi.craftTime, ironManView), total: costText(kpi.total, ironManView) }
    : null;

/**
 * Rough Forest Essence for the Wooden Bait the fished materials need (today's MaterialsNeeded estimate, F46): bait per
 * shard over the Hunting Fortune that applies to it. null when nothing is fished, or with Exclude Wooden Bait on.
 */
export const forestEssenceOf = (totalQuantities: ReadonlyMap<string, number>, data: Data, params: CalculationParams): number | null => {
  if (params.noWoodenBait) return null;
  let total = 0;
  let fished = false;
  for (const [shardId, quantity] of totalQuantities) {
    const shard = data.shards[shardId];
    const essence = shard ? shardSource(shard.internal_id)?.bait?.forestEssence : undefined;
    if (!essence) continue;
    fished = true;
    total += (quantity * essence) / (1 + huntingFortune(shard, params) / 100);
  }
  return fished ? total : null;
};

// ─── Inventory Shards Used ───────────────────────────────────────────────────────────────────────────────────

export interface UsedRow {
  shard: string;
  /** Taken from the inventory by the shown plan (0 when `off`). */
  used: number;
  /** Owned when the plan was made (an optimizer step's own inventory, B16). */
  owned: number;
  /** Not used ("Don't use <Shard>" from this card): listed, dimmed, its eye turns it back on (F66, B14). */
  off: boolean;
}

/**
 * Inventory Shards Used: every owned, usable shard the plan takes, most first (ties in inventory order, as today), then
 * the shards turned off from this card (`offHere`, in the order they were turned off) while they are still off and owned.
 */
export const inventoryUsedRows = (
  owned: ReadonlyMap<string, number>,
  used: ReadonlyMap<string, number>,
  disabled: ReadonlySet<string>,
  offHere: readonly string[],
): UsedRow[] => {
  const rows: UsedRow[] = [];
  for (const [shard, count] of owned) {
    const n = used.get(shard) ?? 0;
    if (!disabled.has(shard) && n > 0) rows.push({ shard, used: n, owned: count, off: false });
  }
  rows.sort((a, b) => b.used - a.used);
  const seen = new Set<string>();
  for (const shard of offHere) {
    const count = owned.get(shard) ?? 0;
    if (disabled.has(shard) && count > 0 && !seen.has(shard)) rows.push({ shard, used: 0, owned: count, off: true });
    seen.add(shard);
  }
  return rows;
};

export type UsedKind = "used-up" | "some-left" | "not-used";

export interface UsedGroup {
  kind: UsedKind;
  /** "Used up (22)", "Some left (5)", "Not used (1)": the whole section's count, also when its rows are cut. */
  label: string;
  rows: UsedRow[];
}

/** From this many rows the card is split into sections; below, one list as before (S4 follow-up, critique §4). */
export const USED_GROUPS_AT = 6;

const USED_WORDS: Readonly<Record<UsedKind, string>> = { "used-up": "Used up", "some-left": "Some left", "not-used": "Not used" };

const usedKind = (row: UsedRow): UsedKind => (row.off ? "not-used" : row.used >= row.owned ? "used-up" : "some-left");

/** The sections, in this order, empty ones left out; rows keep `inventoryUsedRows`' order (most used first). */
export const usedGroups = (rows: readonly UsedRow[]): UsedGroup[] =>
  (["used-up", "some-left", "not-used"] as const).flatMap((kind) => {
    const list = rows.filter((row) => usedKind(row) === kind);
    return list.length > 0 ? [{ kind, label: `${USED_WORDS[kind]} (${list.length.toLocaleString("en-US")})`, rows: list }] : [];
  });

/**
 * What the card shows of its sections: 13+ used rows → the first 10 across "Used up" / "Some left" (Show all for the rest);
 * the shards turned off here always stay shown, so their eye can turn them back on (B14).
 */
export const shownUsedGroups = (groups: readonly UsedGroup[], all: boolean): UsedGroup[] => {
  const used = groups.filter((group) => group.kind !== "not-used");
  const count = used.reduce((sum, group) => sum + group.rows.length, 0);
  return [...cutGroups(used, shownRowCount(count, all)), ...groups.filter((group) => group.kind === "not-used")];
};

/** The card's meta: shards taken and from how many types ("198 shards from 5 types"). */
export const usedSummary = (rows: readonly UsedRow[]): { shards: number; types: number } => {
  const on = rows.filter((row) => !row.off);
  return { shards: on.reduce((sum, row) => sum + row.used, 0), types: on.length };
};

// ─── Suggestions ─────────────────────────────────────────────────────────────────────────────────────────────

/** Every shard a tree makes, farms or takes (fusion inputs, cycle steps, inventory leaves). */
const shardsIn = (tree: InventoryRecipeTree, into: Set<string>): Set<string> => {
  if (Array.isArray(tree)) {
    tree.forEach((part) => shardsIn(part, into));
    return into;
  }
  into.add(tree.shard);
  if (tree.method === "recipe") tree.inputs.forEach((input) => shardsIn(input, into));
  else if (tree.method === "cycle") {
    tree.steps.forEach((step) => into.add(step.outputShard));
    [tree.inputRecipe, ...tree.cycleInputs].forEach((input) => shardsIn(input, into));
  }
  return into;
};

/** Every shard the shown result needs: each target's tree and the materials. */
export const neededShards = (outcome: CalculationOutcome | null, targets: readonly Target[]): Set<string> => {
  const needed = new Set<string>();
  if (!outcome) return needed;
  ownResults(outcome, targets).forEach((result) => result.tree && shardsIn(result.tree, needed));
  outcome.result.totalQuantities.forEach((_, shard) => needed.add(shard));
  return needed;
};

export type Suggestion =
  /** Use Inventory is off and the player owns some of what this needs: "You own N of the shards this needs" [Use Inventory]. */
  | { kind: "use-inventory"; owned: number }
  /** Use Inventory is on, shards are left over and attributes aren't maxed: [Optimize Inventory]. */
  | { kind: "optimize" };

export interface SuggestionInputs {
  outcome: CalculationOutcome | null;
  targets: readonly Target[];
  useInventory: boolean;
  /** The shown outcome was planned with the inventory. */
  usedInventory: boolean;
  owned: ReadonlyMap<string, number>;
  disabled: ReadonlySet<string>;
  /** What the shown plan takes from the inventory. */
  used: ReadonlyMap<string, number>;
  canOptimize: boolean;
  /** Owned attributes not maxed yet. */
  unfinished: number;
}

/** The one suggestion to show (or none). While a mode switch is on its way (the other mode's result still shown), none. */
export const suggestionOf = ({
  outcome,
  targets,
  useInventory,
  usedInventory,
  owned,
  disabled,
  used,
  canOptimize,
  unfinished,
}: SuggestionInputs): Suggestion | null => {
  if (!outcome || owned.size === 0 || useInventory !== usedInventory) return null;
  const usable = (shard: string) => (owned.get(shard) ?? 0) > 0 && !disabled.has(shard);
  if (!useInventory) {
    const count = [...neededShards(outcome, targets)].filter(usable).length;
    return count > 0 ? { kind: "use-inventory", owned: count } : null;
  }
  const spare = [...owned].some(([shard, count]) => usable(shard) && count - (used.get(shard) ?? 0) > 0);
  return spare && canOptimize && unfinished > 0 ? { kind: "optimize" } : null;
};
