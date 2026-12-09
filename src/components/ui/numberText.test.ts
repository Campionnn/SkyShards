import { describe, expect, it } from "vitest";
import { clampNumber, formatNumberText, parseNumberText, readNumberText } from "./numberText";

describe("parseNumberText", () => {
  it("reads plain numbers, with thousands separators", () => {
    expect(parseNumberText("153")).toBe(153);
    expect(parseNumberText(" 0.8 ")).toBe(0.8);
    expect(parseNumberText(".5")).toBe(0.5);
    expect(parseNumberText("1,000")).toBe(1000);
    expect(parseNumberText("-3")).toBe(-3);
  });

  it("rejects what isn't a number", () => {
    expect(parseNumberText("")).toBeNull();
    expect(parseNumberText("  ")).toBeNull();
    expect(parseNumberText("abc")).toBeNull();
    expect(parseNumberText("1.2.3")).toBeNull();
    expect(parseNumberText("12abc")).toBeNull();
    expect(parseNumberText("2.5m")).toBeNull(); // shorthand is coins only
    expect(parseNumberText("Infinity")).toBeNull();
  });

  it("reads coin shorthand (today's 10k / 2.5m / 2b)", () => {
    expect(parseNumberText("200k", "coins")).toBe(200_000);
    expect(parseNumberText("2.5m", "coins")).toBe(2_500_000);
    expect(parseNumberText("2B", "coins")).toBe(2_000_000_000);
    expect(parseNumberText("2.5 m", "coins")).toBe(2_500_000);
    expect(parseNumberText("1,500,000", "coins")).toBe(1_500_000);
    expect(parseNumberText("1000", "coins")).toBe(1000);
    expect(parseNumberText("1.2345k", "coins")).toBe(1235);
    expect(parseNumberText("2.5x", "coins")).toBeNull();
    expect(parseNumberText("m", "coins")).toBeNull();
  });
});

describe("formatNumberText", () => {
  it("shows the saved value, never a placeholder for a real one", () => {
    expect(formatNumberText(null)).toBe("");
    expect(formatNumberText(0)).toBe("0");
    expect(formatNumberText(0.8)).toBe("0.8");
    expect(formatNumberText(153)).toBe("153");
    expect(formatNumberText(0.1 + 0.2)).toBe("0.3");
    expect(formatNumberText(Infinity)).toBe("");
  });

  it("writes exact coin amounts in shorthand, like today", () => {
    expect(formatNumberText(10_000_000, "coins")).toBe("10m");
    expect(formatNumberText(2_500_000, "coins")).toBe("2.5m");
    expect(formatNumberText(200_000, "coins")).toBe("200k");
    expect(formatNumberText(2_000_000_000, "coins")).toBe("2b");
    expect(formatNumberText(1_234_567, "coins")).toBe("1234567");
    expect(formatNumberText(999, "coins")).toBe("999");
    expect(formatNumberText(1000, "plain")).toBe("1000");
  });

  it("round-trips coins", () => {
    for (const n of [1000, 1500, 25_000, 2_500_000, 1_234_567, 7_000_000_000]) expect(parseNumberText(formatNumberText(n, "coins"), "coins")).toBe(n);
  });
});

describe("clampNumber / readNumberText", () => {
  it("clamps and rounds", () => {
    expect(clampNumber(150, { min: 0, max: 100 })).toBe(100);
    expect(clampNumber(-1, { min: 0 })).toBe(0);
    expect(clampNumber(2.6, { integer: true })).toBe(3);
    expect(clampNumber(0.4, { integer: true, min: 1 })).toBe(1);
  });

  it("tells empty, invalid and out-of-range text apart", () => {
    expect(readNumberText("")).toEqual({ kind: "empty" });
    expect(readNumberText("abc")).toEqual({ kind: "invalid" });
    expect(readNumberText("25", { min: 0, max: 100 })).toEqual({ kind: "value", value: 25, inRange: true });
    expect(readNumberText("150", { min: 0, max: 100 })).toEqual({ kind: "value", value: 100, inRange: false });
    expect(readNumberText("2.4", { integer: true })).toEqual({ kind: "value", value: 2, inRange: true });
    expect(readNumberText("2.5m", { format: "coins", min: 0 })).toEqual({ kind: "value", value: 2_500_000, inRange: true });
  });
});
