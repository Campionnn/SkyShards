import { useId, type MouseEvent, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn, KitTooltip, Pill, type RovingItemProps } from "../../../components/ui";
import { useMediaQuery } from "../../shard/sheetHooks";
import { useShardSheet } from "../../shard/sheetContext";
import { coinsText, plural, rateText } from "../format";
import { Equation, Label, UnpinShortcut } from "./RowParts";
import type { TreeRow } from "./rows";
import { madeWord } from "./rowText";

// One Fusion Tree row as it looks everywhere (the calculator's tree and the read-only StaticFusionTree): a flat treeitem
// with indent guides, chevron or dot, the name, its pills, the equation, and a right-hand group. Nothing here reads the
// calculator: callers pass the words, the right group and the handlers. Nothing inside is a control of its own (the
// chevron and ↺ are pointer shortcuts; the name's peek is a pointer shortcut on fine pointers).

/** Left padding of a row and the guides' offset (px); the indent per level is `--tree-indent` (14 px, 10 in a narrow card). */
export const ROW_PAD = 6;
export const ROW_INDENT = 14;

/** The row's right-hand number: fusions (made), the rate (farmed) or what a bought leaf costs (total + each, as today's tree). */
export const RowNumbers = ({ row, rate, ironManView }: { row: TreeRow; rate: number; ironManView: boolean }) => {
  if (row.kind === "direct" && ironManView) return <span className="whitespace-nowrap text-secondary tabular-nums text-fg-meta">{rateText(rate, true)}</span>;
  if (row.kind === "direct")
    return (
      <span className="flex items-baseline gap-2 whitespace-nowrap tabular-nums">
        <span className="text-meta text-fg-meta">{rateText(rate, false)}</span>
        <span className="text-secondary text-coin">{coinsText((row.crafted ?? row.quantity) * rate)}</span>
      </span>
    );
  if (row.kind !== "recipe" && row.kind !== "cycle") return null;
  return (
    <span className="whitespace-nowrap text-secondary tabular-nums text-fg-meta">
      <b className="font-medium text-fg-body">{row.crafts.toLocaleString("en-US")}</b> {row.crafts === 1 ? "fusion" : "fusions"}
    </span>
  );
};

/** Direct / Bazaar, Cycle, Pure Reptile (only when it procs), the inventory share, and pinned + ↺ when `onUnpin` is given. */
export const RowPills = ({ row, ironManView, pinned = false, onUnpin }: { row: TreeRow; ironManView: boolean; pinned?: boolean; onUnpin?: () => void }) => (
  <>
    {row.kind === "direct" && <Pill>{ironManView ? "Direct" : "Bazaar"}</Pill>}
    {row.kind === "cycle" && <Pill tone="warn">Cycle</Pill>}
    {row.reptileProcs !== undefined && row.reptileProcs > 0 && (
      <KitTooltip
        label="Pure Reptile"
        hint={`Crocodile doubles some reptile fusions: on average ${plural(row.reptileProcs, "fusion")} here make twice as many.`}
        side="top"
      >
        <Pill>Pure Reptile ×{row.reptileProcs.toLocaleString("en-US")}</Pill>
      </KitTooltip>
    )}
    {row.kind === "inventory" && <Pill className="bg-gain/10 text-gain">from inventory {(row.fromInventory ?? row.quantity).toLocaleString("en-US")}</Pill>}
    {row.kind !== "inventory" && row.fromInventory !== undefined && row.fromInventory > 0 && (
      <Pill className="bg-gain/10 text-gain">
        {row.fromInventory.toLocaleString("en-US")} from inventory · {(row.crafted ?? 0).toLocaleString("en-US")} {madeWord(row, ironManView)}
      </Pill>
    )}
    {pinned && (
      <span className="inline-flex items-center gap-0.5">
        <Pill tone="select">pinned</Pill>
        {onUnpin && <UnpinShortcut onUnpin={onUnpin} />}
      </span>
    )}
  </>
);

/** A shard's name in a row: on fine pointers a click opens its peek (S-LABEL) without selecting the row; on touch plain text (a tap selects the row). */
export const RowName = ({ shard, quantity }: { shard: string; quantity: number }) => {
  const sheet = useShardSheet();
  const coarse = useMediaQuery("(pointer: coarse)");
  if (coarse) return <Label id={shard} quantity={quantity} truncate />;
  return (
    <span
      className="-mx-1 min-w-0 cursor-pointer rounded-inner px-1 transition-colors duration-(--duration-hover) hover:bg-surface-hover"
      onClick={(e) => {
        e.stopPropagation();
        sheet.openShard(shard, { anchor: e.currentTarget });
      }}
    >
      <Label id={shard} quantity={quantity} truncate />
    </span>
  );
};

export interface TreeRowShellProps {
  row: TreeRow;
  /** Flex order (the calculator places its row panel between rows with it). */
  order?: number;
  expanded: boolean;
  /** The roving stop (`data-row-active`: where focus returns). */
  active: boolean;
  /** Selected (the select tint and bar); undefined in a tree without selection (no aria-selected). */
  selected?: boolean;
  item: RovingItemProps;
  /** Accessible name ("20x Caiman = 45x Glacite Walker + 18x Alligator"). */
  label: string;
  /** The row's facts in words (its description). */
  facts: string;
  /** Pills after the name (RowPills). */
  pills: ReactNode;
  /** The right-hand group (RowNumbers, a chip); null: none. */
  right: ReactNode;
  onClick: () => void;
  onToggle: () => void;
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
}

export const TreeRowShell = ({
  row,
  order,
  expanded,
  active,
  selected,
  item,
  label,
  facts,
  pills,
  right,
  onClick,
  onToggle,
  onContextMenu,
}: TreeRowShellProps) => {
  const descId = useId();
  return (
    <div
      {...item}
      role="treeitem"
      data-tree-row={row.id}
      data-row-shard={row.shard}
      data-row-active={active || undefined}
      aria-level={row.depth + 1}
      aria-expanded={row.hasChildren ? expanded : undefined}
      aria-selected={selected}
      aria-label={label}
      aria-describedby={facts ? descId : undefined}
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        "relative flex min-h-9 cursor-pointer flex-wrap items-start gap-x-2 gap-y-0.5 rounded-control py-1.5 pr-1.5 focus-ring-inset [--tree-indent:14px] pointer-coarse:min-h-11 pointer-coarse:py-2.5 @max-[28rem]/tree:[--tree-indent:10px]",
        selected ? "bg-select/10" : "hover:bg-surface-hover/50",
      )}
      style={{ order, paddingLeft: `calc(${ROW_PAD}px + var(--tree-indent) * ${row.depth})` }}
    >
      {facts && (
        <span id={descId} className="sr-only">
          {facts}
        </span>
      )}
      {Array.from({ length: row.depth }, (_, i) => (
        <span
          key={i}
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-px bg-line"
          style={{ left: `calc(${ROW_PAD + 7}px + var(--tree-indent) * ${i})` }}
        />
      ))}
      {selected && <span aria-hidden className="pointer-events-none absolute inset-y-1 left-0 w-0.5 rounded-full bg-select" />}
      {row.hasChildren ? (
        <span
          aria-hidden
          data-row-chevron
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          className="hit-area relative -mx-1 grid h-6 w-5.5 shrink-0 cursor-pointer place-items-center rounded-inner text-fg-meta transition-colors duration-(--duration-hover) hover:bg-surface-hover hover:text-fg"
        >
          <ChevronRight className={cn("size-3.5", expanded && "rotate-90")} />
        </span>
      ) : (
        <span aria-hidden className="grid h-6 w-3.5 shrink-0 place-items-center">
          <span className="size-1.5 rounded-full bg-fg-meta/60" />
        </span>
      )}
      <span className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-2 gap-y-0.5">
        {row.kind === "fodder" ? (
          <span className="flex min-h-6 items-center text-secondary text-fg-muted">Cycle Fodder</span>
        ) : row.kind === "group" ? (
          // All targets' "Farmed directly (17)" heading: its label is its accessible name.
          <span className="flex min-h-6 items-center text-body font-medium text-fg-muted">{label}</span>
        ) : (
          <>
            <span className="flex min-h-6 max-w-full min-w-0 items-center gap-1.5">
              {row.kind === "cycleStep" && <span className="shrink-0 text-meta whitespace-nowrap text-fg-meta">Step {row.step}</span>}
              <RowName shard={row.shard} quantity={row.quantity} />
            </span>
            {pills}
            {(row.kind === "recipe" || row.kind === "cycleStep") && row.inputs.length > 0 && <Equation inputs={row.inputs} />}
          </>
        )}
      </span>
      {/* One line when it fits; on a narrow card (Normal coin amounts at 390) it wraps inside itself rather than past the card. */}
      {right && <span className="ml-auto flex max-w-full min-h-6 shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">{right}</span>}
    </div>
  );
};
