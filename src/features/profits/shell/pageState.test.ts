import { describe, expect, it } from "vitest";
import { parseProfitSettings } from "../../../components/profit/profitSettings";
import { DEFAULT_ORDER } from "../order";
import { hasCustomOrder, hiddenOfTable, migrateSettings, orderColumnsFor, resolveTab, sortOfTable, withHidden, withTabChanges } from "./pageState";

const cols = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (columns: { id: string }[]) => columns.map((column) => column.id);

describe("migrateSettings (read old, write new)", () => {
  it("opens a saved Fusion chains tab as Fusions → Best path and keeps the chains state where it is", () => {
    const saved = parseProfitSettings({
      activeTab: "chains",
      hiddenColumns: ["chains:fillHours"],
      columnOrder: { chains: ["output", "margin"] },
      tabs: { chains: { sort: { column: "margin", direction: "desc" }, onlyProfitable: true } },
    });
    const { settings, changed } = migrateSettings(saved);
    expect(changed).toBe(true);
    expect(settings.activeTab).toBe("fusions");
    expect(settings.fusionsView).toBe("path");
    expect(settings.tabs.chains).toEqual({ sort: { column: "margin", direction: "desc" }, onlyProfitable: true });
    expect(settings.hiddenColumns).toEqual(["chains:fillHours"]);
    expect(settings.columnOrder.chains).toEqual(["output", "margin"]);
  });

  it("leaves current settings alone", () => {
    const saved = parseProfitSettings({ activeTab: "flips", tabs: { fusions: { query: "x" }, chains: { query: "x" } } });
    const { settings, changed } = migrateSettings(saved);
    expect(changed).toBe(false);
    expect(settings).toBe(saved);
  });

  it("makes the shown Fusions view's search the shared one when the two differ", () => {
    const path = migrateSettings(parseProfitSettings({ activeTab: "chains", tabs: { fusions: { query: "cod" }, chains: { query: "tiamat" } } })).settings;
    expect([path.tabs.fusions?.query, path.tabs.chains?.query]).toEqual(["tiamat", "tiamat"]);
    const one = migrateSettings(parseProfitSettings({ activeTab: "fusions", tabs: { fusions: { query: "cod", onlyProfitable: false } } })).settings;
    expect(one.tabs.fusions).toEqual({ query: "cod", onlyProfitable: false });
    expect(one.tabs.chains).toEqual({ query: "cod" });
  });
});

describe("resolveTab", () => {
  const saved = { activeTab: "flips" as const, fusionsView: "one" as const };
  it("uses the saved tab and view without a link", () => {
    expect(resolveTab({ tab: null, view: null }, saved)).toEqual({ tab: "flips", fusionsView: "one", table: "flips" });
    expect(resolveTab({ tab: null, view: null }, { activeTab: "fusions", fusionsView: "path" })).toEqual({
      tab: "fusions",
      fusionsView: "path",
      table: "chains",
    });
  });
  it("?tab=chains is Fusions → Best path; ?view= picks the Fusions view", () => {
    expect(resolveTab({ tab: "chains", view: null }, saved)).toEqual({ tab: "fusions", fusionsView: "path", table: "chains" });
    expect(resolveTab({ tab: "chains", view: "one" }, saved).table).toBe("chains");
    expect(resolveTab({ tab: "fusions", view: "path" }, saved).table).toBe("chains");
    expect(resolveTab({ tab: "fusions", view: "one" }, { activeTab: "fusions", fusionsView: "path" }).table).toBe("fusions");
    expect(resolveTab({ tab: "farming", view: "path" }, saved).table).toBe("farming");
  });
});

describe("withTabChanges", () => {
  it("merges one table's state", () => {
    const tabs = withTabChanges({ flips: { query: "a", onlyProfitable: false } }, "flips", { sort: { column: "profit", direction: "asc" } });
    expect(tabs.flips).toEqual({ query: "a", onlyProfitable: false, sort: { column: "profit", direction: "asc" } });
  });
  it("writes a search to both Fusions views, the rest per view", () => {
    const tabs = withTabChanges({ chains: { onlyProfitable: false } }, "fusions", { query: "verdant", onlyProfitable: true });
    expect(tabs.fusions).toEqual({ query: "verdant", onlyProfitable: true });
    expect(tabs.chains).toEqual({ query: "verdant", onlyProfitable: false });
    expect(withTabChanges({}, "farming", { query: "x" }).fusions).toBeUndefined();
  });
});

describe("sortOfTable", () => {
  it("keeps a saved sort whose column still sorts, else the table's default (Best path: Profit/h)", () => {
    expect(sortOfTable({}, "chains")).toEqual({ column: "profitPerHour", direction: "desc" });
    expect(sortOfTable({ chains: { sort: { column: "margin", direction: "asc" } } }, "chains")).toEqual({ column: "margin", direction: "asc" });
    expect(sortOfTable({ farming: { sort: { column: "gone", direction: "asc" } } }, "farming")).toEqual({ column: "realCoinsPerHour", direction: "desc" });
  });
});

describe("hidden columns", () => {
  it("reads and replaces one table's hidden set; other tables keep theirs", () => {
    const saved = ["fusions:cost", "chains:fillHours", "fusions:margin"];
    expect([...hiddenOfTable(saved, "fusions")]).toEqual(["cost", "margin"]);
    expect(hiddenOfTable(saved, "flips").size).toBe(0);
    expect(withHidden(saved, "fusions", new Set())).toEqual(["chains:fillHours"]);
    expect(withHidden(saved, "flips", new Set(["profit"]))).toEqual([...saved, "flips:profit"]);
  });
});

describe("orderColumnsFor", () => {
  const columns = cols("name", "rate", "price", "volume", "spread", "spreadPercent", "realCoinsPerHour", "sellHours");
  it("uses the default order (order.ts) without a saved one", () => {
    expect(ids(orderColumnsFor("farming", columns, undefined))).toEqual([
      "name",
      "realCoinsPerHour",
      "volume",
      "sellHours",
      "spreadPercent",
      "rate",
      "price",
      "spread",
    ]);
    expect(ids(orderColumnsFor("farming", columns, []))).toEqual(ids(orderColumnsFor("farming", columns, undefined)));
  });
  it("uses the player's order; gone ids drop, missing columns go after their default neighbour", () => {
    const saved = ["price", "name", "gone", "rate", "name"];
    // Default: name, realCoinsPerHour, volume, sellHours, spreadPercent, rate, price, spread.
    expect(ids(orderColumnsFor("farming", columns, saved))).toEqual([
      "price",
      "spread",
      "name",
      "realCoinsPerHour",
      "volume",
      "sellHours",
      "spreadPercent",
      "rate",
    ]);
  });
  it("covers every default column id once per table", () => {
    for (const order of Object.values(DEFAULT_ORDER)) expect(new Set(order).size).toBe(order.length);
  });
  it("knows a custom order", () => {
    expect(hasCustomOrder({ chains: ["output"] }, "chains")).toBe(true);
    expect(hasCustomOrder({ chains: [] }, "chains")).toBe(false);
    expect(hasCustomOrder({}, "farming")).toBe(false);
  });
});
