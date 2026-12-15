import type { DataColumn } from "../../components/ui/dataTableRules";
import type { ShardDescRecord } from "../../types/shardDescription";
import type { ShardWithDirectInfo } from "../../types/types";
import { RARITY_LABEL, type OverrideKind, type ShardColumnWidths } from "./model";
import { FamilyText, MutedText, NameCell } from "./NameCell";
import { NumberCell } from "./NumberCell";
import { DIRECT_HELP, numberHelp, numberLabel } from "./text";

// The table's columns (NOTES "Table"): SHARD (the label + the id link + the effect line) · (RARITY: only when not sorted by
// rarity) · FAMILY · (TYPE: only where Shard keeps 22 rem) · DIRECT/FUSE · BASE RATE / BUY ORDER PRICE / INSTANT BUY PRICE.
// Every column but Shard has a fixed width (`columnWidths`): nothing moves when an override, a reason or an Undo appears.

export interface ColumnInputs {
  kind: OverrideKind;
  widths: ShardColumnWidths;
  recordOf: (shard: ShardWithDirectInfo) => ShardDescRecord | undefined;
  /** The default rate / live price as a usable number (null: none). */
  baseOf: (shard: ShardWithDirectInfo) => number | null;
  /** The live prices are loading (price mode). */
  loading: boolean;
  defaults: Readonly<Record<string, number>>;
}

type Column = DataColumn<ShardWithDirectInfo>;

export const shardColumns = ({ kind, widths, recordOf, baseOf, loading, defaults }: ColumnInputs): Column[] => {
  const rem = (n: number) => `${n}rem`;
  const columns: (Column | null)[] = [
    { id: "shard", label: "Shard", align: "left", sortable: true, locked: true, render: (shard) => <NameCell shard={shard} record={recordOf(shard)} /> },
    widths.rarity
      ? {
          id: "rarity",
          label: "Rarity",
          align: "left",
          sortable: true,
          width: rem(widths.rarity),
          render: (shard) => <MutedText text={RARITY_LABEL[shard.rarity]} />,
        }
      : null,
    { id: "family", label: "Family", align: "left", sortable: true, width: rem(widths.family), render: (shard) => <FamilyText family={shard.family} /> },
    widths.type
      ? { id: "type", label: "Type", align: "left", sortable: true, width: rem(widths.type), render: (shard) => <MutedText text={shard.type} /> }
      : null,
    {
      id: "direct",
      label: "Direct/Fuse",
      align: "left",
      sortable: true,
      width: rem(widths.direct),
      help: DIRECT_HELP,
      render: (shard) => <MutedText text={shard.isDirect ? "Direct" : "Fuse"} />,
    },
    {
      id: "number",
      label: numberLabel(kind),
      sortable: true,
      width: rem(widths.number),
      help: numberHelp(kind),
      render: (shard) => <NumberCell kind={kind} shard={shard} base={baseOf(shard)} loading={loading} defaults={defaults} />,
    },
  ];
  return columns.filter((column): column is Column => column !== null);
};
