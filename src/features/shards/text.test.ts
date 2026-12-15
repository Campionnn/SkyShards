import { describe, expect, it } from "vitest";
import {
  alsoChangedHint,
  backWords,
  baseFact,
  elsewhereWords,
  fieldLabel,
  fromWords,
  kindCountWords,
  kindPlace,
  nothingChangedText,
  numberLabel,
  otherKinds,
  priceNotice,
  resetAllToast,
  resetLabel,
  showShardsText,
  subtitleText,
  unitLine,
} from "./text";

describe("kept words", () => {
  it("today's subtitle (+ a final '.') and unit lines", () => {
    expect(subtitleText("rates", "buyOrder")).toBe("Customize gathering rates/hr used by Ironman Profile calculations.");
    expect(subtitleText("prices", "instantBuy")).toBe("Override instant buy Bazaar prices used by Normal Profile calculations.");
    expect(unitLine("rate")).toBe("Base rates (shards/hour)");
    expect(unitLine("buyOrder")).toBe("Buy order prices (coins/shard)");
    expect(unitLine("instantBuy")).toBe("Instant buy prices (coins/shard)");
  });
  it("the market notice", () => {
    expect(priceNotice("buyOrder", 1)).toBe("1 custom buy order price replaces the live Bazaar price and won't follow the market.");
    expect(priceNotice("instantBuy", 2)).toBe("2 custom instant buy prices replace the live Bazaar price and won't follow the market.");
  });
});

describe("the number's words", () => {
  it("names and heads", () => {
    expect(numberLabel("rate")).toBe("Base rate");
    expect(numberLabel("buyOrder")).toBe("Buy Order price");
    expect(fieldLabel("instantBuy", "Grove")).toBe("Instant Buy price of Grove");
    expect(fieldLabel("rate", "Grove")).toBe("Base rate of Grove");
  });
  it("from → to beside an override", () => {
    expect(fromWords("rate", 850)).toBe("default 850/h");
    expect(fromWords("rate", null)).toBe("no default");
    expect(fromWords("buyOrder", 25348.4)).toBe("live 25,348");
    expect(fromWords("buyOrder", null)).toBe("no live price");
    expect(fromWords("buyOrder", null, true)).toBe("live …");
  });
  it("reset and back", () => {
    expect(resetLabel("rate", 850)).toBe("Reset to 850/h");
    expect(resetLabel("rate", null)).toBe("Reset to none");
    expect(resetLabel("instantBuy", null)).toBe("Remove your price");
    expect(resetLabel("buyOrder", 8857.3)).toBe("Reset to 8,857");
    expect(backWords("rate", 850)).toBe("back to 850/h");
    expect(backWords("rate", null)).toBe("back to none");
    expect(backWords("buyOrder", null)).toBe("back to no price");
    expect(backWords("buyOrder", 5, true)).toBe("back to the live price");
  });
  it("the opened row's Default / Live fact", () => {
    expect(baseFact("rate", 850)).toBe("850/h");
    expect(baseFact("rate", null)).toBe("none · only from fusion");
    expect(baseFact("buyOrder", 25348)).toBe("25,348 coins");
    expect(baseFact("buyOrder", null, true)).toBe("…");
    expect(baseFact("buyOrder", null)).toBe("–");
  });
});

describe("changes in the other modes", () => {
  const counts = { rate: 2, buyOrder: 1, instantBuy: 0 };
  it("counts in words", () => {
    expect(kindCountWords("rate", 1)).toBe("1 rate");
    expect(kindCountWords("buyOrder", 2)).toBe("2 Buy Order prices");
    expect(otherKinds(counts, "rate")).toEqual(["buyOrder"]);
    expect(otherKinds(counts, "instantBuy")).toEqual(["rate", "buyOrder"]);
  });
  it("the chip's '+…' and its hint", () => {
    expect(elsewhereWords(counts, "rate")).toBe("+1 price");
    expect(elsewhereWords(counts, "buyOrder")).toBe("+2 rates");
    expect(elsewhereWords({ rate: 2, buyOrder: 1, instantBuy: 3 }, "instantBuy")).toBe("+2 rates, 1 price");
    expect(elsewhereWords({ rate: 2, buyOrder: 0, instantBuy: 0 }, "rate")).toBeNull();
    expect(alsoChangedHint(counts, "instantBuy")).toBe("Also changed: 2 rates, 1 Buy Order price");
    expect(alsoChangedHint({ rate: 1, buyOrder: 0, instantBuy: 0 }, "rate")).toBeNull();
  });
  it("Reset all and the empty Changed view", () => {
    expect(resetAllToast("rate", 2)).toBe("Reset 2 custom rates");
    expect(resetAllToast("rate", 1)).toBe("Reset 1 custom rate");
    expect(resetAllToast("buyOrder", 1)).toBe("Reset 1 custom buy order price");
    expect(resetAllToast("instantBuy", 3)).toBe("Reset 3 custom instant buy prices");
    expect(kindPlace("rate")).toBe("Ironman Rates");
    expect(kindPlace("instantBuy")).toBe("Instant Buy");
    expect(nothingChangedText("instantBuy")).toBe("Nothing changed in Instant Buy prices.");
    expect(nothingChangedText("rate")).toBe("Nothing changed in Ironman Rates.");
  });
  it("the sheet's close button", () => {
    expect(showShardsText(53)).toBe("Show 53 shards");
    expect(showShardsText(1)).toBe("Show 1 shard");
  });
});
