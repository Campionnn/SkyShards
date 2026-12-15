import { describe, expect, it } from "vitest";
import { DEFAULT_PROFIT_SETTINGS, PAGE_TABS, pageTabOf, parseProfitSettings, tableOf, withMergedTabs } from "./profitSettings";
import { taxMultiplierFrom, taxMultiplierSource } from "./tax";
import type { ElectionData } from "../../types/hypixelApiTypes";
import { effectiveSort, filterRows, formatHours, sortRowsBy, toggleSort } from "./tableState";
import { formatAge, isStale, pricesAge } from "./freshness";
import type { TableModel } from "./tableModels";

describe("parseProfitSettings", () => {
  it("uses the defaults when nothing is stored", () => {
    expect(parseProfitSettings(null)).toEqual(DEFAULT_PROFIT_SETTINGS);
  });

  it("keeps valid fields and replaces invalid ones with their default", () => {
    const parsed = parseProfitSettings({
      buyMode: "order",
      sellMode: "bogus",
      taxPercent: 1,
      marketSharePercent: 500,
      minVolume: -3,
      maxSpreadPercent: 40,
      useOverrides: "yes",
      activeTab: "removed-tab",
      hiddenColumns: ["flips:spread", 4, null],
      columnOrder: { flips: ["profit", 3, "name"], removed: ["x"], farming: "nope" },
    });
    expect(parsed).toEqual({
      ...DEFAULT_PROFIT_SETTINGS,
      buyMode: "order",
      taxPercent: 1,
      maxSpreadPercent: 40,
      hiddenColumns: ["flips:spread"],
      columnOrder: { flips: ["profit", "name"] },
    });
  });
});

describe("Fusion chains merged into Fusions (D7, P6.4)", () => {
  it("reads the Fusions view, falling back to One fusion", () => {
    expect(parseProfitSettings({ fusionsView: "path" }).fusionsView).toBe("path");
    expect(parseProfitSettings({ fusionsView: "chains" }).fusionsView).toBe("one");
    expect(parseProfitSettings({}).fusionsView).toBe("one");
  });

  it("opens a saved Fusion chains tab as Fusions → Best path, keeping what was saved for it", () => {
    const saved = parseProfitSettings({
      activeTab: "chains",
      hiddenColumns: ["chains:fillHours", "fusions:margin"],
      columnOrder: { chains: ["output", "margin"] },
      tabs: { chains: { query: "tiamat", onlyProfitable: false, sort: { column: "margin", direction: "desc" } } },
    });
    const migrated = withMergedTabs(saved);
    expect(migrated).toEqual({ ...saved, activeTab: "fusions", fusionsView: "path" });
    // Best path is the "chains" table: its saved state is untouched.
    expect(tableOf(pageTabOf(saved.activeTab), migrated.fusionsView)).toBe("chains");
    expect(migrated.tabs.chains).toEqual(saved.tabs.chains);
    expect(migrated.hiddenColumns).toEqual(["chains:fillHours", "fusions:margin"]);
    // Any other tab is left alone.
    const flips = parseProfitSettings({ activeTab: "flips", fusionsView: "path" });
    expect(withMergedTabs(flips)).toBe(flips);
  });

  it("maps page tabs and tables both ways", () => {
    expect(PAGE_TABS).toEqual(["farming", "fusions", "flips", "farmFusions", "inventory"]);
    expect(tableOf("fusions", "one")).toBe("fusions");
    expect(tableOf("fusions", "path")).toBe("chains");
    expect(tableOf("flips", "path")).toBe("flips");
    expect(pageTabOf("chains")).toBe("fusions");
    expect(pageTabOf("inventory")).toBe("inventory");
  });
});

type Row = { id: string; volume: number; profit: number; spread: number };

const config = (overrides: Partial<TableModel<Row>> = {}): TableModel<Row> =>
  ({
    id: "flips",
    shardIdsOf: (row: Row) => [row.id],
    profitOf: (row: Row) => row.profit,
    spreadOf: (row: Row) => row.spread,
    ...overrides,
  }) as TableModel<Row>;

const rows: Row[] = [
  { id: "a", volume: 100, profit: 10, spread: 0.5 },
  { id: "b", volume: 5, profit: 20, spread: 0.2 },
  { id: "c", volume: 100, profit: -1, spread: 0.1 },
  { id: "d", volume: 100, profit: 30, spread: 3 },
];
const names = new Map(rows.map((row) => [row.id, `shard ${row.id}`]));
const filters = { query: "", lowerNames: names, onlyProfitable: false, minVolume: 0, maxSpreadPercent: 0 };
const ids = (list: Row[]) => list.map((row) => row.id);

describe("per-tab state (pages-audit C4)", () => {
  it("keeps each known tab's search, Only profitable and sort, dropping what isn't valid", () => {
    const parsed = parseProfitSettings({
      tabs: {
        fusions: { query: "bambloom", onlyProfitable: false, sort: { column: "profit", direction: "asc" } },
        chains: { query: 4, onlyProfitable: "no", sort: { column: "profit", direction: "sideways" } },
        flips: { query: "x".repeat(500) },
        removed: { query: "gone" },
        farming: "nope",
      },
    });
    expect(parsed.tabs).toEqual({
      fusions: { query: "bambloom", onlyProfitable: false, sort: { column: "profit", direction: "asc" } },
      chains: {},
      flips: { query: "x".repeat(100) },
    });
  });

  it("loads settings saved before tabs were remembered", () => {
    expect(parseProfitSettings({ buyMode: "order", activeTab: "flips" }).tabs).toEqual({});
  });

  it("sorts by the saved column, or the tab's default when it's missing or unknown", () => {
    const sortable = (columnId: string) => ["profit", "volume"].includes(columnId);
    expect(effectiveSort({ column: "volume", direction: "asc" }, sortable, "profit")).toEqual({ column: "volume", direction: "asc" });
    expect(effectiveSort(undefined, sortable, "profit")).toEqual({ column: "profit", direction: "desc" });
    expect(effectiveSort({ column: "removed", direction: "asc" }, sortable, "profit")).toEqual({ column: "profit", direction: "desc" });
  });

  it("starts a new sort column descending and flips the active one", () => {
    expect(toggleSort({ column: "profit", direction: "desc" }, "profit")).toEqual({ column: "profit", direction: "asc" });
    expect(toggleSort({ column: "profit", direction: "asc" }, "profit")).toEqual({ column: "profit", direction: "desc" });
    expect(toggleSort({ column: "profit", direction: "asc" }, "volume")).toEqual({ column: "volume", direction: "desc" });
  });
});

describe("filterRows", () => {
  it("shows everything with no filters", () => {
    expect(ids(filterRows(rows, config(), filters))).toEqual(["a", "b", "c", "d"]);
  });

  it("applies each filter", () => {
    expect(ids(filterRows(rows, config(), { ...filters, onlyProfitable: true }))).toEqual(["a", "b", "d"]);
    expect(ids(filterRows(rows, config(), { ...filters, minVolume: 10 }))).toEqual(["a", "c", "d"]);
    expect(ids(filterRows(rows, config(), { ...filters, maxSpreadPercent: 100 }))).toEqual(["a", "b", "c"]);
    expect(ids(filterRows(rows, config(), { ...filters, query: "shard b" }))).toEqual(["b"]);
  });

  it("skips the filters a tab doesn't have", () => {
    const plain = config({ profitOf: undefined, spreadOf: undefined, ignoreMinVolume: true });
    expect(ids(filterRows(rows, plain, { ...filters, onlyProfitable: true, minVolume: 10, maxSpreadPercent: 100 }))).toEqual(["a", "b", "c", "d"]);
  });
});

describe("sortRowsBy", () => {
  it("sorts numbers and names in both directions", () => {
    expect(ids(sortRowsBy(rows, "desc", (row) => row.profit))).toEqual(["d", "b", "a", "c"]);
    expect(ids(sortRowsBy(rows, "asc", (row) => row.id))).toEqual(["a", "b", "c", "d"]);
  });
});

describe("mayor tax", () => {
  const election = (mayor: ElectionData["mayor"]): ElectionData => ({ success: true, mayor });

  it("quadruples tax while Derpy's QUAD TAXES is active", () => {
    const derpy = election({ name: "Derpy", perks: [{ name: "QUAD TAXES!!!" }, { name: "TURBO MINIONS!!!" }] });
    expect(taxMultiplierFrom(derpy)).toBe(4);
    expect(taxMultiplierSource(derpy)).toBe("Derpy");
  });

  it("also catches the perk on a minister", () => {
    const minister = election({ name: "Aatrox", perks: [], minister: { name: "Derpy", perk: { name: "QUAD TAXES!!!", minister: true } } });
    expect(taxMultiplierFrom(minister)).toBe(4);
    expect(taxMultiplierSource(minister)).toBe("Derpy");
  });

  it("leaves tax alone otherwise, or when the election couldn't be loaded", () => {
    expect(taxMultiplierFrom(election({ name: "Aatrox", perks: [{ name: "SLASHED Pricing" }] }))).toBe(1);
    expect(taxMultiplierFrom(null)).toBe(1);
    expect(taxMultiplierSource(null)).toBeNull();
  });
});

describe("price age", () => {
  it("says how old the prices are", () => {
    expect(formatAge(2_000)).toBe("just now");
    expect(formatAge(45_000)).toBe("45s ago");
    expect(formatAge(3 * 60_000)).toBe("3m ago");
    expect(formatAge(2 * 3_600_000)).toBe("2h ago");
    expect(pricesAge(1_000, 46_000)).toBe("45s ago");
  });

  it("keeps an unknown age unknown, and treats it as stale (pages-audit C2)", () => {
    expect(pricesAge(null, 46_000)).toBeNull();
    expect(isStale(null, 46_000)).toBe(true);
    expect(isStale(0, 60_000)).toBe(false);
    expect(isStale(0, 60_001)).toBe(true);
  });
});

describe("formatHours", () => {
  it("shows the most readable unit", () => {
    expect(formatHours(0)).toBe("instant");
    expect(formatHours(0.001)).toBe("<1m");
    expect(formatHours(0.5)).toBe("30m");
    expect(formatHours(5)).toBe("5.0h");
    expect(formatHours(72)).toBe("3d");
    expect(formatHours(Infinity)).toBe("–");
  });
});
