import { describe, expect, it } from "vitest";
import { clampNumber, finishNumberEdit, formatNumberText, parseNumberText, readNumberEdit, readNumberText, refusalText, valueText } from "./numberText";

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

describe("shorthand (plain numbers with k / m / b)", () => {
  it.each([
    ["2k", 2000],
    ["2K", 2000],
    ["1.5m", 1_500_000],
    ["2 b", 2_000_000_000],
    [".5k", 500],
    ["1.15k", 1150],
    ["1.2345k", 1234.5],
    ["+850", 850],
    ["+2k", 2000],
    ["1,050", 1050],
    ["1 050", 1050],
    ["12.25", 12.25],
    ["-5", -5],
    ["−5", -5],
    ["–2k", -2000],
  ])("reads %s as %s", (text, value) => {
    expect(parseNumberText(text, "plain", true)).toBe(value);
  });

  it.each(["1e5", "2e3k", "12x", "k", "2kk", "2.5.1", "5 /h", "++5", "Infinity", "0x10", ""])("refuses %s", (text) => {
    expect(parseNumberText(text, "plain", true)).toBeNull();
  });

  it("is off by default: plain numbers keep today's rules", () => {
    expect(parseNumberText("2k")).toBeNull();
    expect(parseNumberText("+5")).toBeNull();
    expect(parseNumberText("−5")).toBeNull();
  });

  it("coins with shorthand still round to whole coins and take a leading +", () => {
    expect(parseNumberText("+1.2345k", "coins", true)).toBe(1235);
    expect(parseNumberText("+5", "coins")).toBeNull();
  });
});

describe("readNumberEdit / finishNumberEdit (the edit rules)", () => {
  const above0 = (v: number) => (v <= 0 ? "must be above 0" : null);
  const rate = { shorthand: true, validate: above0, junkReason: () => "not a number (try 2k)" };

  it("empty = emptyValue (default null)", () => {
    expect(readNumberEdit("")).toEqual({ kind: "empty", value: null });
    expect(readNumberEdit("   ", { emptyValue: 0 })).toEqual({ kind: "empty", value: 0 });
  });

  it("refuses junk with the typed text and the reason", () => {
    expect(readNumberEdit("12x")).toEqual({ kind: "refused", reason: "“12x”: not a number" });
    expect(readNumberEdit("12x", rate)).toEqual({ kind: "refused", reason: "“12x”: not a number (try 2k)" });
    expect(readNumberEdit("1e5", rate)).toEqual({ kind: "refused", reason: "“1e5”: not a number (try 2k)" });
  });

  it("refuses numbers validate turns down, before any clamp", () => {
    expect(readNumberEdit("-5", rate)).toEqual({ kind: "refused", reason: "“-5”: must be above 0" });
    expect(readNumberEdit("0", rate)).toEqual({ kind: "refused", reason: "“0”: must be above 0" });
    expect(readNumberEdit("-5", { ...rate, min: 0 })).toEqual({ kind: "refused", reason: "“-5”: must be above 0" });
    expect(readNumberEdit("2k", rate)).toEqual({ kind: "value", value: 2000 });
  });

  it("without validate, min / max still clamp (today's fields)", () => {
    expect(readNumberEdit("-5", { min: 0 })).toEqual({ kind: "value", value: 0 });
    expect(readNumberEdit("2.6", { integer: true, max: 2 })).toEqual({ kind: "value", value: 2 });
  });

  it("validate sees the rounded number with integer", () => {
    expect(readNumberEdit("0.4", { integer: true, validate: above0 })).toEqual({ kind: "refused", reason: "“0.4”: must be above 0" });
  });

  it("cuts long refused text to 8 characters", () => {
    expect(refusalText("  abcdefghijk ", "not a number")).toBe("“abcdefgh…”: not a number");
    expect(refusalText("abcdefgh", "not a number")).toBe("“abcdefgh”: not a number");
  });

  it("an unchanged text commits nothing (a rounded default left as it was)", () => {
    expect(finishNumberEdit("216", "216", rate)).toEqual({ kind: "unchanged" });
    expect(finishNumberEdit(" 216 ", "216", rate)).toEqual({ kind: "unchanged" });
    expect(finishNumberEdit("", "", rate)).toEqual({ kind: "unchanged" });
    expect(finishNumberEdit("215.8", "216", rate)).toEqual({ kind: "value", value: 215.8 });
    expect(finishNumberEdit("", "216", rate)).toEqual({ kind: "empty", value: null });
    expect(finishNumberEdit("12x", "216", rate)).toEqual({ kind: "refused", reason: "“12x”: not a number (try 2k)" });
  });

  it("valueText uses formatValue for numbers and '' for null", () => {
    const round = (v: number) => String(Math.round(v));
    expect(valueText(215.8, "plain", round)).toBe("216");
    expect(valueText(null, "plain", round)).toBe("");
    expect(valueText(NaN, "plain", round)).toBe("");
    expect(valueText(2_500_000, "coins")).toBe("2.5m");
  });
});
