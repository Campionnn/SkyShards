import { describe, expect, it } from "vitest";
import { TABLE_IDS, type TableId } from "../../components/profit/profitSettings";
import { TABLE_MODELS } from "../../components/profit/tableModels";
import type { FarmFusionRow, FusionRow } from "../../services";
import { COLUMN_SPECS, columnInfo, NAME_COLUMNS, type ColumnSpec } from "./columnSpecs";
import { FACT_GROUPS, groupColumns, rowShards } from "./detail/groups";
import { DEFAULT_ORDER, HEADLINE } from "./order";

const specsOf = (table: TableId): readonly ColumnSpec[] => COLUMN_SPECS[table];
const idsOf = (table: TableId) => specsOf(table).map((spec) => spec.id);

describe("Profits columns (columnSpecs.ts)", () => {
  it.each(TABLE_IDS)("%s: ids are unique, every label is set", (table) => {
    const ids = idsOf(table);
    expect(new Set(ids).size).toBe(ids.length);
    for (const spec of specsOf(table)) expect(spec.label.trim(), spec.id).not.toBe("");
  });

  it.each(TABLE_IDS)("%s: every column but the row's names has its help text", (table) => {
    const names = new Set(NAME_COLUMNS[table]);
    for (const spec of specsOf(table)) if (!names.has(spec.id)) expect(spec.help?.trim(), `${table}:${spec.id}`).toBeTruthy();
  });

  it.each(TABLE_IDS)("%s: a column sorts iff its id has a sort key, and every sort key has its column", (table) => {
    const sortKeys = TABLE_MODELS[table].sortKeys;
    for (const info of columnInfo(table)) expect(info.sortable, `${table}:${info.id}`).toBe(Object.hasOwn(sortKeys, info.id));
    expect(Object.keys(sortKeys).filter((id) => !idsOf(table).includes(id))).toEqual([]);
  });

  it.each(TABLE_IDS)("%s: name columns are left-aligned; only they are locked", (table) => {
    const names = new Set(NAME_COLUMNS[table]);
    for (const spec of specsOf(table)) {
      expect(spec.align === "left", `${table}:${spec.id} align`).toBe(names.has(spec.id));
      if (spec.locked) expect(names.has(spec.id), `${table}:${spec.id} locked`).toBe(true);
    }
    // Today's alwaysVisible: the shard / result / inputs; Best path's "Last fusion" can be hidden.
    expect(specsOf(table)[0].locked).toBe(true);
  });

  it.each(TABLE_IDS)("%s: the default order (order.ts) and the headline name real columns", (table) => {
    expect([...DEFAULT_ORDER[table]].sort()).toEqual([...idsOf(table)].sort());
    expect(columnInfo(table).find((info) => info.id === HEADLINE[table])?.sortable).toBe(true);
  });

  it("keeps today's labels that changed nowhere else (spot checks)", () => {
    const label = (table: TableId, id: string) => specsOf(table).find((spec) => spec.id === id)?.label;
    expect(label("farming", "realCoinsPerHour")).toBe("Real/h");
    expect(label("chains", "batchProfit")).toBe("Profit ×10");
    expect(label("flips", "tenPercentProfitPerHour")).toBe("Profit/h 10%");
    expect(label("farmFusions", "fusionsPerHour")).toBe("Fusions/h");
    expect(specsOf("flips").find((spec) => spec.id === "tenPercentOffer")?.help).toBe(
      'The in-game "10% of spread" sell offer: the cheapest sell offer minus a tenth of the spread. Undercuts the others, so it fills sooner.',
    );
  });
});

describe("opened row fact groups (detail/groups.ts)", () => {
  it.each(TABLE_IDS)("%s: the groups and the name columns cover every column exactly once", (table) => {
    const grouped = FACT_GROUPS[table].flatMap((group) => [...group.ids] as string[]);
    const all = [...NAME_COLUMNS[table], ...grouped];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...idsOf(table)].sort());
  });

  it("Inventory groups Value instead of Profit; Fuse your farm has no Time", () => {
    expect(FACT_GROUPS.inventory.map((group) => group.label)).toEqual(["Price", "Value", "Market", "Time"]);
    expect(FACT_GROUPS.farmFusions.map((group) => group.label)).toEqual(["Price", "Profit", "Market"]);
  });

  it("groupColumns leaves the names out, keeps each group's reading order and puts an unknown column in Market", () => {
    const ordered = [...DEFAULT_ORDER.fusions, "brandNew"].map((id) => ({ id }));
    const groups = groupColumns("fusions", ordered);
    expect(groups.map((group) => group.label)).toEqual(["Price", "Profit", "Market", "Time"]);
    expect(groups[1].columns.map((column) => column.id)).toEqual(FACT_GROUPS.fusions[1].ids);
    expect(groups[2].columns.at(-1)?.id).toBe("brandNew");
    expect(groups.flatMap((group) => group.columns).some((column) => column.id === "output" || column.id === "inputs")).toBe(false);
  });

  it("groupColumns drops empty groups (every Time column hidden from the list given)", () => {
    const groups = groupColumns("farming", [{ id: "name" }, { id: "price" }]);
    expect(groups).toEqual([{ label: "Price", columns: [{ id: "price" }] }]);
  });

  it("rowShards: the result first, then the inputs, each once", () => {
    const fusion = { outputId: "C1", inputs: ["U2", "U2"] } as unknown as FusionRow;
    expect(rowShards("fusions", fusion)).toEqual({ main: "C1", books: ["C1", "U2"] });
    const farm = { outputId: "R1", boughtId: null, farmedId: "C2" } as unknown as FarmFusionRow;
    expect(rowShards("farmFusions", farm)).toEqual({ main: "R1", books: ["R1", "C2"] });
    const bought = { outputId: "R1", boughtId: "U3", farmedId: "C2" } as unknown as FarmFusionRow;
    expect(rowShards("farmFusions", bought)).toEqual({ main: "R1", books: ["R1", "U3", "C2"] });
  });
});
