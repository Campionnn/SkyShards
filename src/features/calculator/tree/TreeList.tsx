import { useMemo, useState, type MouseEvent } from "react";
import { useContextMenu, useRovingFocus, type RovingItemProps } from "../../../components/ui";
import { useCalculator } from "../context";
import { RowPanel } from "./Inspector";
import { WaysChip } from "./RowParts";
import { firstRowOf, isMade, opensInspector, visibleRows, type TreeRow } from "./rows";
import { isPinnedRow, rowFacts, rowLabel } from "./rowText";
import { ROW_INDENT, ROW_PAD, RowNumbers, RowPills, TreeRowShell } from "./TreeRowShell";
import { useTreeState } from "./treeState";
import { useRowMenu } from "./useRowMenu";
import { chipOf, chipWords, type ChipInfo } from "./ways";

// The Fusion Tree's rows (mockup-spec §3): flat, indent guides, no nested cards. A `role=tree` of treeitems (aria-level,
// aria-expanded, aria-selected) with nothing interactive inside them (audit P2-3); each row's facts are its description.
// One Tab stop (kit useRovingFocus): ↑ ↓ Home End move, → / ← expand / collapse (or go to the child / parent), Enter opens
// the inspector, Space folds (a leaf: opens / closes it), Escape closes it. The pointer shortcuts inside a row (chevron,
// chip, ↺, the name's peek on fine pointers) are aria-hidden or static.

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
  const { shown, options, unpin } = useTreeState();
  const name = labels[row.shard]?.name ?? row.shard;
  const chip: ChipInfo | null | undefined = isMade(row) ? chipOf(options.get(row.shard), row.kind === "direct", ironManView) : null;
  const pinned = isPinnedRow(row, overrides);
  const rate = shown?.data.shards[row.shard]?.rate ?? 0;
  return (
    <TreeRowShell
      row={row}
      order={order}
      expanded={expanded}
      active={active}
      selected={selected}
      item={item}
      label={rowLabel(row, (id) => labels[id]?.name ?? id)}
      facts={rowFacts(row, { ironManView, rate, pinned, chip: chipWords(chip) })}
      pills={<RowPills row={row} ironManView={ironManView} pinned={pinned} onUnpin={() => unpin(row.shard)} />}
      right={
        opensInspector(row) ? (
          <>
            <RowNumbers row={row} rate={rate} ironManView={ironManView} />
            {chip !== null && <WaysChip chip={chip} name={name} open={inspecting} onOpen={onOpen} />}
          </>
        ) : null
      }
      onClick={onOpen}
      onToggle={onToggle}
      onContextMenu={onMenu}
    />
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
          indent={ROW_PAD + (panelRow.depth + 1) * ROW_INDENT}
          onClose={() => closePanel(panelRow.id)}
        />
      )}
    </div>
  );
};
