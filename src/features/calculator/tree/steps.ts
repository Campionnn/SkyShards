import type { Data, InventoryRecipeTree, Recipe } from "../../../types/types";
import { shardOf, totalOf, type TreeInput } from "./rows";

// "Fuse in this order" (the Fusion Tree card's Steps view, mockup-spec §3): one step per fusion, leaves → target, so every
// step's inputs are made before it. The same shard made the same way in two branches is one step (quantities and fusions
// summed). What the inventory covers isn't fused; what is farmed or bought is step 1, "Farm the Materials Needed".

export interface FuseStep {
  /** "<shard>:<in1>+<in2>" for a fusion, "cycle:<shard>" for a loop. */
  key: string;
  kind: "fuse" | "cycle";
  shard: string;
  /** Shards this step makes (summed over every place it is needed). */
  quantity: number;
  /** Fusions (a loop: runs). */
  crafts: number;
  /** What goes in, summed (a loop: none listed; its steps are in the tree). */
  inputs: TreeInput[];
  /** What makes it (a loop: the recipe that makes the shard inside it). */
  recipe: Recipe | null;
  /** Fusions below it on the longest path: every input's step has a smaller height. */
  height: number;
  /** First post-order position (ties keep the tree's order). */
  order: number;
}

const stepKey = (shard: string, recipe: Recipe) => `${shard}:${recipe.inputs.join("+")}`;

/** The fusion order, leaves to target. `rootQuantity` is what the target's own step makes (the shards produced). */
export const buildSteps = (root: InventoryRecipeTree, rootQuantity: number): FuseStep[] => {
  const steps = new Map<string, FuseStep>();
  let order = 0;
  const add = (step: Omit<FuseStep, "order">) => {
    const known = steps.get(step.key);
    if (!known) {
      steps.set(step.key, { ...step, order: order++ });
      return;
    }
    known.quantity += step.quantity;
    known.crafts += step.crafts;
    known.height = Math.max(known.height, step.height);
    known.inputs = known.inputs.map((input, index) => ({ ...input, quantity: input.quantity + (step.inputs[index]?.quantity ?? 0) }));
  };
  const walk = (tree: InventoryRecipeTree): number => {
    if (Array.isArray(tree)) return Math.max(0, ...tree.map(walk));
    if (tree.method === "direct" || tree.method === "inventory") return 0;
    // Only an unsplit root shows the shards produced (today's top-level node); everything else its own quantity.
    const quantity = tree === root ? rootQuantity : tree.quantity;
    if (tree.method === "cycle") {
      const height = Math.max(walk(tree.inputRecipe), ...tree.cycleInputs.map(walk)) + 1;
      const recipe = tree.steps.find((step) => step.outputShard === tree.shard)?.recipe ?? null;
      add({ key: `cycle:${tree.shard}`, kind: "cycle", shard: tree.shard, quantity, crafts: tree.craftsNeeded, inputs: [], recipe, height });
      return height;
    }
    const height = Math.max(...tree.inputs.map(walk)) + 1;
    add({
      key: stepKey(tree.shard, tree.recipe),
      kind: "fuse",
      shard: tree.shard,
      quantity,
      crafts: tree.craftsNeeded ?? 1,
      inputs: tree.inputs.map((input) => ({ shard: shardOf(input), quantity: totalOf(input) })),
      recipe: tree.recipe,
      height,
    });
    return height;
  };
  walk(root);
  return [...steps.values()].sort((a, b) => a.height - b.height || a.order - b.order);
};

/**
 * Step 1's number: what the shown target's materials cost to farm (hours) or buy (coins), or null when nothing is left to
 * farm (the inventory covers it). `totalQuantities` is that target's own result's (Materials Needed for one target).
 */
export const farmCost = (totalQuantities: ReadonlyMap<string, number>, data: Data, ironManView: boolean): number | null => {
  let total = 0;
  let any = false;
  for (const [shard, quantity] of totalQuantities) {
    const rate = data.shards[shard]?.rate;
    if (!(quantity > 0) || !rate || !Number.isFinite(rate) || rate <= 0) continue;
    any = true;
    total += ironManView ? quantity / rate : quantity * rate;
  }
  return any ? total : null;
};
