import { baseText } from "./numberRules";
import { OVERRIDE_KINDS, PRICE_SOURCE_LABEL, type Mode, type OverrideKind, type PriceKind } from "./model";

// The Shards index's words (research/shards-revamp/review/labels.md, every rename approved 2026-12-15; everything else keeps
// today's words and case). Pure: text.test.ts.

/** How many overrides each kind has. */
export type OverrideCounts = Readonly<Record<OverrideKind, number>>;

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** Today's subtitle, now the h1 hint's first paragraph (R1: + a final "."). */
export const subtitleText = (mode: Mode, source: PriceKind) =>
  mode === "rates"
    ? "Customize gathering rates/hr used by Ironman Profile calculations."
    : `Override ${source === "instantBuy" ? "instant buy" : "buy order"} Bazaar prices used by Normal Profile calculations.`;

/** The count line's unit (today's words): "Base rates (shards/hour)", "Buy order prices (coins/shard)". */
export const unitLine = (kind: OverrideKind) =>
  kind === "rate" ? "Base rates (shards/hour)" : `${kind === "instantBuy" ? "Instant buy" : "Buy order"} prices (coins/shard)`;

/** The number column's head: "Base rate", "Buy Order price", "Instant Buy price". */
export const numberLabel = (kind: OverrideKind) => (kind === "rate" ? "Base rate" : `${PRICE_SOURCE_LABEL[kind]} price`);

/** The number column's hint (N15 / N16). */
export const numberHelp = (kind: OverrideKind) =>
  kind === "rate"
    ? "Base rates (shards/hour), before your Hunting Fortune. Type your own where it's wrong for you (850, 2.5k): the Calculator and Profits use it. Empty = back to the default. Fuse shards have no base rate (none)."
    : `${PRICE_SOURCE_LABEL[kind]} prices (coins/shard), live from the Bazaar. Type your own to replace one (250000, 1.5m): it won't follow the market. Empty = back to the live price.`;

export const DIRECT_HELP = "Direct: hunted, fished or dropped. Fuse: only from fusion, so it has no base rate.";

/** The field's accessible name: "Base rate of Grove", "Buy Order price of Grove". */
export const fieldLabel = (kind: OverrideKind, name: string) => `${numberLabel(kind)} of ${name}`;

/** The field's unit (also its description): "/h", "coins". */
export const unitOf = (kind: OverrideKind) => (kind === "rate" ? "/h" : "coins");

/** The default / live value in words: "850/h", "25,348" (`withUnit` false) or "25,348 coins". */
export const baseWords = (kind: OverrideKind, base: number, withUnit = false) =>
  kind === "rate" ? `${baseText(base, "rate")}/h` : withUnit ? `${baseText(base, "price")} coins` : baseText(base, "price");

/** Beside an override (B's from → to, judge P1-4): "default 850/h", "live 25,348", "no default", "no live price"; "live …" while loading. */
export const fromWords = (kind: OverrideKind, base: number | null, loading = false) => {
  if (kind !== "rate" && loading) return "live …";
  if (base === null) return kind === "rate" ? "no default" : "no live price";
  return `${kind === "rate" ? "default" : "live"} ${baseWords(kind, base)}`;
};

/** ↺'s name and the opened row's link: "Reset to 850/h", "Reset to none" (no default rate), "Remove your price" (no live price). */
export const resetLabel = (kind: OverrideKind, base: number | null) => {
  if (base === null) return kind === "rate" ? "Reset to none" : "Remove your price";
  return `Reset to ${baseWords(kind, base)}`;
};

/** After a row's reset (N24): "back to 850/h", "back to none", "back to no price", "back to the live price" (loading). */
export const backWords = (kind: OverrideKind, base: number | null, loading = false) => {
  if (kind !== "rate" && loading) return "back to the live price";
  if (base === null) return kind === "rate" ? "back to none" : "back to no price";
  return `back to ${baseWords(kind, base)}`;
};

/** The opened row's fact: "850/h" / "none · only from fusion" (rates), "25,348 coins" / "…" / "–" (prices). */
export const baseFact = (kind: OverrideKind, base: number | null, loading = false) => {
  if (base !== null) return baseWords(kind, base, true);
  if (kind === "rate") return "none · only from fusion";
  return loading ? "…" : "–";
};

/** "2 rates", "1 Buy Order price" (the other modes' changes as links, judge P1-5). */
export const kindCountWords = (kind: OverrideKind, count: number) =>
  kind === "rate" ? `${count} ${plural(count, "rate", "rates")}` : `${count} ${PRICE_SOURCE_LABEL[kind]} ${plural(count, "price", "prices")}`;

/** The kinds other than `kind` that have changes, in the page's order. */
export const otherKinds = (counts: OverrideCounts, kind: OverrideKind): OverrideKind[] => OVERRIDE_KINDS.filter((other) => other !== kind && counts[other] > 0);

/** Inside the Changed chip, the other modes' changes in short words: "+1 price", "+2 rates", "+2 rates, 1 price"; null = none. */
export const elsewhereWords = (counts: OverrideCounts, kind: OverrideKind): string | null => {
  const rates = kind === "rate" ? 0 : counts.rate;
  const prices = OVERRIDE_KINDS.filter((other) => other !== kind && other !== "rate").reduce((sum, other) => sum + counts[other], 0);
  const words = [rates > 0 && `${rates} ${plural(rates, "rate", "rates")}`, prices > 0 && `${prices} ${plural(prices, "price", "prices")}`].filter(Boolean);
  return words.length ? `+${words.join(", ")}` : null;
};

/** The chip's tooltip hint: "Also changed: 1 Buy Order price, 2 rates"; null = nothing elsewhere. */
export const alsoChangedHint = (counts: OverrideCounts, kind: OverrideKind): string | null => {
  const others = otherKinds(counts, kind);
  return others.length ? `Also changed: ${others.map((other) => kindCountWords(other, counts[other])).join(", ")}` : null;
};

/** What Reset all's disabled hint names: "Ironman Rates", "Buy Order", "Instant Buy". */
export const kindPlace = (kind: OverrideKind) => (kind === "rate" ? "Ironman Rates" : PRICE_SOURCE_LABEL[kind]);

/** The Changed view with nothing changed here: "Nothing changed in Ironman Rates." / "… in Instant Buy prices." */
export const nothingChangedText = (kind: OverrideKind) => `Nothing changed in ${kind === "rate" ? "Ironman Rates" : `${PRICE_SOURCE_LABEL[kind]} prices`}.`;

/** Reset all's toast (R9): "Reset 2 custom rates", "Reset 1 custom buy order price", "Reset 3 custom instant buy prices". */
export const resetAllToast = (kind: OverrideKind, count: number) =>
  kind === "rate"
    ? `Reset ${count} ${plural(count, "custom rate", "custom rates")}`
    : `Reset ${count} custom ${PRICE_SOURCE_LABEL[kind].toLowerCase()} ${plural(count, "price", "prices")}`;

/** Today's market notice (price mode with own prices): "1 custom buy order price replaces the live Bazaar price and won't follow the market." */
export const priceNotice = (source: PriceKind, count: number) =>
  `${count} custom ${PRICE_SOURCE_LABEL[source].toLowerCase()} ${plural(count, "price replaces", "prices replace")} the live Bazaar price and won't follow the market.`;

/** The phone sheet's close button: "Show 53 shards" / "Show 1 shard". */
export const showShardsText = (count: number) => `Show ${count} ${plural(count, "shard", "shards")}`;
