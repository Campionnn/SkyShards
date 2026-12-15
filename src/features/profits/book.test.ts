import { describe, expect, it } from "vitest";
import { cumulate, fullPrice, niceTicks, textWidth } from "./book/depth";

describe("order book helpers (book/depth.ts)", () => {
  it("cumulate gives each level its side's running total", () => {
    const levels = [
      { price: 10, amount: 5, orders: 1 },
      { price: 9, amount: 3, orders: 2 },
      { price: 8, amount: 2, orders: 1 },
    ];
    expect(cumulate(levels)).toEqual([
      { price: 10, total: 5 },
      { price: 9, total: 8 },
      { price: 8, total: 10 },
    ]);
    expect(cumulate([])).toEqual([]);
  });

  it("niceTicks picks round steps covering the range", () => {
    // The smallest round step giving at most count + 1 intervals (today's chart's rule).
    expect(niceTicks(0, 100, 4)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(0, 1100, 5)).toEqual([0, 200, 400, 600, 800, 1000]);
    const ticks = niceTicks(23_412.5, 31_877.2, 6);
    expect(ticks[0]).toBeGreaterThanOrEqual(23_412.5);
    expect(ticks.at(-1)).toBeLessThanOrEqual(31_877.2);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    expect(niceTicks(5, 5, 4)).toEqual([5]);
  });

  it("textWidth assumes 11 px tabular digits", () => {
    expect(textWidth("1.25M")).toBeCloseTo(33);
  });

  it("fullPrice keeps a tenth of a coin, which the short form loses (L55)", () => {
    expect(fullPrice(25_306.94)).toBe((25_306.9).toLocaleString(undefined, { maximumFractionDigits: 1 }));
    expect(fullPrice(25_306.94)).not.toBe(fullPrice(25_306.74));
    expect(fullPrice(12)).toBe((12).toLocaleString());
  });
});
