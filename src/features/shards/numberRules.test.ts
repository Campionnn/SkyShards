import { describe, expect, it } from "vitest";
import { baseText, isBaseValue, junkProblem, ownText, roundPrice, roundRate, storedValue, valueProblem } from "./numberRules";

describe("rounding", () => {
  it("rates: whole from 100, one decimal from 10, two below", () => {
    expect(roundRate(216.4)).toBe(216);
    expect(roundRate(9.456)).toBe(9.46);
    expect(roundRate(12.34)).toBe(12.3);
    expect(roundRate(0.41666666667)).toBe(0.42);
  });
  it("prices: whole coins from 100, tenths below", () => {
    expect(roundPrice(8857.3)).toBe(8857);
    expect(roundPrice(8857.6)).toBe(8858);
    expect(roundPrice(12.34)).toBe(12.3);
    expect(roundPrice(99.96)).toBe(100);
  });
});

describe("texts", () => {
  it("baseText: rates rounded, prices grouped in whole coins", () => {
    expect(baseText(850, "rate")).toBe("850");
    expect(baseText(1050.2, "rate")).toBe("1,050");
    expect(baseText(9.456, "rate")).toBe("9.46");
    expect(baseText(9477214.4, "price")).toBe("9,477,214");
    expect(baseText(12.34, "price")).toBe("12.3");
  });
  it("ownText: a rate as typed, a price in whole coins", () => {
    expect(ownText(12.25, "rate")).toBe("12.25");
    expect(ownText(2000, "rate")).toBe("2,000");
    expect(ownText(1234567, "price")).toBe("1,234,567");
    expect(ownText(1500000.4, "price")).toBe("1,500,000");
  });
});

describe("what a typed number means", () => {
  it("prices are stored in whole coins from 100, rates as typed", () => {
    expect(storedValue(1234.56, "price")).toBe(1235);
    expect(storedValue(12.34, "price")).toBe(12.3);
    expect(storedValue(12.34, "rate")).toBe(12.34);
  });
  it("typing the default (exact or as shown) is no override", () => {
    expect(isBaseValue(216.4, 216.4, "rate")).toBe(true);
    expect(isBaseValue(216, 216.4, "rate")).toBe(true);
    expect(isBaseValue(217, 216.4, "rate")).toBe(false);
    expect(isBaseValue(8857, 8857.3, "price")).toBe(true);
    expect(isBaseValue(5, null, "rate")).toBe(false);
  });
  it("0 and negatives are refused; prices that round to 0 too", () => {
    expect(valueProblem(0, "rate")).toBe("must be above 0");
    expect(valueProblem(-5, "price")).toBe("must be above 0");
    expect(valueProblem(0.04, "price")).toBe("must be above 0");
    expect(valueProblem(0.04, "rate")).toBeNull();
    expect(valueProblem(2000, "rate")).toBeNull();
  });
  it("junk: an example of what works", () => {
    expect(junkProblem("rate")).toBe("not a number (try 2k)");
    expect(junkProblem("price")).toBe("not a number (try 1.5m)");
  });
});
