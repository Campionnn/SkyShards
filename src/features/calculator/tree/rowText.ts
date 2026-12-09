import { areRecipesEqual } from "../../../services/fusionMath";
import type { RecipeOverride } from "../../../types/types";
import { coinsText, plural, rateText } from "../format";
import type { TreeInput, TreeRow } from "./rows";
import type { FuseStep } from "./steps";

// A tree row / step in words: its accessible name ("20x Caiman = 45x Glacite Walker + 18x Alligator") and its facts, the
// row's description ("9 fusions, Pure Reptile ×1, 68 other ways, +7 sec total"). Rows hold nothing interactive (audit P2-3):
// what their pointer shortcuts show, screen readers hear here.

type NameOf = (shard: string) => string;

const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

const equationText = (inputs: readonly TreeInput[], nameOf: NameOf) =>
  inputs.length ? ` = ${inputs.map((input) => `${count(input.quantity)}x ${nameOf(input.shard)}`).join(" + ")}` : "";

/** What a farmed / bought split row's own part is called. */
export const madeWord = (row: TreeRow, ironManView: boolean): string => (row.kind === "direct" ? (ironManView ? "farmed" : "bought") : "crafted");

/** "Step 2: 4x Caiman = 2x Alligator + 5x Ghost", "Cycle Fodder", "24x Tiamat = 20x Caiman + 50x Ghost". */
export const rowLabel = (row: TreeRow, nameOf: NameOf): string => {
  if (row.kind === "fodder") return "Cycle Fodder";
  const step = row.kind === "cycleStep" ? `Step ${row.step}: ` : "";
  return `${step}${count(row.quantity)}x ${nameOf(row.shard)}${row.kind === "recipe" || row.kind === "cycleStep" ? equationText(row.inputs, nameOf) : ""}`;
};

/** "Step 3: fuse 70x Matcho = 350x Glacite Walker + 350x Wither Spectre" / "Step 4: run 20x Caiman". */
export const stepLabel = (step: FuseStep, number: number, nameOf: NameOf): string =>
  `Step ${number}: ${step.kind === "cycle" ? "run" : "fuse"} ${count(step.quantity)}x ${nameOf(step.shard)}${equationText(step.inputs, nameOf)}`;

/** Whether a pin shows on this row: the rows made by the pinned way (a loop's steps included), or farmed / bought for "Farm instead". */
export const isPinnedRow = (row: TreeRow, overrides: readonly RecipeOverride[]): boolean =>
  overrides.some(
    (o) =>
      o.shardId === row.shard &&
      (o.recipe === null
        ? row.kind === "direct"
        : (row.kind === "recipe" || row.kind === "cycleStep" || row.kind === "cycle") && areRecipesEqual(o.recipe, row.recipe)),
  );

/**
 * The row's facts in words (its description), in the order they show: fusions or the rate / price, Direct / Bazaar,
 * Cycle, Pure Reptile, the inventory share, pinned, the chip.
 */
export const rowFacts = (
  row: TreeRow,
  { ironManView, rate, pinned, chip }: { ironManView: boolean; rate: number; pinned: boolean; chip: string | null },
): string =>
  [
    row.kind === "recipe" || row.kind === "cycle" ? plural(row.crafts, "fusion") : null,
    row.kind === "direct" ? (ironManView ? "Direct" : "Bazaar") : null,
    row.kind === "direct" ? (ironManView ? rateText(rate, true) : `${coinsText((row.crafted ?? row.quantity) * rate)}, ${rateText(rate, false)}`) : null,
    row.kind === "cycle" ? "Cycle" : null,
    row.reptileProcs ? `Pure Reptile ×${row.reptileProcs.toLocaleString("en-US")}` : null,
    row.kind === "inventory" ? `from inventory ${count(row.fromInventory ?? row.quantity)}` : null,
    row.kind !== "inventory" && row.fromInventory
      ? `${count(row.fromInventory)} from inventory, ${count(row.crafted ?? 0)} ${madeWord(row, ironManView)}`
      : null,
    pinned ? "pinned" : null,
    chip,
  ]
    .filter(Boolean)
    .join(", ");
