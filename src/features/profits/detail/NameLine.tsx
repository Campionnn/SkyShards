import type { ReactNode } from "react";
import { Pickaxe } from "lucide-react";
import { cn } from "../../../components/ui";
import type { TableId } from "../../../components/profit/profitSettings";
import type { Loaded } from "../../../components/profit/types";
import type { ChainRow, FarmFusionRow, FarmingRow, FlipRow, FusionRow, InventoryRow } from "../../../services";
import { formatLargeNumber, formatQuantity } from "../../../utilities";
import { ShardLabel } from "../../shard/ShardLabel";
import type { AnyRow } from "../context";

// An opened row's first line (L69): what the row is about, with live ShardLabels (peek, right-click menu) for the result
// and its inputs, so the detail stays identifiable once its row scrolls under the sticky head. Then, in words: Fuse your
// farm's gain (L70) and Farming's Kuudra key cost (L40, B5; the cells' tooltip "after Kuudra key cost (X per shard)").

const Shard = ({ loaded, id, amount, size = "s", farmed }: { loaded: Loaded; id: string; amount?: number; size?: "s" | "m"; farmed?: boolean }) => {
  const shard = loaded.data.shards[id];
  if (!shard) return <span className="text-fg-meta">{id}</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <ShardLabel shard={shard} size={size} quantity={amount === undefined ? null : `${formatQuantity(amount)}×`} />
      {farmed && <Pickaxe role="img" aria-label="You farm this one" className="size-3.5 shrink-0 text-fg-meta" />}
    </span>
  );
};

const Meta = ({ children }: { children: ReactNode }) => <span className="text-secondary text-fg-meta">{children}</span>;

/** "Fusing beats selling the farmed shards by 54.67K per fusion" (or the other way round), from Gain. */
const GainSentence = ({ gain }: { gain: number }) => {
  const amount = <span className={cn("font-semibold tabular-nums", gain > 0 ? "text-gain" : "text-problem")}>{formatLargeNumber(Math.abs(gain))}</span>;
  if (gain > 0) return <>Fusing beats selling the farmed shards by {amount} per fusion</>;
  if (gain < 0) return <>Selling the farmed shards beats fusing by {amount} per fusion</>;
  return <>Fusing and selling the farmed shards come out even</>;
};

const Inputs = ({ loaded, row }: { loaded: Loaded; row: FusionRow }) => (
  <>
    <Meta>from</Meta>
    <Shard loaded={loaded} id={row.inputs[0]} amount={row.inputAmounts[0]} />
    <Meta>+</Meta>
    <Shard loaded={loaded} id={row.inputs[1]} amount={row.inputAmounts[1]} />
  </>
);

const FarmInputs = ({ loaded, row }: { loaded: Loaded; row: FarmFusionRow }) =>
  row.boughtId === null ? (
    <>
      <Meta>from</Meta>
      <Shard loaded={loaded} id={row.farmedId} amount={row.inputAmounts[0]} />
      <Meta>+</Meta>
      <Shard loaded={loaded} id={row.farmedId} amount={row.inputAmounts[1]} farmed />
      <Meta>(both farmed)</Meta>
    </>
  ) : (
    <>
      <Meta>from</Meta>
      <Shard loaded={loaded} id={row.boughtId} amount={row.boughtAmount} />
      <Meta>(bought) +</Meta>
      <Shard loaded={loaded} id={row.farmedId} amount={row.farmedAmount} farmed />
      <Meta>(farmed)</Meta>
    </>
  );

export const NameLine = ({ table, row, loaded }: { table: TableId; row: AnyRow; loaded: Loaded }) => {
  let name: ReactNode;
  let note: ReactNode = null;
  switch (table) {
    case "farming": {
      const farming = row as FarmingRow;
      name = <Shard loaded={loaded} id={farming.shardId} size="m" />;
      if (farming.farmCost > 0)
        note = (
          <>
            After the Kuudra key cost: <span className="font-semibold text-fg-body tabular-nums">{formatLargeNumber(farming.farmCost)}</span> per shard
          </>
        );
      break;
    }
    case "flips":
    case "inventory":
      name = <Shard loaded={loaded} id={(row as FlipRow | InventoryRow).shardId} size="m" />;
      break;
    case "fusions": {
      const fusion = row as FusionRow;
      name = (
        <>
          <Shard loaded={loaded} id={fusion.outputId} amount={fusion.outputQuantity} size="m" />
          <Inputs loaded={loaded} row={fusion} />
        </>
      );
      break;
    }
    case "chains": {
      // The last fusion of the path, without amounts (the tree below has the batch's).
      const chain = row as ChainRow;
      name = (
        <>
          <Shard loaded={loaded} id={chain.outputId} size="m" />
          <Meta>from</Meta>
          <Shard loaded={loaded} id={chain.recipe.inputs[0]} />
          <Meta>+</Meta>
          <Shard loaded={loaded} id={chain.recipe.inputs[1]} />
        </>
      );
      break;
    }
    case "farmFusions": {
      const fusion = row as FarmFusionRow;
      name = (
        <>
          <Shard loaded={loaded} id={fusion.outputId} amount={fusion.outputQuantity} size="m" />
          <FarmInputs loaded={loaded} row={fusion} />
        </>
      );
      note = <GainSentence gain={fusion.gain} />;
      break;
    }
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">{name}</p>
      {note && <p className="text-secondary text-fg-muted">{note}</p>}
    </div>
  );
};
