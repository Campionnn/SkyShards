import { describe, expect, it } from "vitest";
import type { KpiNumbers } from "./derive";
import { ageText, kpiItems, NO_PRICE } from "./kpi";

const ONE: KpiNumbers = { targets: 1, perShard: 49 / 3600, total: 0.33, produced: 24, fusions: 111, craftTime: 1 / 60 };

const view = (items: ReturnType<typeof kpiItems>) => items.map(({ label, value, unit, suffix, tone, hero }) => ({ label, value, unit, suffix, tone, hero }));

describe("KPI strip items", () => {
  it("Ironman, one target: Time per Shard (hero) · Total Time · Shards Produced · Total Fusions + crafting", () => {
    expect(view(kpiItems(ONE, true))).toEqual([
      { label: "Time per Shard", value: "49 sec", unit: undefined, suffix: undefined, tone: "time", hero: true },
      { label: "Total Time", value: "20 min", unit: undefined, suffix: undefined, tone: "time", hero: undefined },
      { label: "Shards Produced", value: "24", unit: undefined, suffix: undefined, tone: undefined, hero: undefined },
      { label: "Total Fusions", value: "111", unit: undefined, suffix: "1 min crafting", tone: undefined, hero: undefined },
    ]);
  });

  it("Normal, one target: every coin amount with its unit; coins saved green above 0, — without a price", () => {
    const kpi: KpiNumbers = { ...ONE, perShard: 1210, total: 29_020, craftTime: 111_000, coinsSaved: 5_000 };
    const items = kpiItems(kpi, false);
    expect(items.map((i) => i.label)).toEqual(["Cost per Shard", "Total Cost", "Total Coins Saved", "Shards Produced", "Total Fusions"]);
    expect(items[0]).toMatchObject({ value: "1,210", unit: "coins", tone: "coin", hero: true });
    expect(items[1]).toMatchObject({ value: "29.02K", unit: "coins", tone: "coin" });
    expect(items[2]).toMatchObject({ value: "5,000", unit: "coins", tone: "gain" });
    expect(items[4]).toMatchObject({ value: "111", suffix: "111K coins crafting" });
    expect(kpiItems({ ...kpi, coinsSaved: -300 }, false)[2]).toEqual({ label: "Total Coins Saved", value: "−300", unit: "coins" });
    expect(kpiItems({ ...kpi, coinsSaved: null }, false)[2]).toMatchObject({ value: NO_PRICE, title: "A target has no Bazaar price" });
  });

  it("2+ targets: the total is the hero, then Targets; no fusions, no crafting suffix", () => {
    const items = kpiItems({ ...ONE, targets: 3, total: 0.4, fusions: 0, craftTime: 0 }, true);
    expect(view(items).map(({ label, value, hero }) => ({ label, value, hero }))).toEqual([
      { label: "Total Time", value: "24 min", hero: true },
      { label: "Targets", value: "3", hero: undefined },
      { label: "Shards Produced", value: "24", hero: undefined },
      { label: "Total Fusions", value: "0", hero: undefined },
    ]);
    expect(items[3].suffix).toBeUndefined();
  });

  it("Bazaar age", () => {
    const now = 1_000_000_000;
    expect(ageText(now - 20_000, now)).toBe("just now");
    expect(ageText(now - 4 * 60_000, now)).toBe("4 min ago");
    expect(ageText(now - 130 * 60_000, now)).toBe("2 hr ago");
    expect(ageText(now + 60_000, now)).toBe("just now");
  });
});
