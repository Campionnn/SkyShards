import { describe, expect, it } from "vitest";
import { DEFAULT_FORM } from "../../../context/initialForm";
import type { CalculationFormData } from "../../../schemas";
import { MAX_HUNTING_FORTUNE, MAX_SAFARI_HUNTING_FORTUNE } from "../../../services/rateModel";
import {
  craftText,
  inventoryMeta,
  levelItems,
  levelsText,
  maxStatsPatch,
  moneySet,
  railSections,
  resetStatsPatch,
  sectionLabel,
  sectionValue,
  settingsSummary,
  showAllTargetsText,
  shownTargetRows,
  suggestionRate,
  targetCostText,
} from "./values";

const form = (patch: Partial<CalculationFormData> = {}): CalculationFormData => ({ ...DEFAULT_FORM, ...patch });

/** The mockup's scenario: HF 153, Safari 24, three lines at 10, Kuudra T5, 2.5m coins / hr. */
const returning = form({
  hunterFortune: 153,
  safariFortune: 24,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 8,
  leviathanLevel: 6,
  pythonLevel: 7,
  kingCobraLevel: 5,
  seaSerpentLevel: 9,
  tiamatLevel: 3,
  crocodileLevel: 10,
  kuudraTier: "t5",
  moneyPerHour: 2_500_000,
});

describe("settings rows", () => {
  it("Ironman shows every row, Normal only Shard Levels and Craft Penalty; custom only when set", () => {
    expect(railSections(true, 0)).toEqual(["fortune", "safari", "levels", "kraken", "craft", "exclude"]);
    expect(railSections(false, 0)).toEqual(["levels", "craft"]);
    expect(railSections(true, 4).at(-1)).toBe("custom");
    expect(railSections(false, 2)).toEqual(["levels", "craft", "custom"]);
  });

  it("keeps today's labels (approved renames only)", () => {
    expect(railSections(true, 1).map((s) => sectionLabel(s, true))).toEqual([
      "Hunting Fortune",
      "Safari Hunting Fortune",
      "Shard Levels",
      "Kraken Shard",
      "Craft Penalty",
      "Exclude",
      "Custom rates",
    ]);
    expect(sectionLabel("custom", false)).toBe("Custom prices");
  });

  it("levels: all nine on Ironman, Crocodile on Normal", () => {
    expect(levelItems(true)).toHaveLength(9);
    expect(levelItems(false).map((l) => l.label)).toEqual(["Crocodile"]);
  });

  it("summarises the levels in one wording", () => {
    expect(levelsText(returning)).toBe("3 of 9 maxed");
    expect(levelsText(form())).toBe("None set");
    expect(levelsText(form(maxStatsPatch()))).toBe("All 9 maxed");
    expect(levelsText(form({ ironManView: false, crocodileLevel: 10 }))).toBe("Crocodile 10");
  });

  it("writes each row's value", () => {
    const v = (section: Parameters<typeof sectionValue>[0], f = returning, custom = 0) => sectionValue(section, f, custom);
    expect(v("fortune")).toBe("153");
    expect(v("safari")).toBe("24");
    expect(v("kraken")).toBe("T5 · 2.5m coins / hr");
    expect(v("kraken", form({ kuudraTier: "t3" }))).toBe("T3");
    expect(v("kraken", form({ moneyPerHour: 2_500_000 }))).toBe("No Kuudra");
    expect(v("craft")).toBe("0.8 s");
    expect(v("craft", form({ ironManView: false, craftPenalty: 1000 }))).toBe("1,000 coins");
    expect(v("exclude")).toBe("None");
    expect(v("exclude", form({ excludeChameleon: true, noWoodenBait: true }))).toBe("Chameleon, Wooden Bait");
    expect(v("custom", returning, 4)).toBe("4");
  });

  it("money per hour: empty (Infinity, null, 0) ignores the key cost", () => {
    expect(moneySet(Infinity)).toBe(false);
    expect(moneySet(null)).toBe(false);
    expect(moneySet(0)).toBe(false);
    expect(moneySet(200_000)).toBe(true);
  });

  it("craft penalty falls back to the profile's default", () => {
    expect(craftText(form({ craftPenalty: undefined as unknown as number }))).toBe("0.8 s");
    expect(craftText(form({ craftPenalty: 1.25 }))).toBe("1.25 s");
  });
});

describe("phone summary", () => {
  it("Ironman: HF, levels, Kuudra tier, craft penalty", () => {
    expect(settingsSummary(returning)).toBe("HF 153 · 3 of 9 maxed · T5 · 0.8 s");
  });
  it("Normal: Crocodile, craft penalty, price source", () => {
    const normal = form({ ironManView: false, crocodileLevel: 10, craftPenalty: 1000 });
    expect(settingsSummary(normal)).toBe("Crocodile 10 · 1,000 coins · Buy Order prices");
    expect(settingsSummary({ ...normal, instantBuyPrices: true })).toBe("Crocodile 10 · 1,000 coins · Instant Buy prices");
  });
});

describe("Max Stats / Reset Stats (F25 / F26)", () => {
  it("Max Stats: fortune sums, every level 10, T5", () => {
    const max = form(maxStatsPatch());
    expect(max.hunterFortune).toBe(MAX_HUNTING_FORTUNE);
    expect(max.safariFortune).toBe(MAX_SAFARI_HUNTING_FORTUNE);
    expect(max.kuudraTier).toBe("t5");
    expect(levelItems(true).every(({ key }) => max[key] === 10)).toBe(true);
  });
  it("Reset Stats keeps the target, the profile and its price source", () => {
    const before = form({ ...returning, ironManView: false, instantBuyPrices: true, shard: "Tiamat", quantity: 24, craftPenalty: 5000, noWoodenBait: true });
    const after = { ...before, ...resetStatsPatch(before.ironManView) };
    expect(after).toMatchObject({ shard: "Tiamat", quantity: 24, ironManView: false, instantBuyPrices: true });
    expect(after).toMatchObject({ hunterFortune: 0, safariFortune: 0, kuudraTier: "none", moneyPerHour: Infinity, craftPenalty: 1000, noWoodenBait: false });
    expect(levelsText(after)).toBe("Crocodile 0");
  });
});

describe("target list (compact from 6 targets)", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ target: { shard: `S${i + 1}`, quantity: 1 } }));
  const ids = (list: readonly { target: { shard: string } }[]) => list.map((row) => row.target.shard);

  it("1–5 targets: every row, no link", () => {
    expect(ids(shownTargetRows(rows(5), false, new Set()))).toEqual(["S1", "S2", "S3", "S4", "S5"]);
    expect(showAllTargetsText(1, 1, false)).toBeNull();
    expect(showAllTargetsText(5, 5, true)).toBeNull();
  });

  it("6+: the first 5 in the player's order, plus the shards just added; Show all shows every row", () => {
    expect(ids(shownTargetRows(rows(44), false, new Set()))).toEqual(["S1", "S2", "S3", "S4", "S5"]);
    expect(ids(shownTargetRows(rows(44), false, new Set(["S44", "S9"])))).toEqual(["S1", "S2", "S3", "S4", "S5", "S9", "S44"]);
    expect(shownTargetRows(rows(44), true, new Set())).toHaveLength(44);
    expect(showAllTargetsText(44, 5, false)).toBe("Show all 44 targets");
    expect(showAllTargetsText(6, 6, true)).toBe("Show fewer");
    // Built by hand past 5 (every row added from "Add a shard"): nothing is hidden, no link.
    expect(showAllTargetsText(6, 6, false)).toBeNull();
  });

  it("each row's own time or cost, nothing without a result", () => {
    expect(targetCostText(21, true)).toBe("21 hr");
    expect(targetCostText(7 + 50 / 60, true)).toBe("7 hr 50 min");
    expect(targetCostText(1_204_000, false)).toBe("1.20M coins");
    expect(targetCostText(undefined, true)).toBeNull();
    expect(targetCostText(Infinity, false)).toBeNull();
  });
});

describe("inventory meta and suggestions", () => {
  it("counts types and attributes", () => {
    expect(inventoryMeta(0, 8)).toBe("No inventory imported");
    expect(inventoryMeta(5, 8)).toBe("5 types · 8 attributes");
    expect(inventoryMeta(1, 1)).toBe("1 type · 1 attribute");
    expect(inventoryMeta(1_234, 0)).toBe("1,234 types");
  });
  it("shows the player's rate or price, nothing without one", () => {
    expect(suggestionRate(3774.4, true)).toBe("3,774/hr");
    expect(suggestionRate(2.5, true)).toBe("2.5/hr");
    expect(suggestionRate(1004, false)).toBe("1,004 coins");
    expect(suggestionRate(29_020, false)).toBe("29.02K coins");
    expect(suggestionRate(undefined, true)).toBeNull();
    expect(suggestionRate(0, false)).toBeNull();
    expect(suggestionRate(Infinity, true)).toBeNull();
  });
});
