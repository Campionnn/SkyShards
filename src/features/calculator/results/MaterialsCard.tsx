import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Copy } from "lucide-react";
import { Card, cn, IconButton, InfoHint, KitButton } from "../../../components/ui";
import { CopyTreeModal } from "../../../components/modals";
import { noFrillsMaterialsString, noFrillsTreesString, skyHanniMaterialsString, skyHanniTreesString } from "../../../components/results/treeExport";
import { useCopyToClipboard } from "../../../hooks";
import type { CalculationOutcome } from "../../../pages/calculator/calculations";
import type { InventoryRecipeTree } from "../../../types/types";
import { formatLargeNumber } from "../../../utilities";
import { ShardLabel } from "../../shard/ShardLabel";
import { useCalculator } from "../context";
import { costText, plural, rateText } from "../format";
import { forestEssenceOf, materialsOf, materialsTotal, type MaterialRow } from "./derive";

// Materials Needed (mockup-spec §3, F44–F46, F59–F61, F65): what to farm (Ironman) or buy (Normal), most first — qty× ·
// shard · rate · value. Use Inventory: "170 needed · 100 from inventory" under rows the inventory covers part of
// (corrections #12). 2+ targets: a row needed by several expands in place to its per-target split (replaces the "i" +
// Material Usage Breakdown dialog), a row needed by one says which; "Copy Materials" opens today's Copy dialog with
// today's exports (byte-identical: the same treeExport calls as CalculationResults). Forest Essence for the bait under
// the list (none with Exclude Wooden Bait). Hidden when nothing is left to farm or buy.

// Two columns only where a column still fits qty · name · rate · value without cutting the name.
const COLS = "grid gap-x-6 @min-[46rem]/mat:grid-cols-2 @min-[72rem]/mat:grid-cols-3";
const UNIT_TONE = { time: "text-time", coin: "text-coin" } as const;

/** "for Tiamat · 170 needed · 100 from inventory": wraps between phrases, never inside one (the inventory share stays readable). */
const Phrases = ({ phrases }: { phrases: string[] }) => (
  <span className="text-meta tabular-nums text-fg-meta">
    {phrases.map((phrase, i) => (
      <Fragment key={i}>
        {/* The space between phrases sits outside the nowrap span: that is where the line may break. */}
        {i > 0 && " "}
        <span className="whitespace-nowrap">
          {phrase}
          {i < phrases.length - 1 && " ·"}
        </span>
      </Fragment>
    ))}
  </span>
);

/** Copy Materials (2+ targets): today's CopyTreeModal and exports, as CalculationResults wired them (F60). */
const CopyMaterials = ({ outcome }: { outcome: Extract<CalculationOutcome, { mode: "standard" }> }) => {
  const [open, setOpen] = useState(false);
  const copyToClipboard = useCopyToClipboard();
  const { result, data, perShardResults, remainingInventory } = outcome;
  // Every target's tree, exported instead of the materials list when every target has one.
  const allTrees = useMemo<InventoryRecipeTree[]>(() => {
    const results = [...perShardResults.values()];
    const trees = results.flatMap((shardResult) => (shardResult.tree ? [shardResult.tree] : []));
    return trees.length > 0 && trees.length === results.length ? trees : [];
  }, [perShardResults]);
  return (
    <>
      <KitButton size="sm" className="pointer-coarse:h-11" onClick={() => setOpen(true)}>
        <Copy aria-hidden /> Copy Materials
      </KitButton>
      <CopyTreeModal
        open={open}
        onClose={() => setOpen(false)}
        onCopySkyOcean={() => void copyToClipboard("", "SkyOcean", "list")}
        onCopyNoFrills={(options) =>
          void (allTrees.length > 0
            ? copyToClipboard(noFrillsTreesString(allTrees, data, options), "NoFrills", "trees")
            : copyToClipboard(noFrillsMaterialsString(result.totalQuantities, data), "NoFrills", "list"))
        }
        onCopySkyHanni={() =>
          void (allTrees.length > 0
            ? copyToClipboard(skyHanniTreesString(allTrees, data), "SkyHanni", "trees")
            : copyToClipboard(skyHanniMaterialsString(result.totalQuantities, data), "SkyHanni", "list"))
        }
        materialsOnly
        exportsTrees={allTrees.length > 0}
        inventoryMode={!!remainingInventory}
      />
    </>
  );
};

const MaterialItem = ({
  row,
  multi,
  gutter,
  expanded,
  onToggle,
  ironManView,
}: {
  row: MaterialRow;
  multi: boolean;
  /** Some row has a split: rows without one keep its chevron's room, so the quantities line up. */
  gutter: boolean;
  expanded: boolean;
  onToggle: () => void;
  ironManView: boolean;
}) => {
  const { labels } = useCalculator();
  const nameOf = (id: string) => labels[id]?.name ?? id;
  // Needed by 2+ targets: the row expands to the split; by one: it says which (not when it is that target itself, farmed).
  const split = multi && row.byTarget.length > 1 ? row.byTarget : null;
  const only = multi && row.byTarget.length === 1 && row.byTarget[0].shard !== row.shard ? row.byTarget[0].shard : null;
  const splitId = `calc-material-${row.shard}-targets`;
  const phrases = [
    only ? `for ${nameOf(only)}` : null,
    row.fromInventory > 0 ? `${(row.quantity + row.fromInventory).toLocaleString("en-US")} needed` : null,
    row.fromInventory > 0 ? `${row.fromInventory.toLocaleString("en-US")} from inventory` : null,
  ].filter((phrase): phrase is string => phrase !== null);
  return (
    <li className="min-w-0" data-material={row.shard}>
      <div className="flex min-h-8 min-w-0 items-center gap-2 rounded-control px-1.5 hover:bg-surface-hover/50 pointer-coarse:min-h-11">
        {split ? (
          <IconButton
            aria-label={`${nameOf(row.shard)} per target`}
            aria-expanded={expanded}
            aria-controls={expanded ? splitId : undefined}
            onClick={onToggle}
            className="-ml-1 size-6 pointer-coarse:size-11 [&>svg]:size-3.5"
          >
            <ChevronRight aria-hidden className={cn("transition-transform duration-(--duration-ink) ease-snappy", expanded && "rotate-90")} />
          </IconButton>
        ) : gutter ? (
          <span aria-hidden className="-ml-1 w-6 shrink-0 pointer-coarse:w-11" />
        ) : null}
        <span className="w-12 shrink-0 text-right text-body font-medium tabular-nums text-fg">{row.quantity.toLocaleString("en-US")}x</span>
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <ShardLabel shardId={row.shard} shards={labels} truncate />
          {phrases.length > 0 && <Phrases phrases={phrases} />}
        </span>
        <span className="shrink-0 text-meta tabular-nums text-fg-meta @max-[22rem]/mat:hidden">{rateText(row.rate, ironManView)}</span>
        <span className={cn("min-w-[4.5rem] shrink-0 text-right text-secondary tabular-nums", UNIT_TONE[ironManView ? "time" : "coin"])}>
          {costText(row.cost, ironManView)}
        </span>
      </div>
      {split && expanded && (
        <ul id={splitId} aria-label={`${nameOf(row.shard)} per target`} className="mb-1 ml-9 border-l border-line pl-3 pointer-coarse:ml-14">
          {split.map((t) => (
            <li key={t.shard} className="flex min-h-7 min-w-0 items-center gap-2 text-secondary">
              <span className="w-10 shrink-0 text-right tabular-nums text-fg-body">{t.quantity.toLocaleString("en-US")}x</span>
              <span className="min-w-0 flex-1 truncate text-fg-muted">for {nameOf(t.shard)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

export const MaterialsCard = ({ used }: { used: ReadonlyMap<string, number> }) => {
  const { outcome, outcomeTargets, ironManView } = useCalculator();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const rows = useMemo(() => materialsOf(outcome, outcomeTargets, ironManView, used), [outcome, outcomeTargets, ironManView, used]);
  const multi = outcomeTargets.length > 1;
  // The inventory covers everything: nothing to farm or buy (F65). With 2+ targets the card stays (as today), empty, for
  // Copy Materials: it exports every target's tree.
  if (!outcome || (rows.length === 0 && !(multi && outcome.mode === "standard"))) return null;
  const gutter = multi && rows.some((row) => row.byTarget.length > 1);
  const essence = forestEssenceOf(outcome.result.totalQuantities, outcome.data, outcome.params);
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  let actions: ReactNode = null;
  if (multi && outcome.mode === "standard") actions = <CopyMaterials outcome={outcome} />;
  return (
    <div id="calc-materials" className="scroll-mt-4">
      <Card
        title="Materials Needed"
        headingLevel={2}
        meta={
          <>
            {plural(rows.length, "shard")}
            {rows.length > 0 && (
              <>
                {" · "}
                <span className={UNIT_TONE[ironManView ? "time" : "coin"]}>{costText(materialsTotal(rows), ironManView)}</span>
              </>
            )}
          </>
        }
        actions={actions}
        bodyClassName="@container/mat"
      >
        {rows.length > 0 && (
          <ul className={cn("-mx-1.5", COLS)}>
            {rows.map((row) => (
              <MaterialItem
                key={row.shard}
                row={row}
                multi={multi}
                gutter={gutter}
                expanded={open.has(row.shard)}
                onToggle={() => toggle(row.shard)}
                ironManView={ironManView}
              />
            ))}
          </ul>
        )}
        {essence !== null && (
          <p className="mt-2 flex items-center gap-1.5 border-t border-line pt-2 text-meta tabular-nums text-fg-meta">
            About {formatLargeNumber(Math.ceil(essence))} Forest Essence for bait
            <InfoHint title="Forest Essence" label="About Forest Essence">
              Some of these shards are fished with Wooden Bait, which costs Forest Essence. This is an estimate from your Hunting Fortune; turn on Exclude
              Wooden Bait in Settings to plan without bait.
            </InfoHint>
          </p>
        )}
      </Card>
    </div>
  );
};
