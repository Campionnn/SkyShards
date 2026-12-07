import { describe, expect, it } from "vitest";
import type { SheetRateBreakdown, SheetRateRow } from "./model";
import {
  ageText,
  balance,
  customRateNote,
  didYouMean,
  fmtHours,
  fmtPct,
  fmtRate,
  kuudraLabel,
  parseNumber,
  plural,
  rateFormula,
  rateTableRows,
  SECTION_ORDER,
} from "./sheetFormat";

const row = (r: Partial<SheetRateRow> & Pick<SheetRateRow, "id" | "stage" | "value" | "running">): SheetRateRow => ({ label: r.id, ...r });

/** Ghost with Max Stats: 850 × 1.65 × (1 + (181 + 10) × 1.13 ÷ 100). */
const GHOST: SheetRateBreakdown = {
  kind: "rate",
  situation: "hunted",
  rate: 4430,
  hoursPerShard: 1 / 4430,
  base: 850,
  defaultRate: 850,
  method: "black_hole",
  methodWords: "Pocket Black Hole",
  fortune: 215.83,
  rows: [
    row({ id: "baseRate", stage: "base", value: 850, running: 850 }),
    row({ id: "python", stage: "rate", value: 1.65, running: 1402.5, approximate: true }),
    row({ id: "huntingFortune", stage: "fortuneAdd", value: 181, running: 181 }),
    row({ id: "karma", stage: "fortuneAdd", value: 10, running: 191 }),
    row({ id: "kingCobra", stage: "fortuneMult", value: 1.13, running: 215.83 }),
    row({ id: "fortune", stage: "fortune", value: 3.1583, running: 4430 }),
  ],
  custom: null,
  excluded: false,
};

describe("formats", () => {
  it.each([
    [4430.4, "4,430"],
    [72.46, "72.5"],
    [0.291, "0.29"],
    [NaN, "–"],
  ])("rate %s → %s", (n, text) => expect(fmtRate(n)).toBe(text));

  it.each([
    [0.8 / 3600, "0.8 sec"],
    [41 / 3600, "41 sec"],
    [64 / 3600, "1 min 4 sec"],
    [120 / 3600, "2 min"],
    [1.1, "1 hr 6 min"],
    [Infinity, "–"],
  ])("time per shard %s → %s", (h, text) => expect(fmtHours(h)).toBe(text));

  it("plurals and the Kuudra row (verify F2, F7)", () => {
    expect(plural(1, "other")).toBe("1 other");
    expect(plural(112, "other")).toBe("112 others");
    expect(plural(1250, "order")).toBe("1,250 orders");
    expect(kuudraLabel("Kuudra T5")).toBe("Kuudra T5 runs");
    expect(kuudraLabel("Kuudra NONE")).toBe("Kuudra: no tier set");
  });

  it("spread as a percentage, Bazaar age in the site's units", () => {
    expect(fmtPct(0.508)).toBe("50.8 %");
    expect(ageText(null, 0)).toBe("age unknown");
    expect(ageText(0, 44_000)).toBe("44 sec ago");
    expect(ageText(0, 3 * 60_000)).toBe("3 min ago");
    expect(ageText(0, 2 * 3_600_000)).toBe("2 hr ago");
  });

  it.each([
    ["", null],
    ["  ", null],
    ["850", 850],
    ["1,250", 1250],
    ["2.5", 2.5],
    ["10k", 10_000],
    ["2.5M", 2_500_000],
    ["2b", 2e9],
    ["abc", undefined],
    ["-5", undefined],
  ])("parseNumber(%j) → %s", (text, value) => expect(parseNumber(text)).toBe(value));
});

describe("the rate breakdown", () => {
  it("rows: changes, running totals (rate or HF), fortune rows indented, the last one final", () => {
    const rows = rateTableRows(GHOST);
    expect(rows.map((r) => [r.change, r.total, r.indent, r.final])).toEqual([
      ["", "850/hr", false, false],
      ["×1.65", "1,403/hr", false, false],
      ["+181", "181 HF", true, false],
      ["+10", "191 HF", true, false],
      ["×1.13", "215.8 HF", true, false],
      ["×3.16", "4,430/hr", false, true],
    ]);
  });

  it("the formula recomposes the rate", () => {
    expect(rateFormula(GHOST)).toBe("850 × 1.65 × (1 + (181 + 10) × 1.13 ÷ 100) = 4,430/hr");
    expect(rateFormula({ ...GHOST, rows: GHOST.rows.slice(0, 1) })).toBeNull();
    expect(rateFormula({ ...GHOST, rows: [...GHOST.rows, row({ id: "chameleon", stage: "override", value: 0, running: 0 })] })).toBeNull();
  });

  it("says what a custom rate is before (critique-2: Python applies on top too)", () => {
    expect(customRateNote(GHOST)).toBe("before Python and Hunting Fortune");
    expect(customRateNote({ rows: GHOST.rows.filter((r) => r.id !== "python"), situation: "hunted" })).toBe("before Hunting Fortune");
    expect(customRateNote({ rows: [], situation: "safari" })).toBe("before Safari Hunting Fortune");
    expect(customRateNote({ rows: [], situation: "not-hunted" })).toBeNull();
    expect(customRateNote({ rows: [], situation: "kuudra" })).toBeNull();
  });
});

describe("sections", () => {
  it("follow the profile: Yours under Your rate on Ironman, Price and Market first on Normal", () => {
    expect(SECTION_ORDER.ironman).toEqual(["overview", "rate", "yours", "recipes", "line", "market"]);
    expect(SECTION_ORDER.normal).toEqual(["overview", "rate", "market", "recipes", "yours", "line"]);
  });

  it("split into two columns of similar height, reading order kept", () => {
    const heights: Record<string, number> = { a: 6, b: 13, c: 7, d: 15, e: 6, f: 3 };
    expect(balance(["a", "b", "c", "d", "e", "f"], (k) => heights[k])).toEqual([
      ["a", "b", "c"],
      ["d", "e", "f"],
    ]);
    expect(balance(["a"], () => 1)).toEqual([["a"], []]);
    expect(balance([], () => 1)).toEqual([[], []]);
  });
});

describe("did you mean", () => {
  const shards = [{ name: "Ghost" }, { name: "Glacite Walker" }, { name: "Grove" }, { name: "Ghast" }];
  it("finds a typo or a part of the name, closest first", () => {
    expect(didYouMean("Gohst", shards).map((s) => s.name)).toEqual(["Ghost"]);
    expect(didYouMean("glacite", shards).map((s) => s.name)).toEqual(["Glacite Walker"]);
    expect(didYouMean("gh", shards)).toEqual([]);
    expect(didYouMean("zzzzzz", shards)).toEqual([]);
  });
});
