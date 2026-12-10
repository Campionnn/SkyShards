import { cn, surface } from "../../../components/ui";
import { useCalculator } from "../context";
import { InspectorBody, RailIdle } from "./Inspector";
import { useTreeState } from "./treeState";

/** Focus a row of `shard` (the roving stop first) after the rail closed, so keyboard users land where they were. */
const focusShardRow = (shard: string) => {
  const rows = `[data-tree-row][data-row-shard="${CSS.escape(shard)}"]`;
  const el = document.querySelector<HTMLElement>(`${rows}[data-row-active="true"]`) ?? document.querySelector<HTMLElement>(rows);
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: "nearest" });
};

/**
 * From 69 rem: the right rail's body (the shell makes it sticky; mockup-spec §3). It inspects the selected row or, with
 * none, the shown target; before any tree it lists the pinned recipes and one hint. Escape or ✕ ends the selection and
 * puts focus back on the row.
 */
export const InspectorRail = () => {
  const { labels } = useCalculator();
  const { sel, select, inspected, shown } = useTreeState();
  const close = () => {
    const shard = sel;
    select(null);
    if (shard) requestAnimationFrame(() => focusShardRow(shard));
  };
  const target = shown && inspected && labels[inspected] ? inspected : null;
  return (
    <aside
      aria-label="Inspector"
      data-inspector-rail
      onKeyDown={(e) => {
        // Not an Escape that a partner list or a dialog opened from here (portaled, but bubbling through React) handles.
        if (e.key !== "Escape" || !sel || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
        e.preventDefault();
        close();
      }}
      className={cn(surface.card, "min-w-0 p-3")}
    >
      {target ? <InspectorBody key={target} shard={target} variant="rail" onClose={sel ? close : undefined} /> : <RailIdle />}
    </aside>
  );
};
