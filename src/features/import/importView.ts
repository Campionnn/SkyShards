/**
 * What the import dialog shows for each preview row (approved mockup /mockup/import, round 2): the value cell, the
 * second line (data, warn parts), the reason a row starts unticked and the warn line for a big removal. Pure: the
 * session (useHuntingImport) owns the preview and the ticks; ImportDialog renders this.
 */
import type { ImportRowKey } from "./fields";
import { formatCount, noBazaarReason, plural, SUGGESTION_REASON } from "./importText";
import type { CountsPreviewRow, ImportPreview, PreviewDetail, PreviewRow } from "./preview";

export interface SubPart {
  text: string;
  warn?: boolean;
}

export type DetailKind = "sources" | "levels" | "counts";

export interface RowView {
  key: ImportRowKey;
  label: string;
  /** The current value ("" = no "from" side: Shard Levels shows a count). */
  from: string;
  /** The imported value. */
  to: string;
  /** What an unchanged row shows. */
  same: string;
  changed: boolean;
  /** Changed after the last import of this profile: unticked, "160 kept · Hypixel 153". */
  edited: boolean;
  /** Why it starts unticked, or what the change means ("No Bazaar: time per shard instead of prices"). */
  reason?: string;
  sub: SubPart[];
  /** A warn line under the row ("Removes 72 shard types you have now"). */
  warn?: string;
  detail?: { kind: DetailKind; label: "Sources" | "Details"; stat?: string };
}

const isCounts = (row: PreviewRow): row is CountsPreviewRow => row.kind !== "form";

/** "Replaces yours: +12 new · 3 removed · 40 counts changed" (the removed part in warn), "· 3 capped at the max". */
const replaceParts = (row: CountsPreviewRow): SubPart[] => {
  const { addedTypes, removedTypes, changedTypes } = row.diff;
  const parts: SubPart[] = [{ text: addedTypes > 0 ? `Replaces yours: +${formatCount(addedTypes)} new` : "Replaces yours" }];
  if (removedTypes > 0) parts.push({ text: `${formatCount(removedTypes)} removed`, warn: true });
  if (changedTypes > 0) parts.push({ text: `${plural(changedTypes, "count")} changed` });
  if (row.cappedCount > 0) parts.push({ text: `${formatCount(row.cappedCount)} capped at the max` });
  return parts;
};

/** "Python 0 → 7, Crocodile 4 → 10 · +5 more" and, in warn, "2 lower" (a level drop is flagged like a removal). */
const levelParts = (changed: PreviewDetail[]): SubPart[] => {
  if (changed.length === 0) return [];
  const biggest = [...changed].sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
  const parts: SubPart[] = [
    {
      text: biggest
        .slice(0, 2)
        .map((d) => `${d.label} ${d.from} → ${d.to}`)
        .join(", "),
    },
  ];
  if (changed.length > 2) parts.push({ text: `+${changed.length - 2} more` });
  const lower = changed.filter((d) => d.lowered).length;
  if (lower > 0) parts.push({ text: `${lower} lower`, warn: true });
  return parts;
};

/** The view of one row. `levelsTicked`: how many shard levels are ticked ("N of 9 levels" counts them). */
export const rowView = (row: PreviewRow, preview: ImportPreview, levelsTicked: number): RowView => {
  const base = { key: row.key, label: row.label, changed: row.changed, edited: row.reason === "edited" };
  if (isCounts(row)) {
    const inventory = row.kind === "inventory";
    const removed = row.diff.removedTypes;
    return {
      ...base,
      from: formatCount(row.diff.typesBefore),
      to: inventory ? plural(row.diff.typesAfter, "type") : formatCount(row.diff.typesAfter),
      same: row.to,
      sub: row.changed ? replaceParts(row) : [],
      // Owner decision 5: a big removal warns; the row stays ticked.
      warn: row.removesMany ? `Removes ${plural(removed, inventory ? "shard type" : "attribute")} you have now` : undefined,
      reason: row.reason === "suggestion" ? SUGGESTION_REASON[row.key] : undefined,
      detail: { kind: "counts", label: "Details" },
    };
  }
  if (row.key === "shardLevels") {
    const changed = row.detail.filter((d) => d.changed);
    const edited = changed.filter((d) => d.edited);
    return {
      ...base,
      edited: false,
      from: "",
      to: `${levelsTicked} of 9 levels`,
      same: `${row.detail.filter((d) => d.to >= 10).length} of 9 maxed`,
      sub: levelParts(changed),
      reason: edited.length > 0 ? `You changed ${edited.map((d) => d.label).join(", ")}: kept unless you tick it` : undefined,
      detail: { kind: "levels", label: "Details" },
    };
  }
  const reason =
    row.reason === "edited"
      ? "You changed this"
      : row.reason === "suggestion"
        ? SUGGESTION_REASON[row.key]
        : row.key === "ironman" && row.changed && row.to === "Ironman"
          ? noBazaarReason(preview.gameMode)
          : undefined;
  const stat = row.key === "huntingFortune" ? "huntingFortune" : row.key === "safariFortune" ? "safariFortune" : undefined;
  return {
    ...base,
    from: row.from,
    to: row.to,
    same: row.to,
    sub: [],
    reason,
    detail: stat ? { kind: "sources", label: "Sources", stat } : undefined,
  };
};

/** The rows in the dialog's order. */
export const orderedRows = (rows: readonly PreviewRow[], order: readonly ImportRowKey[]): PreviewRow[] =>
  [...rows].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
