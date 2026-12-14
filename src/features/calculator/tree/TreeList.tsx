import { useMemo, useState, type MouseEvent } from "react";
import { cn, useContextMenu, useRovingFocus, type RovingItemProps } from "../../../components/ui";
import { useCalculator } from "../context";
import { costText, plural } from "../format";
import { isTargetRoot } from "./allTargets";
import { RowPanel } from "./Inspector";
import { WaysChip } from "./RowParts";
import { firstRowOf, isMade, opensInspector, type TreeRow } from "./rows";
import { isPinnedRow, rowFacts, rowLabel } from "./rowText";
import { directGroupLabel } from "./targetPickerModel";
import { ROW_INDENT, ROW_PAD, RowNumbers, RowPills, TreeRowShell } from "./TreeRowShell";
import { useTreeState } from "./treeState";
import { useRowMenu } from "./useRowMenu";
import { ShowAllToggle } from "../ShowAllToggle";
import { TargetSortMenu } from "./TargetPicker";
import { chipOf, chipWords, type ChipInfo } from "./ways";

// The Fusion Tree's rows (mockup-spec §3): flat, indent guides, no nested cards. A `role=tree` of treeitems (aria-level,
// aria-expanded, aria-selected) with nothing interactive inside them (audit P2-3); each row's facts are its description.
// One Tab stop (kit useRovingFocus): ↑ ↓ Home End move, → / ← expand / collapse (or go to the child / parent), Enter opens
// the inspector, Space folds (a leaf: opens / closes it), Escape closes it. The pointer shortcuts inside a row (chevron,
// chip, ↺, the name's peek on fine pointers) are aria-hidden or static. All targets (2+ targets): every target's root with
// its time (open with 2–4 targets, closed from 5); the farmed-directly heading, open, where the sort places it, its targets
// reading like the other roots; "Showing 27 of 44 targets · Show all" past the first 10.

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

const UNIT = { time: "text-time", coin: "text-coin" } as const;

const TreeRowView = ({ row, order, expanded, active, selected, inspecting, item, onOpen, onToggle, onMenu }: RowProps) => {
  const { overrides, ironManView, labels } = useCalculator();
  const { shown, options, unpin, targetList } = useTreeState();
  const unit = ironManView ? UNIT.time : UNIT.coin;
  if (row.kind === "group") {
    // All targets' "Farmed directly (17)" heading: folds; its total on the right.
    const total = costText(targetList?.directCost ?? 0, ironManView);
    return (
      <TreeRowShell
        row={row}
        order={order}
        expanded={expanded}
        active={active}
        item={item}
        label={directGroupLabel(row.quantity, ironManView)}
        facts={total}
        pills={null}
        right={<span className={cn("text-secondary whitespace-nowrap tabular-nums", unit)}>{total}</span>}
        onClick={onOpen}
        onToggle={onToggle}
      />
    );
  }
  const name = labels[row.shard]?.name ?? row.shard;
  const chip: ChipInfo | null | undefined = isMade(row) ? chipOf(options.get(row.shard), row.kind === "direct", ironManView) : null;
  const pinned = isPinnedRow(row, overrides);
  const rate = shown?.data.shards[row.shard]?.rate ?? 0;
  // All targets: a target's own row says what the whole target takes (a bought one already shows its total).
  const entry = isTargetRoot(row) && row.target ? targetList?.byShard.get(row.target) : undefined;
  const own = entry && !(row.kind === "direct" && !ironManView) ? costText(entry.cost, ironManView) : null;
  const facts = rowFacts(row, { ironManView, rate, pinned, chip: chipWords(chip) });
  return (
    <TreeRowShell
      row={row}
      order={order}
      expanded={expanded}
      active={active}
      selected={selected}
      item={item}
      label={rowLabel(row, (id) => labels[id]?.name ?? id)}
      facts={own ? `${own}, ${facts}` : facts}
      pills={<RowPills row={row} ironManView={ironManView} pinned={pinned} onUnpin={() => unpin(row.shard)} />}
      right={
        opensInspector(row) ? (
          <>
            {own && <span className={cn("text-secondary font-medium whitespace-nowrap tabular-nums", unit)}>{own}</span>}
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
  const { layout, outcomeTargets } = useCalculator();
  const { visible: shownRows, collapsed, toggle, sel, selFrom, select, inspected, moreRoots, shown } = useTreeState();
  const allTargets = !!shown?.allTargets;
  const targetCount = outcomeTargets.length;
  const openMenu = useContextMenu();
  const rowMenu = useRowMenu();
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
              // A loop's steps, the fodder and the farmed-directly headings have no row menu (the browser's shows).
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
      {/* At the top (owner, 2026-12-14): "Showing 27 of 44 targets · Show all" (the farmed ones count: they are in their heading),
          so the list opens and closes from the same place. */}
      {/* All targets' own line: how many show (+ Show all past 10) and, at its end, the quiet target order (owner, 2026-12-14). */}
      {allTargets && (
        <div className="order-first mb-1 flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-1.5 text-secondary tabular-nums text-fg-meta">
          {moreRoots ? (
            <>
              {moreRoots.showingAll
                ? `All ${moreRoots.total.toLocaleString("en-US")} targets`
                : `Showing ${(moreRoots.total - moreRoots.hidden).toLocaleString("en-US")} of ${moreRoots.total.toLocaleString("en-US")} targets`}
              <ShowAllToggle all={moreRoots.showingAll} total={moreRoots.total} noun="target" onToggle={moreRoots.toggle} />
            </>
          ) : (
            <span>{plural(targetCount, "target")}</span>
          )}
          <TargetSortMenu className="ml-auto" />
        </div>
      )}
    </div>
  );
};
