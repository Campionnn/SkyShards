import { useId, useMemo, useState, type MouseEvent } from "react";
import { ChevronRight } from "lucide-react";
import { cn, KitTooltip, Pill, useContextMenu, useRovingFocus, type RovingItemProps } from "../../../components/ui";
import { useMediaQuery } from "../../shard/sheetHooks";
import { useShardSheet } from "../../shard/sheetContext";
import { useCalculator } from "../context";
import { coinsText, plural, rateText } from "../format";
import { RowPanel } from "./Inspector";
import { Equation, Label, UnpinShortcut, WaysChip } from "./RowParts";
import { firstRowOf, isMade, opensInspector, visibleRows, type TreeRow } from "./rows";
import { isPinnedRow, madeWord, rowFacts, rowLabel } from "./rowText";
import { useTreeState } from "./treeState";
import { useRowMenu } from "./useRowMenu";
import { chipOf, chipWords, type ChipInfo } from "./ways";

// The Fusion Tree's rows (mockup-spec §3): flat, indent guides, no nested cards. A `role=tree` of treeitems (aria-level,
// aria-expanded, aria-selected) with nothing interactive inside them (audit P2-3); each row's facts are its description.
// One Tab stop (kit useRovingFocus): ↑ ↓ Home End move, → / ← expand / collapse (or go to the child / parent), Enter opens
// the inspector, Space folds (a leaf: opens / closes it), Escape closes it. The pointer shortcuts inside a row (chevron,
// chip, ↺, the name's peek on fine pointers) are aria-hidden or static.

/** Left padding of a row and the guides' offset (px); the indent per level is `--tree-indent` (14 px, 10 in a narrow card). */
const PAD = 6;
const INDENT = 14;

/** The row's right-hand number: fusions (made), the rate (farmed) or what a bought leaf costs (total + each, as today's tree). */
const RowNumbers = ({ row, rate }: { row: TreeRow; rate: number }) => {
  const { ironManView } = useCalculator();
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

/** Direct / Bazaar, Cycle, Pure Reptile (only when it procs), the inventory share, pinned + ↺. */
const RowPills = ({ row, pinned }: { row: TreeRow; pinned: boolean }) => {
  const { ironManView } = useCalculator();
  const { unpin } = useTreeState();
  return (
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
          <UnpinShortcut onUnpin={() => unpin(row.shard)} />
        </span>
      )}
    </>
  );
};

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

interface RowProps {
  row: TreeRow;
  order: number;
  expanded: boolean;
  /** The roving stop (`data-row-active`: where focus returns). */
  active: boolean;
  selected: boolean;
  /** Its inspector is open (the chip shows selected). */
  inspecting: boolean;
  item: RovingItemProps;
  onOpen: () => void;
  onToggle: () => void;
  onMenu?: (e: MouseEvent<HTMLElement>) => void;
}

const TreeRowView = ({ row, order, expanded, active, selected, inspecting, item, onOpen, onToggle, onMenu }: RowProps) => {
  const { overrides, ironManView, labels } = useCalculator();
  const { shown, options } = useTreeState();
  const descId = useId();
  const name = labels[row.shard]?.name ?? row.shard;
  const chip: ChipInfo | null | undefined = isMade(row) ? chipOf(options.get(row.shard), row.kind === "direct", ironManView) : null;
  const pinned = isPinnedRow(row, overrides);
  const rate = shown?.data.shards[row.shard]?.rate ?? 0;
  const facts = rowFacts(row, { ironManView, rate, pinned, chip: chipWords(chip) });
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
      aria-label={rowLabel(row, (id) => labels[id]?.name ?? id)}
      aria-describedby={facts ? descId : undefined}
      onClick={onOpen}
      onContextMenu={onMenu}
      className={cn(
        "relative flex min-h-9 cursor-pointer flex-wrap items-start gap-x-2 gap-y-0.5 rounded-control py-1.5 pr-1.5 focus-ring-inset [--tree-indent:14px] pointer-coarse:min-h-11 pointer-coarse:py-2.5 @max-[28rem]/tree:[--tree-indent:10px]",
        selected ? "bg-select/10" : "hover:bg-surface-hover/50",
      )}
      style={{ order, paddingLeft: `calc(${PAD}px + var(--tree-indent) * ${row.depth})` }}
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
          style={{ left: `calc(${PAD + 7}px + var(--tree-indent) * ${i})` }}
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
        ) : (
          <>
            <span className="flex min-h-6 max-w-full min-w-0 items-center gap-1.5">
              {row.kind === "cycleStep" && <span className="shrink-0 text-meta whitespace-nowrap text-fg-meta">Step {row.step}</span>}
              <RowName shard={row.shard} quantity={row.quantity} />
            </span>
            <RowPills row={row} pinned={pinned} />
            {(row.kind === "recipe" || row.kind === "cycleStep") && row.inputs.length > 0 && <Equation inputs={row.inputs} />}
          </>
        )}
      </span>
      {opensInspector(row) && (
        <span className="ml-auto flex min-h-6 shrink-0 items-center gap-2">
          <RowNumbers row={row} rate={rate} />
          {chip !== null && <WaysChip chip={chip} name={name} open={inspecting} onOpen={onOpen} />}
        </span>
      )}
    </div>
  );
};

/** The rows (collapsed branches hidden), one Tab stop, with the row panel (the inspector below 69 rem) under the row it was opened from. */
export const TreeList = () => {
  const { layout } = useCalculator();
  const { rows, collapsed, toggle, sel, selFrom, select, inspected } = useTreeState();
  const openMenu = useContextMenu();
  const rowMenu = useRowMenu();
  const shownRows = useMemo(() => visibleRows(rows, collapsed), [rows, collapsed]);
  const byRowId = useMemo(() => new Map(shownRows.map((row) => [row.id, row])), [shownRows]);
  const [active, setActive] = useState<string | null>(null);
  // The rail (three zones) inspects the selection or, idle, the target; the row panel follows the selection only.
  const marked = layout === "three" ? inspected : sel;

  const preferred = (active !== null && byRowId.has(active) ? active : null) ?? (sel ? firstRowOf(shownRows, sel)?.id : undefined) ?? null;
  const panelRow =
    layout !== "three" && sel && selFrom === "tree"
      ? ((preferred ? shownRows.find((r) => r.id === preferred && r.shard === sel && opensInspector(r)) : undefined) ?? firstRowOf(shownRows, sel) ?? null)
      : null;

  const open = (row: TreeRow) => {
    setActive(row.id);
    if (!opensInspector(row)) {
      if (row.hasChildren) toggle(row.id);
      return;
    }
    select(sel === row.shard && (layout === "three" || panelRow?.id === row.id) ? null : row.shard, "tree");
  };

  const roving = useRovingFocus({
    ids: shownRows.map((row) => row.id),
    activeId: preferred,
    onActiveChange: setActive,
    isExpandable: (id) => byRowId.get(id)?.hasChildren ?? false,
    isExpanded: (id) => !collapsed.has(id),
    parentOf: (id) => byRowId.get(id)?.ancestors.at(-1) ?? null,
    onExpand: toggle,
    onCollapse: toggle,
    onActivate: (id) => {
      const row = byRowId.get(id);
      if (!row) return;
      if (opensInspector(row)) select(row.shard, "tree");
      else if (row.hasChildren) toggle(row.id);
    },
    onSpace: (id) => {
      const row = byRowId.get(id);
      if (!row) return;
      if (row.hasChildren) toggle(row.id);
      else if (opensInspector(row)) select(sel === row.shard ? null : row.shard, "tree");
    },
    onEscape: () => {
      if (!sel) return false;
      select(null);
    },
  });

  const closePanel = (rowId: string) => {
    select(null);
    requestAnimationFrame(() => roving.focusItem(rowId));
  };

  if (shownRows.length === 0) return null;
  const panelIndex = panelRow ? shownRows.indexOf(panelRow) : -1;
  return (
    <div className="@container/tree -mx-1.5 flex flex-col gap-px">
      <div role="tree" aria-label="Fusion Tree" className="contents">
        {shownRows.map((row, index) => (
          <TreeRowView
            key={row.id}
            row={row}
            order={index * 2}
            expanded={!collapsed.has(row.id)}
            active={row.id === roving.activeId}
            selected={marked === row.shard && opensInspector(row)}
            inspecting={panelRow?.id === row.id || (layout === "three" && marked === row.shard)}
            item={roving.getItemProps(row.id)}
            onOpen={() => open(row)}
            onToggle={() => {
              setActive(row.id);
              toggle(row.id);
            }}
            onMenu={(e) => {
              // A loop's steps and the fodder heading have no row menu (the browser's shows).
              if (!opensInspector(row)) return;
              setActive(row.id);
              openMenu(
                e,
                rowMenu({
                  shard: row.shard,
                  made: row.kind === "recipe" || row.kind === "cycle",
                  onWays: () => {
                    setActive(row.id);
                    select(row.shard, "tree");
                  },
                }),
              );
            }}
          />
        ))}
      </div>
      {panelRow && (
        <RowPanel
          key={panelRow.id}
          shard={panelRow.shard}
          order={panelIndex * 2 + 1}
          indent={PAD + (panelRow.depth + 1) * INDENT}
          onClose={() => closePanel(panelRow.id)}
        />
      )}
    </div>
  );
};
