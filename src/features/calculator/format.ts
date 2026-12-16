import { formatLargeNumber, formatTime } from "../../utilities";

// Numbers as the calculator shows them (settings, results, tree, phone bar). Every coin amount carries its unit
// ("1,000 coins each", "29.02K coins"); time amounts read like the rest of the site ("47 sec", "18 min"). A value that isn't
// finite (a shard these settings can't obtain, a target with no way at all) reads "—", never "Infinity" / "NaN".

/** What a time, cost, rate or delta that isn't a finite number reads (the KPI strip's NO_PRICE, formatTime's). */
export const NO_VALUE = "—";

/** Coins with the unit: under 10K a whole number ("1,000 coins"), above in short form ("29.02K coins"); negatives with "−". */
export const coinsText = (value: number): string => {
  if (!Number.isFinite(value)) return NO_VALUE;
  const abs = Math.abs(value);
  const n = abs < 10_000 ? (abs < 10 ? String(Math.round(abs * 100) / 100) : Math.round(abs).toLocaleString("en-US")) : formatLargeNumber(abs);
  return `${value < 0 ? "−" : ""}${n} ${n === "1" ? "coin" : "coins"}`;
};

/** A cost in the profile's unit: hours → "47 sec" (Ironman) or coins → "1,000 coins" (Normal); "—" when not finite. */
export const costText = (value: number, ironManView: boolean): string => (ironManView ? formatTime(value) : coinsText(value));

/** Under this a delta reads as no change (half a second / half a coin). */
export const isNegligible = (value: number, ironManView: boolean): boolean => (ironManView ? Math.abs(value) * 3600 < 0.5 : Math.abs(value) < 0.5);

/** A signed delta: "+7 sec", "−2 min", "+1,200 coins", "±0 sec"; "—" when not finite. */
export const deltaText = (value: number, ironManView: boolean): string => {
  if (!Number.isFinite(value)) return NO_VALUE;
  if (isNegligible(value, ironManView)) return ironManView ? "±0 sec" : "±0 coins";
  return `${value < 0 ? "−" : "+"}${costText(Math.abs(value), ironManView)}`;
};

/**
 * A farmed / bought shard's rate: "3,774/hr" (Ironman) or its price "32,346 coins each" (Normal: whole coins below 100K, as
 * the approved mockup's Materials Needed, short form above); "—" when not finite (Normal: no price).
 */
export const rateText = (rate: number, ironManView: boolean): string => {
  if (!Number.isFinite(rate)) return NO_VALUE;
  if (ironManView) return `${rate >= 10 ? Math.round(rate).toLocaleString("en-US") : String(Math.round(rate * 100) / 100)}/hr`;
  if (rate >= 10 && rate < 100_000) return `${Math.round(rate).toLocaleString("en-US")} coins each`;
  return `${coinsText(rate)} each`;
};

/** "1 fusion", "10 fusions", "1,234 shards". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
