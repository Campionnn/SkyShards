import { useState } from "react";
import { ChevronsDownUp, ChevronsUpDown, Copy, Ellipsis, ListChecks } from "lucide-react";
import { Card, cn, Dropdown, IconButton, KitButton, MenuItem, Segmented, TabPanel, Tabs, type SegmentOption } from "../../../components/ui";
import { CopyTreeModal } from "../../../components/modals/CopyTreeModal";
import {
  noFrillsMaterialsString,
  noFrillsTreeString,
  noFrillsTreesString,
  skyHanniMaterialsString,
  skyHanniTreeString,
  skyHanniTreesString,
  skyOceanInventoryTreeString,
  skyOceanTreeString,
} from "../../../components/results/treeExport";
import { useCopyToClipboard } from "../../../hooks/useCopyToClipboard";
import type { CalculationResult } from "../../../types/types";
import type { TreeView } from "../../../utilities";
import { useCalculator } from "../context";
import { costText, plural } from "../format";
import { ownResults, type AnyResult } from "../outcome";
import { PinnedBar } from "./PinnedBar";
import { StepsList } from "./StepsList";
import { ALL_TARGETS } from "./allTargets";
import { TargetPicker, TargetSortMenu } from "./TargetPicker";
import { PICKER_MIN_TARGETS } from "./targetPickerModel";
import { TreeList } from "./TreeList";
import { useTreeState } from "./treeState";

// The Fusion Tree card (P5 build, mockup-spec §3): with 2–4 targets "All targets" + one tab per target ("Tiamat 20 min";
// the targets in the player's order) and the shown target's own numbers above it; from 5 targets the target picker instead.
// All targets is the default from 2 targets (owner, 2026-12-14); while it is shown its Sort sits under the tab row, where
// a target's own numbers go (the tabs keep the player's order; the Sort orders All targets' roots). The card: title + Tree | Steps, Copy Tree (today's
// dialog, exports unchanged; All targets: every tree, as Copy Materials) · Alternatives (N) (today's Active Alternatives) ·
// Expand All / Collapse All (a "More" menu when the card is narrow), the pinned bar, then the rows or the steps.

const VIEWS: SegmentOption<TreeView>[] = [
  { value: "tree", label: "Tree" },
  { value: "steps", label: "Steps" },
];

/** Standard results carry no `remainingInventory`; inventory ones (Use Inventory, one or several targets) do. */
const isStandardResult = (result: AnyResult): result is CalculationResult => !("remainingInventory" in result);

/** All targets' Copy Tree: every target's tree, exactly as Copy Materials (today's multi-shard dialog) exports them. */
const CopyAllTrees = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { outcome } = useCalculator();
  const copyToClipboard = useCopyToClipboard();
  if (outcome?.mode !== "standard") return null;
  const { result, data, perShardResults, remainingInventory } = outcome;
  const results = [...perShardResults.values()];
  const trees = results.flatMap((shardResult) => (shardResult.tree ? [shardResult.tree] : []));
  const allTrees = trees.length > 0 && trees.length === results.length ? trees : [];
  return (
    <CopyTreeModal
      open={open}
      onClose={onClose}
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
      title="Copy Fusion Tree"
      exportsTrees={allTrees.length > 0}
      inventoryMode={!!remainingInventory}
    />
  );
};

/** Copy Tree: today's dialog with exactly the exports FusionTreeView / InventoryCalculationResults gave it (F57, F68, F106–F108). */
const CopyTree = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { shown } = useTreeState();
  const copyToClipboard = useCopyToClipboard();
  if (shown?.allTargets) return <CopyAllTrees open={open} onClose={onClose} />;
  if (!shown?.tree) return null;
  const { result, data, inventoryMode } = shown;
  const tree = shown.tree;
  const standardTree = !inventoryMode && isStandardResult(result) ? result.tree : null;
  return (
    <CopyTreeModal
      open={open}
      onClose={onClose}
      onCopySkyOcean={() => void copyToClipboard(standardTree ? skyOceanTreeString(standardTree) : skyOceanInventoryTreeString(tree), "SkyOcean")}
      onCopyNoFrills={(options) => void copyToClipboard(noFrillsTreeString(tree, data, options), "NoFrills")}
      onCopySkyHanni={() => void copyToClipboard(skyHanniTreeString(tree, data), "SkyHanni")}
      inventoryMode={inventoryMode}
    />
  );
};

const TIME_TONE = { time: "text-time", coin: "text-coin" } as const;

/** 2–4 targets: "All targets 1 hr 5 min" + one tab per target ("Tiamat 20 min"; the targets add up to the total). */
const TargetTabs = () => {
  const { outcome, outcomeTargets, labels, ironManView } = useCalculator();
  const { tab, setTab, targetList } = useTreeState();
  if (outcomeTargets.length < 2 || !tab) return null;
  const own = ownResults(outcome, outcomeTargets);
  const tone = ironManView ? TIME_TONE.time : TIME_TONE.coin;
  const time = (value: number) => <span className={cn("text-secondary font-normal tabular-nums", tone)}>{costText(value, ironManView)}</span>;
  return (
    <Tabs
      label="Target shown in the Fusion Tree"
      idPrefix="calc-target"
      scroll
      value={tab}
      onChange={setTab}
      items={[
        ...(targetList ? [{ value: ALL_TARGETS, label: <>All targets{outcome && time(outcome.result.totalTime)}</> }] : []),
        ...outcomeTargets.map((t) => ({
          value: t.shard,
          label: (
            <>
              {labels[t.shard]?.name ?? t.shard}
              {time(own.get(t.shard)?.totalTime ?? 0)}
            </>
          ),
        })),
      ]}
      className="pointer-coarse:[&>button]:min-h-11"
    />
  );
};

/** Under the tabs while All targets is shown: its Sort (a target's tab shows its own numbers there). */
const AllTabLine = () => (
  <div className="mt-2 mb-3 flex justify-end">
    <TargetSortMenu />
  </div>
);

/** The shown tab's own numbers (F63): "24x Tiamat · 49 sec per shard · 24 produced · 10 fusions". */
const TabFacts = () => {
  const { outcomeTargets, labels, ironManView } = useCalculator();
  const { shown } = useTreeState();
  const target = outcomeTargets.find((t) => t.shard === shown?.shard);
  if (outcomeTargets.length < 2 || !shown || !target) return null;
  const { result } = shown;
  const perShard = result.totalShardsProduced > 0 ? result.totalTime / result.totalShardsProduced : null;
  return (
    <p className="mt-2 mb-3 flex flex-wrap gap-x-1.5 px-1 text-secondary tabular-nums text-fg-muted">
      <span className="text-fg-body">
        {target.quantity.toLocaleString("en-US")}x {labels[target.shard]?.name ?? target.shard}
      </span>
      {perShard !== null && (
        <span>
          · <span className={ironManView ? "text-time" : "text-coin"}>{costText(perShard, ironManView)}</span> per shard
        </span>
      )}
      <span>· {shown.produced.toLocaleString("en-US")} produced</span>
      <span>· {result.craftsNeeded > 0 ? plural(result.craftsNeeded, "fusion") : "no fusions"}</span>
    </p>
  );
};

/** Expand All / Collapse All: two named icon buttons, or one "More" menu when the card is narrow. */
const FoldActions = () => {
  const { expandAll, collapseAll } = useTreeState();
  return (
    <>
      <span className="flex items-center gap-0.5 @max-[34rem]/card:hidden">
        <IconButton aria-label="Expand All" onClick={expandAll} className="pointer-coarse:size-11">
          <ChevronsUpDown />
        </IconButton>
        <IconButton aria-label="Collapse All" onClick={collapseAll} className="pointer-coarse:size-11">
          <ChevronsDownUp />
        </IconButton>
      </span>
      <span className="hidden @max-[34rem]/card:inline-flex">
        <Dropdown
          label="More"
          look="plain"
          chevron={false}
          align="end"
          width={200}
          title="More"
          className="hit-area grid size-7 place-items-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg pointer-coarse:size-11"
          button={<Ellipsis className="size-4" />}
        >
          {(close) => (
            <>
              <MenuItem
                icon={<ChevronsUpDown />}
                onSelect={() => {
                  expandAll();
                  close();
                }}
              >
                Expand All
              </MenuItem>
              <MenuItem
                icon={<ChevronsDownUp />}
                onSelect={() => {
                  collapseAll();
                  close();
                }}
              >
                Collapse All
              </MenuItem>
            </>
          )}
        </Dropdown>
      </span>
    </>
  );
};

/** The card itself. */
const TreeCard = () => {
  const { overrides, openActiveAlternatives } = useCalculator();
  const { view, setView } = useTreeState();
  const [copyOpen, setCopyOpen] = useState(false);
  return (
    <div data-tree-card>
      <Card
        title="Fusion Tree"
        headingLevel={2}
        className="@container/card @max-[30rem]/card:p-3"
        meta={<Segmented<TreeView> label="Fusion Tree view" value={view} onChange={setView} options={VIEWS} className="pointer-coarse:[&_button]:min-h-10" />}
        actions={
          <>
            <KitButton className="pointer-coarse:h-11" onClick={() => setCopyOpen(true)}>
              <Copy />
              Copy Tree
            </KitButton>
            <KitButton className="pointer-coarse:h-11" onClick={openActiveAlternatives}>
              <ListChecks />
              {overrides.length > 0 ? `Alternatives (${overrides.length})` : "Alternatives"}
            </KitButton>
            {view === "tree" && <FoldActions />}
          </>
        }
      >
        <PinnedBar />
        {view === "tree" ? <TreeList /> : <StepsList />}
      </Card>
      <CopyTree open={copyOpen} onClose={() => setCopyOpen(false)} />
    </div>
  );
};

/**
 * The Fusion Tree block (`#calc-tree`, the phone bar's "Fusion Tree ↓"): 2–4 targets: All targets + tabs and the tab's
 * numbers; 5+: the target picker and the shown target's numbers; then the card.
 */
export const FusionTreeCard = () => {
  const { outcomeTargets } = useCalculator();
  const { shown, tab } = useTreeState();
  if (!shown) return null;
  return (
    <div id="calc-tree" className="scroll-mt-4">
      {outcomeTargets.length < 2 || !tab ? (
        <TreeCard />
      ) : outcomeTargets.length >= PICKER_MIN_TARGETS ? (
        <>
          <TargetPicker />
          <TabFacts />
          <TreeCard />
        </>
      ) : (
        <>
          <TargetTabs />
          {tab === ALL_TARGETS ? <AllTabLine /> : <TabFacts />}
          <TabPanel idPrefix="calc-target" value={tab} className="focus-visible:ring-offset-2">
            <TreeCard />
          </TabPanel>
        </>
      )}
    </div>
  );
};
