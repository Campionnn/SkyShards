import { KUUDRA_TIERS, LEVELED_SHARDS } from "../../../constants";
import { formatNumberText } from "../../../components/ui/numberText";
import type { CalculationFormData } from "../../../schemas";
import { MAX_HUNTING_FORTUNE, MAX_SAFARI_HUNTING_FORTUNE } from "../../../services/rateModel";
import { coinsText, costText, rateText } from "../format";
import type { Target } from "../targets";

// The settings column's words and patches (mockup-spec §2, review/labels.md): which rows each profile shows, their one-line
// values, the phone summary, the inventory meta, Max Stats / Reset Stats, the shard suggestions' rate. Pure, unit-tested
// (values.test.ts). Labels are today's (calculator-audit §5.2) unless labels.md approved a new one.

/** A settings row that expands in place. Normal's "Use Instant Buy Prices" is a direct switch row, not one of these. */
export type RailSection = "fortune" | "safari" | "levels" | "kraken" | "craft" | "exclude" | "custom";

/** Ironman: every row; Normal: Shard Levels (Crocodile) and Craft Penalty; "Custom rates / prices" only when some are set (D15). */
export const railSections = (ironMan: boolean, custom: number): RailSection[] => [
  ...(ironMan ? (["fortune", "safari", "levels", "kraken", "craft", "exclude"] as const) : (["levels", "craft"] as const)),
  ...(custom > 0 ? (["custom"] as const) : []),
];

export const sectionLabel = (section: RailSection, ironMan: boolean): string =>
  ({
    fortune: "Hunting Fortune",
    safari: "Safari Hunting Fortune",
    levels: "Shard Levels",
    kraken: "Kraken Shard",
    craft: "Craft Penalty",
    exclude: "Exclude",
    custom: ironMan ? "Custom rates" : "Custom prices",
  })[section];

/** Ironman craft penalty is seconds per fusion; Normal is coins per fusion (CalculatorForm; the shell swaps them on a profile switch). */
export const defaultCraftPenalty = (ironMan: boolean): number => (ironMan ? 0.8 : 1000);

/** The levels the profile shows: all nine on Ironman, Crocodile only on Normal (as today). */
export const levelItems = (ironMan: boolean) => LEVELED_SHARDS.filter((item) => ironMan || !item.ironmanOnly);

const levelOf = (form: CalculationFormData, key: (typeof LEVELED_SHARDS)[number]["key"]): number => Number(form[key] ?? 0);

/** "3 of 9 maxed" (the row and the phone summary), "All 9 maxed", "None set"; Normal: "Crocodile 10". */
export const levelsText = (form: CalculationFormData): string => {
  if (!form.ironManView) return `Crocodile ${levelOf(form, "crocodileLevel")}`;
  const levels = levelItems(true).map(({ key }) => levelOf(form, key));
  const maxed = levels.filter((level) => level >= 10).length;
  if (maxed === levels.length) return `All ${levels.length} maxed`;
  if (levels.every((level) => level === 0)) return "None set";
  return `${maxed} of ${levels.length} maxed`;
};

export const kuudraTierLabel = (tier: string): string => KUUDRA_TIERS.find((t) => t.value === tier)?.label ?? tier;

/** Money per Hour: empty = ignore key cost (Infinity, or null / 0 in older saves). */
export const moneySet = (money: number | null | undefined): money is number => typeof money === "number" && Number.isFinite(money) && money > 0;

/** The craft penalty in its unit: "0.8 s" (Ironman), "1,000 coins" (Normal). */
export const craftText = (form: CalculationFormData): string => {
  const penalty = form.craftPenalty ?? defaultCraftPenalty(form.ironManView);
  return form.ironManView ? `${Math.round(penalty * 100) / 100} s` : coinsText(penalty);
};

/** A row's value, right-aligned ("153", "3 of 9 maxed", "T5 · 2.5m coins / hr", "0.8 s", "1,000 coins", "None", "4"). */
export const sectionValue = (section: RailSection, form: CalculationFormData, custom: number): string => {
  switch (section) {
    case "fortune":
      return (form.hunterFortune ?? 0).toLocaleString("en-US");
    case "safari":
      return (form.safariFortune ?? 0).toLocaleString("en-US");
    case "levels":
      return levelsText(form);
    case "kraken":
      return form.kuudraTier !== "none" && moneySet(form.moneyPerHour)
        ? `${kuudraTierLabel(form.kuudraTier)} · ${formatNumberText(form.moneyPerHour, "coins")} coins / hr`
        : kuudraTierLabel(form.kuudraTier);
    case "craft":
      return craftText(form);
    case "exclude": {
      const out = [form.excludeChameleon && "Chameleon", form.noWoodenBait && "Wooden Bait"].filter(Boolean);
      return out.length ? out.join(", ") : "None";
    }
    case "custom":
      return custom.toLocaleString("en-US");
  }
};

/** The phone's one summary line: "HF 153 · 3 of 9 maxed · T5 · 0.8 s"; Normal: "Crocodile 10 · 1,000 coins · Buy Order prices". */
export const settingsSummary = (form: CalculationFormData): string =>
  (form.ironManView
    ? [`HF ${(form.hunterFortune ?? 0).toLocaleString("en-US")}`, levelsText(form), kuudraTierLabel(form.kuudraTier), craftText(form)]
    : [levelsText(form), craftText(form), form.instantBuyPrices ? "Instant Buy prices" : "Buy Order prices"]
  ).join(" · ");

const allLevels = (level: number) => Object.fromEntries(LEVELED_SHARDS.map(({ key }) => [key, level])) as Partial<CalculationFormData>;

/** Max Stats (F25, CalculatorForm.handleMaxStats): every universal fortune source, always-on Safari gear, all levels 10, Kuudra T5. */
export const maxStatsPatch = (): Partial<CalculationFormData> => ({
  hunterFortune: MAX_HUNTING_FORTUNE,
  safariFortune: MAX_SAFARI_HUNTING_FORTUNE,
  ...allLevels(10),
  kuudraTier: "t5",
});

/** Reset Stats (F26, CalculatorForm.handleReset): keeps the targets, the profile and its price source. */
export const resetStatsPatch = (ironMan: boolean): Partial<CalculationFormData> => ({
  hunterFortune: 0,
  safariFortune: 0,
  excludeChameleon: false,
  frogBonus: false,
  ...allLevels(0),
  kuudraTier: "none",
  moneyPerHour: Infinity,
  customKuudraTime: false,
  kuudraTimeSeconds: null,
  noWoodenBait: false,
  craftPenalty: defaultCraftPenalty(ironMan),
});

/** The INVENTORY group's meta: "5 types · 8 attributes", "5 types", or "No inventory imported". */
export const inventoryMeta = (types: number, attributes: number): string => {
  if (types === 0) return "No inventory imported";
  const typesText = `${types.toLocaleString("en-US")} ${types === 1 ? "type" : "types"}`;
  return attributes > 0 ? `${typesText} · ${attributes.toLocaleString("en-US")} ${attributes === 1 ? "attribute" : "attributes"}` : typesText;
};

// ─── Target list (S4 follow-up, critique §1a: "compact the target list at 6+ targets") ───

/** From this many targets the list is compact: its first `TARGET_ROWS` rows, then "Show all N targets" (Greenhouse NeedPanel). */
export const COMPACT_TARGETS = 6;
export const TARGET_ROWS = 5;

export const isCompactList = (count: number): boolean => count >= COMPACT_TARGETS;

/**
 * The rows the target list shows, in the player's order: every row below `COMPACT_TARGETS` or with "Show all" on; else the
 * first `TARGET_ROWS` and the ones added from "Add a shard" since (`added`), so a pick never disappears below the cut.
 */
export const shownTargetRows = <T extends { target: Target }>(rows: readonly T[], all: boolean, added: ReadonlySet<string>): readonly T[] =>
  all || !isCompactList(rows.length) ? rows : rows.filter((row, i) => i < TARGET_ROWS || added.has(row.target.shard));

/** The "Show all" link: "Show all 44 targets" while rows are hidden, "Show fewer" once shown; null while the list isn't compact. */
export const showAllTargetsText = (count: number, shown: number, all: boolean): string | null => {
  if (!isCompactList(count)) return null;
  if (all) return "Show fewer";
  return shown < count ? `Show all ${count.toLocaleString("en-US")} targets` : null;
};

/** A compact row's own time or cost, under its name ("21 hr", "1.2M coins"); null without a result for it (yet). */
export const targetCostText = (cost: number | undefined, ironManView: boolean): string | null =>
  cost === undefined || !Number.isFinite(cost) || cost < 0 ? null : costText(cost, ironManView);

/** "Add a shard" and a row's change picker show at most this many suggestions (today's ShardAutocomplete). */
export const SUGGESTION_LIMIT = 10;

/**
 * A suggestion's rate: the player's own rate per hour on Ironman ("126/hr", the number Materials Needed shows) or the price
 * on Normal ("1,004 coins", "29.02K coins"), from the shown result's shard table. Null before the first result or without a rate.
 */
export const suggestionRate = (rate: number | undefined, ironMan: boolean): string | null => {
  if (rate === undefined || !Number.isFinite(rate) || rate <= 0) return null;
  return ironMan ? rateText(rate, true) : coinsText(rate);
};
