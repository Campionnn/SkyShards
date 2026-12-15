import { describe, expect, it } from "vitest";
import {
  ariaSortOf,
  fixedTableMinWidth,
  headKeyIndex,
  isColumnLocked,
  moveColumnBy,
  moveColumnId,
  nextSort,
  pagingActions,
  revealDelta,
  sameLayout,
  sameWidths,
  shownColumns,
  sortArrow,
  sortMenuLabel,
  type DataSort,
} from "./dataTableRules";

const IDS = ["name", "profit", "volume", "fill", "spread"];

describe("nextSort", () => {
  it.each<[DataSort | undefined, string, DataSort]>([
    [undefined, "profit", { column: "profit", direction: "desc" }],
    [{ column: "volume", direction: "asc" }, "profit", { column: "profit", direction: "desc" }],
    [{ column: "profit", direction: "desc" }, "profit", { column: "profit", direction: "asc" }],
    [{ column: "profit", direction: "asc" }, "profit", { column: "profit", direction: "desc" }],
  ])("%j pressing %s → %j", (current, column, expected) => {
    expect(nextSort(current, column)).toEqual(expected);
  });
});

describe("sort texts", () => {
  it("ariaSortOf names only the sorted column", () => {
    const sort: DataSort = { column: "profit", direction: "asc" };
    expect(ariaSortOf(sort, "profit")).toBe("ascending");
    expect(ariaSortOf({ ...sort, direction: "desc" }, "profit")).toBe("descending");
    expect(ariaSortOf(sort, "volume")).toBeUndefined();
    expect(ariaSortOf(undefined, "profit")).toBeUndefined();
  });
  it("arrow and the sort chip's name", () => {
    expect(sortArrow("asc")).toBe("↑");
    expect(sortArrow("desc")).toBe("↓");
    expect(sortMenuLabel("Real profit/h", "desc")).toBe("Sort: Real profit/h, descending");
    expect(sortMenuLabel("Profit/h", "asc")).toBe("Sort: Profit/h, ascending");
  });
});

describe("locked and shown columns", () => {
  const columns = [{ id: "volume" }, { id: "name", locked: true }, { id: "fill" }, { id: "spread" }];
  it("the first column and locked ones can't be hidden", () => {
    expect(columns.map((column, index) => isColumnLocked(column, index))).toEqual([true, true, false, false]);
  });
  it("shownColumns keeps the order and ignores hidden locked columns", () => {
    const hidden = new Set(["volume", "name", "fill"]);
    expect(shownColumns(columns, hidden).map((column) => column.id)).toEqual(["volume", "name", "spread"]);
    expect(shownColumns(columns, new Set()).map((column) => column.id)).toEqual(["volume", "name", "fill", "spread"]);
  });
});

describe("moving columns", () => {
  it("moveColumnId puts a dropped head where the target is", () => {
    expect(moveColumnId(IDS, "volume", "spread")).toEqual(["name", "profit", "fill", "spread", "volume"]);
    expect(moveColumnId(IDS, "spread", "profit")).toEqual(["name", "spread", "profit", "volume", "fill"]);
    expect(moveColumnId(IDS, "volume", "volume")).toEqual(IDS);
    expect(moveColumnId(IDS, "missing", "volume")).toEqual(IDS);
  });
  it("moveColumnBy swaps with the neighbour, unchanged at the ends", () => {
    expect(moveColumnBy(IDS, "volume", -1)).toEqual(["name", "volume", "profit", "fill", "spread"]);
    expect(moveColumnBy(IDS, "volume", 1)).toEqual(["name", "profit", "fill", "volume", "spread"]);
    expect(moveColumnBy(IDS, "name", -1)).toEqual(IDS);
    expect(moveColumnBy(IDS, "spread", 1)).toEqual(IDS);
    expect(moveColumnBy(IDS, "missing", 1)).toEqual(IDS);
  });
  it("never changes its input", () => {
    const ids = [...IDS];
    moveColumnId(ids, "name", "spread");
    moveColumnBy(ids, "fill", -1);
    expect(ids).toEqual(IDS);
  });
});

describe("headKeyIndex (the head's roving keys)", () => {
  it.each<[string, number, number, number | null]>([
    ["ArrowRight", 0, 5, 1],
    ["ArrowRight", 4, 5, 4],
    ["ArrowLeft", 2, 5, 1],
    ["ArrowLeft", 0, 5, 0],
    ["Home", 3, 5, 0],
    ["End", 1, 5, 4],
    ["ArrowDown", 1, 5, null],
    ["Enter", 1, 5, null],
    ["ArrowRight", -1, 5, null],
    ["ArrowRight", 0, 0, null],
  ])("%s at %i of %i → %s", (key, at, count, expected) => {
    expect(headKeyIndex(key, at, count)).toBe(expected);
  });
});

describe("revealDelta", () => {
  const box = { left: 100, right: 600 };
  it("leaves a control in view alone", () => {
    expect(revealDelta(box, { left: 300, right: 360 }, 150)).toBe(0);
  });
  it("scrolls left until a control clears the sticky column, with a margin", () => {
    expect(revealDelta(box, { left: 200, right: 260 }, 150)).toBe(-(250 - 200 + 16));
  });
  it("scrolls right until a control's right edge is in view, with a margin", () => {
    expect(revealDelta(box, { left: 580, right: 640 }, 150)).toBe(640 - 600 + 16);
    expect(revealDelta(box, { left: 580, right: 640 }, 150, 0)).toBe(40);
  });
});

describe("measuring", () => {
  it("sameWidths compares ids and widths within rounding", () => {
    expect(sameWidths(null, { a: 1 })).toBe(false);
    expect(sameWidths({ a: 10, b: 20 }, { a: 10.01, b: 19.99 })).toBe(true);
    expect(sameWidths({ a: 10, b: 20 }, { a: 10, b: 21 })).toBe(false);
    expect(sameWidths({ a: 10 }, { a: 10, b: 20 })).toBe(false);
    expect(sameWidths({ a: 10, c: 20 }, { a: 10, b: 20 })).toBe(false);
  });
  it("sameLayout also compares the table and the visible width", () => {
    const layout = { widths: { a: 100 }, tableWidth: 900, viewWidth: 600 };
    expect(sameLayout(layout, { ...layout })).toBe(true);
    expect(sameLayout(layout, { ...layout, tableWidth: 901 })).toBe(false);
    expect(sameLayout(layout, { ...layout, viewWidth: 599 })).toBe(false);
    expect(sameLayout(null, layout)).toBe(false);
  });
});

describe("pagingActions", () => {
  it.each([
    [25, 120, 25, { more: 25, less: false }],
    [50, 120, 25, { more: 25, less: true }],
    [100, 120, 25, { more: 20, less: true }],
    [120, 120, 25, { more: 0, less: true }],
    [7, 7, 25, { more: 0, less: false }],
    [10, 32, 10, { more: 10, less: false }],
  ])("showing %i of %i (page %i)", (shown, total, page, expected) => {
    expect(pagingActions(shown, total, page)).toEqual(expected);
  });
  it("pages by 25 by default", () => {
    expect(pagingActions(25, 30)).toEqual({ more: 5, less: false });
  });
});

describe("fixedTableMinWidth", () => {
  it("is undefined without fixed widths (auto layout, Profits)", () => {
    expect(fixedTableMinWidth([{}, {}])).toBeUndefined();
  });

  it("adds the fixed widths and a floor for each column without one", () => {
    expect(fixedTableMinWidth([{}, { width: "7rem" }, { width: "21rem" }])).toBe("calc(10rem + 7rem + 21rem)");
  });
});
