import type { KpiItem } from "../../../components/ui";
import { costText } from "../format";
import { coinParts, producedText, type KpiNumbers } from "./derive";

// The KPI strip's items (mockup-spec §3, approved labels; today's ResultSummaryCards labels): Ironman "Time per Shard"
// (hero) · "Total Time" · "Shards Produced" · "Total Fusions" "111" + "1 min crafting"; Normal "Cost per Shard" (hero) ·
// "Total Cost" · "Total Coins Saved" · the same two. 2+ targets: the total is the hero, then "Targets". Every coin amount
// carries its unit.

/** No price for a target: "Total Coins Saved" can't be known. */
export const NO_PRICE = "—";
/** Its title (the strip's sr-only words say the same): what tells this "—" from a time or cost that isn't finite. */
export const NO_PRICE_TITLE = "A target has no Bazaar price";

/**
 * A cost as the strip shows it: time as one value ("49 sec"), coins as value + unit ("1.21K" + "coins"); "—" when it isn't
 * finite (a target with no way at all).
 */
const costItem = (value: number, ironManView: boolean): Pick<KpiItem, "value" | "unit" | "tone"> =>
  ironManView ? { value: costText(value, true), tone: "time" } : { ...coinParts(value), tone: "coin" };

export const kpiItems = (kpi: KpiNumbers, ironManView: boolean): KpiItem[] => {
  const items: KpiItem[] = [];
  const total = { label: ironManView ? "Total Time" : "Total Cost", ...costItem(kpi.total, ironManView) };
  if (kpi.targets > 1) items.push({ ...total, hero: true }, { label: "Targets", value: kpi.targets.toLocaleString("en-US") });
  else items.push({ label: ironManView ? "Time per Shard" : "Cost per Shard", ...costItem(kpi.perShard, ironManView), hero: true }, total);
  if (!ironManView && kpi.coinsSaved !== undefined)
    items.push(
      kpi.coinsSaved === null
        ? { label: "Total Coins Saved", value: NO_PRICE, title: NO_PRICE_TITLE }
        : { label: "Total Coins Saved", ...coinParts(kpi.coinsSaved), ...(kpi.coinsSaved > 0 ? { tone: "gain" as const } : {}) },
    );
  items.push(
    { label: "Shards Produced", value: producedText(kpi.produced) },
    {
      label: "Total Fusions",
      value: kpi.fusions.toLocaleString("en-US"),
      ...(kpi.fusions > 0 ? { suffix: `${costText(kpi.craftTime, ironManView)} crafting` } : {}),
    },
  );
  return items;
};

/** From this many targets the strip says which of them take most of the total (critique §1c). */
export const MOST_OF_AT = 4;
const MOST_OF_COUNT = 3;

export interface MostOf {
  /** "Most of the time:" (Ironman) / "Most of the cost:" (Normal). */
  label: string;
  /** The biggest targets, biggest first: id + their own time / cost ("21 hr", "1.20M coins"). */
  items: { shard: string; cost: string }[];
}

/**
 * "Most of the time: Sparrow 21 hr · Seagull 21 hr · Bitbug 7 hr 50 min": the 3 targets whose own result takes longest
 * (Normal: costs most), from each target's own result (`ownResults`). Null below `MOST_OF_AT` targets or without numbers.
 */
export const mostOf = (own: ReadonlyMap<string, { totalTime: number }>, targets: number, ironManView: boolean): MostOf | null => {
  if (targets < MOST_OF_AT) return null;
  const items = [...own]
    .filter(([, result]) => Number.isFinite(result.totalTime) && result.totalTime > 0)
    .sort(([, a], [, b]) => b.totalTime - a.totalTime)
    .slice(0, MOST_OF_COUNT)
    .map(([shard, result]) => ({ shard, cost: costText(result.totalTime, ironManView) }));
  return items.length > 0 ? { label: ironManView ? "Most of the time:" : "Most of the cost:", items } : null;
};

/** The Bazaar snapshot's age: "just now", "4 min ago", "2 hr ago". */
export const ageText = (at: number, now: number): string => {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} hr ago`;
};
