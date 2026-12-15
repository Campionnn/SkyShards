import { describe, expect, it } from "vitest";
import type { FlipRow, FusionRow } from "../../../services";
import type { AnyRow } from "../context";
import {
  activeFilters,
  andList,
  customPricesText,
  filteredEmptyText,
  filtersHiding,
  focusNoteText,
  globalFilters,
  hiddenRowsText,
  modeText,
  plainNumber,
  stepsText,
  tableLabel,
  viewFiltersOn,
} from "./text";

const flip = (over: Partial<FlipRow>) => ({ profit: 10, percent: 0.2, volume: 100, ...over }) as unknown as AnyRow;
const fusion = (over: Partial<FusionRow>) => ({ profit: 10, maxSpread: 0.2, volume: 100, ...over }) as unknown as AnyRow;

describe("shell texts", () => {
  it("numbers and counts", () => {
    expect(plainNumber(1.25)).toBe("1.25");
    expect(plainNumber(1.125)).toBe("1.125");
    expect(plainNumber(10)).toBe("10");
    expect(plainNumber(0.1 + 0.2)).toBe("0.3");
    expect(customPricesText(1)).toBe("1 custom price");
    expect(customPricesText(3)).toBe("3 custom prices");
    expect(stepsText(1)).toBe("1 step");
    expect(stepsText(3)).toBe("3 steps");
    expect(andList([])).toBe("");
    expect(andList(["A"])).toBe("A");
    expect(andList(["A", "B", "C"])).toBe("A, B and C");
    expect(modeText({ buyMode: "order", sellMode: "instant" })).toBe("Buy order → Instant sell");
  });

  it("names the tables", () => {
    expect(tableLabel("fusions")).toBe("Fusions · One fusion");
    expect(tableLabel("chains")).toBe("Fusions · Best path");
    expect(tableLabel("farmFusions")).toBe("Fuse your farm");
  });
});

describe("filters in words", () => {
  it("page-wide filters with their values, only where the table has them", () => {
    expect(globalFilters("flips", { maxSpreadPercent: 30, minVolume: 50 })).toEqual(["Max spread 30 %", "Min. volume 50/h"]);
    expect(globalFilters("farming", { maxSpreadPercent: 100, minVolume: 0 })).toEqual([]);
    // Inventory ignores Min. volume and has no Max spread.
    expect(globalFilters("inventory", { maxSpreadPercent: 100, minVolume: 50 })).toEqual([]);
  });

  it("the table's own filters", () => {
    expect(viewFiltersOn("fusions", { query: " ", onlyProfitable: false })).toBe(false);
    expect(viewFiltersOn("fusions", { query: "", onlyProfitable: true })).toBe(true);
    expect(viewFiltersOn("farming", { query: "", onlyProfitable: true })).toBe(false);
    expect(activeFilters("fusions", { query: " zzz ", onlyProfitable: true, maxSpreadPercent: 100, minVolume: 0 })).toEqual([
      "search “zzz”",
      "Only profitable",
      "Max spread 100 %",
    ]);
  });

  it("which filters would hide a focused row", () => {
    const strict = { onlyProfitable: true, maxSpreadPercent: 30, minVolume: 50 };
    expect(filtersHiding("flips", flip({ profit: -1, percent: 0.5, volume: 10 }), strict)).toEqual(["Only profitable", "Max spread", "Min. volume"]);
    expect(filtersHiding("flips", flip({}), strict)).toEqual([]);
    expect(filtersHiding("fusions", fusion({ maxSpread: Infinity }), { ...strict, maxSpreadPercent: 0 })).toEqual([]);
  });

  it("the focus note, the hidden-rows line and the filtered-empty line", () => {
    expect(focusNoteText([], false)).toBe("");
    expect(focusNoteText(["Max spread"], false)).toBe("Shown although Max spread hides it");
    expect(focusNoteText(["Only profitable", "Max spread"], true)).toBe("Shown although Only profitable and Max spread hide some of them");
    expect(hiddenRowsText(131130, 131149, { short: false, globals: ["Max spread 100 %"], canClear: true })).toBe(
      "131,130 of 131,149 rows hidden by the filters (including Max spread 100 %)",
    );
    expect(hiddenRowsText(131130, 131149, { short: true, globals: ["Max spread 100 %"], canClear: true })).toBe("131,130 of 131,149 hidden");
    expect(hiddenRowsText(236, 324, { short: false, globals: ["Max spread 30 %"], canClear: false })).toBe(
      "236 of 324 rows hidden by the filters: Max spread 30 %",
    );
    expect(hiddenRowsText(5, 9, { short: false, globals: [], canClear: true })).toBe("5 of 9 rows hidden by the filters");
    expect(filteredEmptyText(130357, ["search “zzz”", "Only profitable"])).toBe("All 130,357 rows are hidden by the filters: search “zzz”, Only profitable.");
  });
});
