import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Copy } from "lucide-react";
import { Card, cn, IconButton, InfoHint, KitButton, KitLabel, KitTooltip, Segmented } from "../../../components/ui";
import { CopyTreeModal } from "../../../components/modals";
import { noFrillsMaterialsString, noFrillsTreesString, skyHanniMaterialsString, skyHanniTreesString } from "../../../components/results/treeExport";
import { useCopyToClipboard } from "../../../hooks";
import type { CalculationOutcome } from "../../../pages/calculator/calculations";
import type { InventoryRecipeTree } from "../../../types/types";
import { formatLargeNumber, loadMaterialsSort, saveMaterialsSort, shardIconUrl, type MaterialsSort } from "../../../utilities";
import { ShardLabel } from "../../shard/ShardLabel";
import { useCalculator } from "../context";
import type { Target } from "../targets";
import { ShowAllToggle } from "../ShowAllToggle";
import { costText, plural, rateText } from "../format";
import {
  craftingParts,
  cutGroups,
  forestEssenceOf,
  kpiOf,
  materialGroups,
  materialPhrases,
  materialTargets,
  materialsOf,
  materialsTotal,
  shownRowCount,
  showAllText,
  sortMaterials,
  type MaterialGroup,
  type MaterialRow,
} from "./derive";

// Materials Needed (mockup-spec §3, F44–F46, F59–F61, F65; S4 follow-up critique §2): what to farm (Ironman) or buy
// (Normal) — qty× · shard · rate · value — in the order the player picks: "Time | Amount | Method" (Normal "Cost | …";
// remembered in `calculator_materials_sort`): the biggest time / cost first, the most first (today's order), or sections by
// how the shards are obtained ("Pocket Black Hole · 9 shards · 6 hr 12 min"). Row meta: how it is obtained (outside the
// sections), "170 needed · 100 from inventory" (Use Inventory; corrections #12) or "you own 404" (without it). 13+ rows: the
// first 10 and "Show all 38 shards". 2+ targets: each row shows the icons of the targets that need it ("for [Tiamat]
// [Lizard King]", 2026-12-14) and expands in place to its per-target split in words; "Copy Materials" opens today's Copy
// dialog with today's exports (byte-identical). The
// last line reconciles with the KPI strip ("+ 28 min crafting = 3 d 7 hr 11 min"); Forest Essence for the bait beside it.
// Hidden when nothing is left to farm or buy (one target).

// Two columns only where a column still fits qty · name · rate · value without cutting the name.
const COLS = "grid gap-x-6 @min-[46rem]/mat:grid-cols-2 @min-[72rem]/mat:grid-cols-3";
const UNIT_TONE = { time: "text-time", coin: "text-coin" } as const;

/** "for [icons] · 170 needed · 100 from inventory": wraps between phrases, never inside one (the inventory share stays readable). */
const Phrases = ({ phrases }: { phrases: ReactNode[] }) => (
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

/**
 * 2+ targets: which targets need the material, as their icons ("for [Tiamat] [Lizard King] +3"; owner 2026-12-14: icons,
 * not names), each with its name and share on hover ("Tiamat: 720x"). Screen readers hear it in words; a press on the icons
 * opens the row's per-target split, which says it in words for keyboards and touch (no hover there).
 */
const TargetIcons = ({ targets, onToggle }: { targets: { shown: Target[]; more: Target[] }; onToggle: () => void }) => {
  const { labels } = useCalculator();
  const nameOf = (id: string) => labels[id]?.name ?? id;
  const all = [...targets.shown, ...targets.more];
  return (
    <span data-material-targets={all.map((t) => t.shard).join(" ")} className="inline-flex items-center align-middle">
      <span className="sr-only">for {all.map((t) => `${nameOf(t.shard)} ${t.quantity.toLocaleString("en-US")}x`).join(", ")}</span>
      {/* A pointer shortcut to the split (the chevron is the control): no Tab stop, hidden from screen readers. */}
      <span aria-hidden onClick={onToggle} className="inline-flex cursor-pointer items-center gap-1">
        for
        <span className="inline-flex items-center gap-0.5">
          {targets.shown.map((t) => (
            <KitTooltip key={t.shard} label={`${nameOf(t.shard)}: ${t.quantity.toLocaleString("en-US")}x`}>
              <img src={shardIconUrl(t.shard)} alt="" loading="lazy" draggable={false} className="size-4 shrink-0 object-contain" />
            </KitTooltip>
          ))}
          {targets.more.length > 0 && (
            <KitTooltip
              label={`${targets.more.length} more targets`}
              hint={targets.more.map((t) => `${nameOf(t.shard)}: ${t.quantity.toLocaleString("en-US")}x`).join(" · ")}
            >
              <span className="pl-0.5 font-medium text-fg-muted">+{targets.more.length}</span>
            </KitTooltip>
          )}
        </span>
      </span>
    </span>
  );
};
const MaterialItem = ({
  row,
  multi,
  gutter,
  expanded,
  onToggle,
  ironManView,
  showMethod,
  owned,
}: {
  row: MaterialRow;
  multi: boolean;
  /** Some row has a split: rows without one keep its chevron's room, so the quantities line up. */
  gutter: boolean;
  expanded: boolean;
  onToggle: () => void;
  ironManView: boolean;
  /** Say how it is obtained (not inside a method's section, which says it already). */
  showMethod: boolean;
  /** Owned copies to mention ("you own 404"): only when the shown plan didn't use the inventory. */
  owned: number;
}) => {
  const { labels } = useCalculator();
  const nameOf = (id: string) => labels[id]?.name ?? id;
  // 2+ targets: the icons of the targets that need it, and the per-target split in words (none when only the target itself
  // needs it: it is farmed directly).
  const targets = multi ? materialTargets(row) : null;
  const split = targets ? row.byTarget : null;
  const splitId = `calc-material-${row.shard}-targets`;
  const phrases: ReactNode[] = [
    ...(targets ? [<TargetIcons key="targets" targets={targets} onToggle={onToggle} />] : []),
    ...materialPhrases(row, { method: showMethod, owned }),
  ];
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
              <img src={shardIconUrl(t.shard)} alt="" loading="lazy" draggable={false} className="size-4 shrink-0 object-contain" />
              <span className="min-w-0 flex-1 truncate text-fg-muted">for {nameOf(t.shard)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

export const MaterialsCard = ({ used }: { used: ReadonlyMap<string, number> }) => {
  const { outcome, outcomeTargets, outcomeUsedInventory, ironManView, inventory } = useCalculator();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [sort, setSort] = useState<MaterialsSort>(loadMaterialsSort);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => materialsOf(outcome, outcomeTargets, ironManView, used), [outcome, outcomeTargets, ironManView, used]);
  const groups = useMemo(() => (sort === "method" ? materialGroups(rows) : null), [rows, sort]);
  const sorted = useMemo(() => (sort === "method" ? [] : sortMaterials(rows, sort)), [rows, sort]);
  const multi = outcomeTargets.length > 1;
  // The inventory covers everything: nothing to farm or buy (F65). With 2+ targets the card stays (as today), empty, for
  // Copy Materials: it exports every target's tree.
  if (!outcome || (rows.length === 0 && !(multi && outcome.mode === "standard"))) return null;
  const gutter = multi && rows.some((row) => materialTargets(row) !== null);
  const essence = forestEssenceOf(outcome.result.totalQuantities, outcome.data, outcome.params);
  const crafting = rows.length > 0 ? craftingParts(kpiOf(outcome, outcomeTargets, ironManView), ironManView) : null;
  const tone = UNIT_TONE[ironManView ? "time" : "coin"];
  const budget = shownRowCount(rows.length, all);
  const showAll = showAllText(rows.length, all, "shard");
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const item = (row: MaterialRow, inSection: boolean) => (
    <MaterialItem
      key={row.shard}
      row={row}
      multi={multi}
      gutter={gutter}
      expanded={open.has(row.shard)}
      onToggle={() => toggle(row.shard)}
      ironManView={ironManView}
      showMethod={!inSection}
      // Use Inventory off: what the player owns of it (on: the rows say what the plan takes instead).
      owned={outcomeUsedInventory ? 0 : (inventory.owned.get(row.shard) ?? 0)}
    />
  );
  const section = (group: MaterialGroup) => (
    <section key={group.label} aria-label={group.label} data-material-group={group.method ?? "other"} className="min-w-0">
      <KitLabel
        className="mb-0.5"
        actions={
          <span className="shrink-0 text-meta tabular-nums text-fg-meta">
            {plural(group.count, "shard")} · <span className={tone}>{costText(group.cost, ironManView)}</span>
          </span>
        }
      >
        {group.label}
      </KitLabel>
      <ul className={cn("-mx-1.5", COLS)}>{group.rows.map((row) => item(row, true))}</ul>
    </section>
  );

  let actions: ReactNode = null;
  if (multi && outcome.mode === "standard") actions = <CopyMaterials outcome={outcome} />;
  const order =
    rows.length > 1 ? (
      <Segmented
        label="Sort"
        value={sort}
        onChange={(next) => {
          setSort(next);
          saveMaterialsSort(next);
        }}
        options={[
          { value: "time", label: ironManView ? "Time" : "Cost" },
          { value: "amount", label: "Amount" },
          { value: "method", label: "Method" },
        ]}
        // 44 px on touch, beside Copy Materials (as the Fusion Tree's Tree | Steps).
        className="pointer-coarse:[&_button]:min-h-10"
      />
    ) : null;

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
                <span className={tone}>{costText(materialsTotal(rows), ironManView)}</span>
              </>
            )}
            {/* At the top, by the count: the list opens and closes from the same place (owner, 2026-12-14). */}
            {showAll && <ShowAllToggle all={all} total={rows.length} noun="shard" onToggle={() => setAll((on) => !on)} className="ml-2" />}
          </>
        }
        actions={
          order || actions ? (
            <>
              {order}
              {actions}
            </>
          ) : null
        }
        bodyClassName="@container/mat"
      >
        {groups ? (
          <div className="space-y-3">{cutGroups(groups, budget).map(section)}</div>
        ) : (
          rows.length > 0 && <ul className={cn("-mx-1.5", COLS)}>{sorted.slice(0, budget).map((row) => item(row, false))}</ul>
        )}

        {(essence !== null || crafting) && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line pt-2 text-meta tabular-nums text-fg-meta">
            {essence !== null && (
              <p className="flex items-center gap-1.5">
                About {formatLargeNumber(Math.ceil(essence))} Forest Essence for bait
                <InfoHint title="Forest Essence" label="About Forest Essence">
                  Some of these shards are fished with Wooden Bait, which costs Forest Essence. This is an estimate from your Hunting Fortune; turn on Exclude
                  Wooden Bait in Settings to plan without bait.
                </InfoHint>
              </p>
            )}
            {/* The materials' total (the header) + crafting = the KPI strip's total, in its own numbers. */}
            {crafting && (
              <p data-materials-crafting className="ml-auto text-secondary">
                + <span className={tone}>{crafting.craft}</span> crafting = <span className={cn("font-semibold", tone)}>{crafting.total}</span>
              </p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};
