import { useMemo, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Card, cn, IconButton } from "../../../components/ui";
import { ShardLabel } from "../../shard/ShardLabel";
import { useCalculator } from "../context";
import { plural } from "../format";
import { inventoryUsedRows, usedSummary } from "./derive";

// Inventory Shards Used (mockup-spec §3, F66, B14; today's title): what the shown plan takes from the inventory — used ·
// "N left of M" — with an eye per shard: "Don't use <Shard>" (Manage Inventory's disabled shards) and, on a shard turned
// off here, "Use <Shard> again". Turned-off shards stay listed, dimmed, "not used", so the eye works both ways; shards
// disabled in Manage Inventory are turned on there. Counts are against what the plan was made with (an optimizer step's
// own inventory, B16).

const COLS = "grid gap-x-6 @min-[46rem]/used:grid-cols-2 @min-[72rem]/used:grid-cols-3";

export const InventoryUsedCard = ({ used }: { used: ReadonlyMap<string, number> }) => {
  const { outcome, outcomeUsedInventory, inventory, labels } = useCalculator();
  const { forResult, disabled, setDisabled } = inventory;
  // Shards turned off from this card, in that order (they stay listed while off).
  const [offHere, setOffHere] = useState<string[]>([]);
  const rows = useMemo(() => inventoryUsedRows(forResult, used, disabled, offHere), [forResult, used, disabled, offHere]);
  if (!outcome || !outcomeUsedInventory || rows.length === 0) return null;
  const { shards, types } = usedSummary(rows);

  const toggle = (shard: string) => {
    const next = new Set(disabled);
    if (next.delete(shard)) setOffHere((ids) => ids.filter((id) => id !== shard));
    else {
      next.add(shard);
      setOffHere((ids) => [...ids.filter((id) => id !== shard), shard]);
    }
    setDisabled(next);
  };

  return (
    <Card title="Inventory Shards Used" headingLevel={2} meta={`${plural(shards, "shard")} from ${plural(types, "type")}`} bodyClassName="@container/used">
      <ul className={cn("-mx-1.5", COLS)}>
        {rows.map((row) => {
          const name = labels[row.shard]?.name ?? row.shard;
          return (
            <li
              key={row.shard}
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
              <IconButton aria-label={row.off ? `Use ${name} again` : `Don't use ${name}`} onClick={() => toggle(row.shard)} className="pointer-coarse:size-11">
                {row.off ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
              </IconButton>
            </li>
          );
        })}
      </ul>
    </Card>
  );
};
