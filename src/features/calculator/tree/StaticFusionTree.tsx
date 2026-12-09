import { useMemo, useState } from "react";
import { useRovingFocus } from "../../../components/ui";
import type { Data } from "../../../types/types";
import { opensInspector, visibleRows } from "./rows";
import { rowFacts, rowLabel } from "./rowText";
import { labelsOf, ShardLabelsContext } from "./shardLabels";
import { RowNumbers, RowPills, TreeRowShell } from "./TreeRowShell";
import type { StaticTree } from "./useStaticTree";

// A read-only Fusion Tree (P5; Optimize Inventory's step trees): the calculator tree's rows and look — quantities, names,
// equations, fusions / rate / price, Direct / Bazaar, Pure Reptile, from inventory and split rows, loops — without its
// chips, inspector, pins or row menu, and without the calculator's state (its own labels table from `data`). A row folds on
// click; one Tab stop with the tree keys (↑ ↓ Home End, → / ←, Enter and Space fold).

export interface StaticFusionTreeProps {
  /** From `useStaticTree(tree, quantity, data)` (the host draws Expand All / Collapse All from it). */
  fold: StaticTree;
  /** The shard table the tree was made with (names, rates / prices, fuse amounts). */
  data: Data;
  /** Ironman (rates, time) or Normal (Bazaar prices, coins). */
  ironManView: boolean;
  /** The tree's accessible name. */
  label?: string;
}

export const StaticFusionTree = ({ fold, data, ironManView, label = "Fusion Tree" }: StaticFusionTreeProps) => {
  const { rows, collapsed, toggle } = fold;
  const labels = useMemo(() => labelsOf(data), [data]);
  const shown = useMemo(() => visibleRows(rows, collapsed), [rows, collapsed]);
  const byRowId = useMemo(() => new Map(shown.map((row) => [row.id, row])), [shown]);
  const [active, setActive] = useState<string | null>(null);
  const roving = useRovingFocus({
    ids: shown.map((row) => row.id),
    activeId: active,
    onActiveChange: setActive,
    isExpandable: (id) => byRowId.get(id)?.hasChildren ?? false,
    isExpanded: (id) => !collapsed.has(id),
    parentOf: (id) => byRowId.get(id)?.ancestors.at(-1) ?? null,
    onExpand: toggle,
    onCollapse: toggle,
    onActivate: toggle,
  });
  if (shown.length === 0) return null;
  const nameOf = (id: string) => labels[id]?.name ?? id;
  return (
    <ShardLabelsContext.Provider value={labels}>
      <div role="tree" aria-label={label} className="@container/tree -mx-1.5 flex flex-col gap-px">
        {shown.map((row) => {
          const rate = data.shards[row.shard]?.rate ?? 0;
          return (
            <TreeRowShell
              key={row.id}
              row={row}
              expanded={!collapsed.has(row.id)}
              active={row.id === roving.activeId}
              item={roving.getItemProps(row.id)}
              label={rowLabel(row, nameOf)}
              facts={rowFacts(row, { ironManView, rate, pinned: false, chip: null })}
              pills={<RowPills row={row} ironManView={ironManView} />}
              right={opensInspector(row) ? <RowNumbers row={row} rate={rate} ironManView={ironManView} /> : null}
              onClick={() => {
                setActive(row.id);
                toggle(row.id);
              }}
              onToggle={() => {
                setActive(row.id);
                toggle(row.id);
              }}
            />
          );
        })}
      </div>
    </ShardLabelsContext.Provider>
  );
};
