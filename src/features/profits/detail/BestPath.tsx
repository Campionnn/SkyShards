import { useId, useMemo } from "react";
import { BookOpen, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { Bone, IconButton, InfoHint } from "../../../components/ui";
import type { Loaded } from "../../../components/profit/types";
import { CHAIN_BATCH_SIZE, pricedData, type ChainRow, type MarketSettings } from "../../../services";
import { formatLargeNumber, formatQuantity } from "../../../utilities";
import { StaticFusionTree } from "../../calculator/tree/StaticFusionTree";
import { useStaticTree } from "../../calculator/tree/useStaticTree";
import { ShardLabel } from "../../shard/ShardLabel";
import { useChainTree } from "./useChainTree";

// A Fusions → Best path row opened (today's ChainDetails on the kit): the cheapest tree for a batch, drawn with the
// calculator's read-only StaticFusionTree (Expand All / Collapse All), BESIDE the Shopping list for 10 from 42 rem of the
// detail's width, stacked below (there the tree's own 6 px bleed is padded in, so nothing pokes out of a phone row).
// Today's ChainDetails sentence moves into the Fusion Tree's hint (L49).

const HEAD = "flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1";

const TreeBones = () => (
  <div className="animate-pulse space-y-1.5 motion-reduce:animate-none" role="status" aria-label="Loading the tree">
    {[72, 58, 64, 50].map((width, i) => (
      <Bone key={width} className="h-7" style={{ width: `${width}%`, marginLeft: i * 16 }} />
    ))}
  </div>
);

/** A material: its name (peek; cut with an ellipsis when the list is narrow) + its order book button. */
const MaterialCell = ({ loaded, shardId, openBook }: { loaded: Loaded; shardId: string; openBook: (shardId: string) => void }) => {
  const shard = loaded.data.shards[shardId];
  if (!shard) return <span className="text-fg-meta">{shardId}</span>;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <ShardLabel shard={shard} size="s" truncate className="min-w-0" />
      <IconButton aria-label={`Show order book: ${shard.name}`} title="Show order book" onClick={() => openBook(shardId)} className="size-6 text-fg-meta">
        <BookOpen />
      </IconButton>
    </span>
  );
};

export interface BestPathProps {
  row: ChainRow;
  loaded: Loaded;
  settings: MarketSettings;
  openBook: (shardId: string) => void;
}

export const BestPath = ({ row, loaded, settings, openBook }: BestPathProps) => {
  const tree = useChainTree(loaded, settings, row.outputId);
  // The tree's coin labels read rate as a price: best paths price every shard at its buy price (today's ChainDetails).
  const treeData = useMemo(() => pricedData(loaded.data, loaded.buyPrices), [loaded.data, loaded.buyPrices]);
  const fold = useStaticTree(tree, row.batchShards, treeData);
  const name = loaded.data.shards[row.outputId]?.name ?? row.outputId;
  const materials = [...row.materials].sort(([, a], [, b]) => b - a);
  const treeId = useId();
  const listId = useId();
  return (
    // The tree's rows wrap first, so it gets the room: the list is 15 rem wide until the detail is 64 rem wide.
    <div className="grid gap-x-6 gap-y-4 @min-[42rem]/detail:grid-cols-[minmax(0,1fr)_15rem] @min-[64rem]/detail:grid-cols-[minmax(0,1fr)_20rem]">
      <div role="group" aria-labelledby={treeId} className="min-w-0">
        <header className={HEAD}>
          {/* h2: the page's h1 is the only heading above the table (no level jump). */}
          <h2 id={treeId} className="text-body font-semibold text-fg">
            Fusion Tree
          </h2>
          <InfoHint title="Fusion Tree" width={280} label="About the Fusion Tree">
            Cheapest way to make {CHAIN_BATCH_SIZE} with your Crocodile level, buying every raw shard as set in &quot;Buy inputs via&quot;. Click a step to
            expand it.
          </InfoHint>
          <span className="ml-auto flex items-center gap-0.5">
            <IconButton aria-label="Expand All" onClick={fold.expandAll} disabled={!tree} className="pointer-coarse:size-11">
              <ChevronsUpDown />
            </IconButton>
            <IconButton aria-label="Collapse All" onClick={fold.collapseAll} disabled={!tree} className="pointer-coarse:size-11">
              <ChevronsDownUp />
            </IconButton>
          </span>
        </header>
        <div className="mt-1 @max-[42rem]/detail:px-1.5">
          {tree ? <StaticFusionTree fold={fold} data={treeData} ironManView={false} label={`Fusion Tree: ${name}`} /> : <TreeBones />}
        </div>
      </div>
      <div role="group" aria-labelledby={listId} className="min-w-0">
        <header className={HEAD}>
          <h2 id={listId} className="text-body font-semibold text-fg">
            Shopping list
          </h2>
          <span className="text-secondary text-fg-meta tabular-nums">for {CHAIN_BATCH_SIZE}</span>
        </header>
        <table className="mt-1 w-full border-separate border-spacing-0 text-body tabular-nums">
          <tbody>
            {materials.map(([shardId, amount]) => (
              <tr key={shardId}>
                {/* The name takes what the numbers leave (w-full + max-w-0) and ends in an ellipsis in a narrow list. */}
                <td className="w-full max-w-0 border-b border-line py-1 pr-2">
                  <MaterialCell loaded={loaded} shardId={shardId} openBook={openBook} />
                </td>
                <td className="border-b border-line px-2 py-1 text-right whitespace-nowrap text-fg-body">{formatQuantity(amount)}×</td>
                <td className="border-b border-line py-1 pl-2 text-right whitespace-nowrap text-fg-muted">
                  {formatLargeNumber(amount * (loaded.buyPrices[shardId] ?? 0))}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2} className="pt-1.5 text-secondary text-fg-muted">
                {row.fusionsPerBatch} fusion{row.fusionsPerBatch === 1 ? "" : "s"}, total
              </td>
              <td className="pt-1.5 pl-2 text-right font-semibold whitespace-nowrap text-fg">{formatLargeNumber(row.batchCost)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
