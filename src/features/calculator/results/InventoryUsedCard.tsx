import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Card, cn, IconButton, KitLabel } from "../../../components/ui";
import { ShardLabel } from "../../shard/ShardLabel";
import { useCalculator } from "../context";
import { ShowAllToggle } from "../ShowAllToggle";
import { plural } from "../format";
import { inventoryUsedRows, showAllText, shownUsedGroups, USED_GROUPS_AT, usedGroups, usedSummary, type UsedRow } from "./derive";

// Inventory Shards Used (mockup-spec §3, F66, B14; today's title): what the shown plan takes from the inventory — used ·
// "N left of M" — with an eye per shard: "Don't use <Shard>" (Manage Inventory's disabled shards) and, on a shard turned
// off here, "Use <Shard> again". Turned-off shards stay listed, dimmed, "not used", so the eye works both ways; shards
// disabled in Manage Inventory are turned on there. Counts are against what the plan was made with (an optimizer step's
// own inventory, B16). From 6 rows (S4 follow-up) the rows are in sections "Used up (22)" / "Some left (5)" / "Not used
// (1)", and from 13 used rows the first 10 show with "Show all 27 shards" (the turned-off ones always show).

const COLS = "grid gap-x-6 @min-[46rem]/used:grid-cols-2 @min-[72rem]/used:grid-cols-3";

const UsedItem = ({ row, onToggle }: { row: UsedRow; onToggle: () => void }) => {
  const { labels } = useCalculator();
  const name = labels[row.shard]?.name ?? row.shard;
  return (
    <li
      data-inventory-used={row.shard}
      data-off={row.off || undefined}
      className="flex min-h-8 min-w-0 items-center gap-2 rounded-control px-1.5 hover:bg-surface-hover/50 pointer-coarse:min-h-11"
    >
      <span className={cn("w-12 shrink-0 text-right text-body font-medium tabular-nums", row.off ? "text-fg-meta" : "text-fg")}>
        {row.used.toLocaleString("en-US")}x
      </span>
      {/* An off row is dimmed by its "0x" and "not used"; the name keeps its rarity colour (no opacity: AA). */}
      <span className="min-w-0 flex-1">
        <ShardLabel shardId={row.shard} shards={labels} truncate />
      </span>
      <span className="shrink-0 text-meta tabular-nums text-fg-meta">
        {row.off ? "not used" : `${(row.owned - row.used).toLocaleString("en-US")} left of ${row.owned.toLocaleString("en-US")}`}
      </span>
      <IconButton data-used-eye aria-label={row.off ? `Use ${name} again` : `Don't use ${name}`} onClick={onToggle} className="pointer-coarse:size-11">
        {row.off ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </IconButton>
    </li>
  );
};

export const InventoryUsedCard = ({ used }: { used: ReadonlyMap<string, number> }) => {
  const { outcome, outcomeUsedInventory, inventory } = useCalculator();
  const { forResult, disabled, setDisabled } = inventory;
  // Shards turned off from this card, in that order (they stay listed while off).
  const [offHere, setOffHere] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => inventoryUsedRows(forResult, used, disabled, offHere), [forResult, used, disabled, offHere]);
  const groups = useMemo(() => (rows.length >= USED_GROUPS_AT ? usedGroups(rows) : null), [rows]);
  // After an eye, the row moves (to or from "Not used") or leaves until the plan is recalculated: its eye gets the focus
  // back once it is listed again, unless the player has moved on (focus elsewhere than the page body).
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const shard = refocus.current;
    if (!shard) return;
    const eye = document.querySelector<HTMLElement>(`[data-inventory-used="${CSS.escape(shard)}"] button[data-used-eye]`);
    if (!eye) return;
    refocus.current = null;
    if (document.activeElement === eye || document.activeElement === document.body || document.activeElement === null) eye.focus({ preventScroll: true });
  }, [rows]);
  if (!outcome || !outcomeUsedInventory || rows.length === 0) return null;
  const { shards, types } = usedSummary(rows);

  const toggle = (shard: string) => {
    const next = new Set(disabled);
    if (next.delete(shard)) setOffHere((ids) => ids.filter((id) => id !== shard));
    else {
      next.add(shard);
      setOffHere((ids) => [...ids.filter((id) => id !== shard), shard]);
    }
    refocus.current = shard;
    setDisabled(next);
  };
  const item = (row: UsedRow) => <UsedItem key={row.shard} row={row} onToggle={() => toggle(row.shard)} />;
  const showAll = groups ? showAllText(types, all, "shard") : null;

  return (
    <Card
      title="Inventory Shards Used"
      headingLevel={2}
      meta={
        <>
          {`${plural(shards, "shard")} from ${plural(types, "type")}`}
          {/* At the top, by the count (owner, 2026-12-14). */}
          {showAll && <ShowAllToggle all={all} total={types} noun="shard" onToggle={() => setAll((on) => !on)} className="ml-2" />}
        </>
      }
      bodyClassName="@container/used"
    >
      {groups ? (
        <div className="space-y-3">
          {shownUsedGroups(groups, all).map((group) => (
            <section key={group.kind} aria-label={group.label} data-used-group={group.kind} className="min-w-0">
              <KitLabel className="mb-0.5">{group.label}</KitLabel>
              <ul className={cn("-mx-1.5", COLS)}>{group.rows.map(item)}</ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className={cn("-mx-1.5", COLS)}>{rows.map(item)}</ul>
      )}
    </Card>
  );
};
