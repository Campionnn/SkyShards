import type { ReactNode } from "react";
import { cn } from "../../../components/ui";
import type { DataListRowParts } from "../../../components/ui/dataTableRules";
import type { TableId } from "../../../components/profit/profitSettings";
import type { Loaded } from "../../../components/profit/types";
import { ShardLabel } from "../../shard";
import type { FarmFusionRow, FusionRow } from "../../../services";
import type { AnyRow, ProfitColumn } from "../context";
import { HEADLINE } from "../order";

// What one phone list row shows (approved mockup, spec §2 + labels.md L64): the name column (its peek and book button stay
// tappable), two facts and, at the right, the number the list is sorted by with its label (the headline by default; when
// the list is sorted by another column the headline becomes the first fact). The inputs fact is plain names
// ("5× Cod + 5× Strongarm"): the live names and book buttons are in the opened row.

/** The two facts under the name: the "is it real" pair of the default order, unless the row needs its identity first. */
export const PHONE_FACTS: Record<TableId, readonly [string, string]> = {
  farming: ["volume", "sellHours"],
  fusions: ["inputs", "volume"],
  chains: ["depth", "fillHours"],
  flips: ["volume", "fillHours"],
  farmFusions: ["inputs", "volume"],
  inventory: ["owned", "sellHours"],
};

const plainName = (loaded: Loaded, id: string, amount: number) => {
  const shard = loaded.data.shards[id];
  return shard ? <ShardLabel shard={shard} size="s" icon={false} interactive={false} quantity={`${amount}×`} /> : null;
};

const compactInputs = (table: TableId, row: AnyRow, loaded: Loaded): ReactNode => {
  if (table === "fusions") {
    const fusion = row as FusionRow;
    return (
      <span className="inline-flex items-center gap-1">
        {plainName(loaded, fusion.inputs[0], fusion.inputAmounts[0])}
        <span className="text-fg-meta">+</span>
        {plainName(loaded, fusion.inputs[1], fusion.inputAmounts[1])}
      </span>
    );
  }
  if (table === "farmFusions") {
    const farm = row as FarmFusionRow;
    const bothFarmed = farm.boughtId === null;
    return (
      <span className="inline-flex items-center gap-1">
        {plainName(loaded, farm.boughtId ?? farm.farmedId, bothFarmed ? farm.inputAmounts[0] : farm.boughtAmount)}
        <span className="text-fg-meta">+</span>
        {plainName(loaded, farm.farmedId, bothFarmed ? farm.inputAmounts[1] : farm.farmedAmount)}
      </span>
    );
  }
  return null;
};

/** One phone row's parts (DataList's `renderRow`), from the table's columns in the player's order. */
export const phoneRowParts = (table: TableId, columns: readonly ProfitColumn[], row: AnyRow, loaded: Loaded | null, sortColumn: string): DataListRowParts => {
  const byId = (id: string) => columns.find((column) => column.id === id);
  const first = columns[0];
  const headline = byId(HEADLINE[table]);
  const sorted = byId(sortColumn);
  // Sorted by the name column (or a column that isn't there): the headline stays the number.
  const shown = sorted && sorted.id !== first?.id ? sorted : headline;
  // The inputs (a fusion's identity) get a line of their own, first, so the numbers always sit on the line below.
  const factIds = [...(shown?.id === HEADLINE[table] ? [] : [HEADLINE[table]]), ...PHONE_FACTS[table]]
    .filter((id) => id !== shown?.id)
    .sort((a, b) => Number(b === "inputs") - Number(a === "inputs"));
  const facts = factIds.flatMap((id) => {
    const column = byId(id);
    if (!column) return [];
    // The inputs speak for themselves ("5× Cod + 5× Strongarm"); every other fact is "label value".
    const inputs = id === "inputs" && loaded ? compactInputs(table, row, loaded) : null;
    return [
      <span key={id} className={cn("inline-flex max-w-full min-w-0 items-center gap-1 whitespace-nowrap", inputs !== null && "w-full")}>
        {!inputs && <span className="shrink-0 text-fg-meta">{column.label}</span>}
        <span className="min-w-0 truncate">{inputs ?? column.render(row)}</span>
      </span>,
    ];
  });
  return {
    title: first?.render(row) ?? null,
    facts,
    value: shown?.render(row) ?? null,
    valueLabel: shown?.label ?? "",
  };
};
