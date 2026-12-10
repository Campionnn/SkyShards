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

/** A tree to put in the fusion order and what its own top step makes (the shards produced). */
export interface StepRoot {
  tree: InventoryRecipeTree;
  rootQuantity: number;
}

/**
 * The fusion order of one or several trees (All targets: one order for every target), leaves to targets. A shard made by the
 * same recipe anywhere is one step (quantities, fusions and inputs summed); a step's height is its longest path down the
 * merged steps, so whatever makes its inputs anywhere comes first.
 */
export const buildStepsOf = (roots: readonly StepRoot[]): FuseStep[] => {
  const steps = new Map<string, FuseStep>();
  /** Each step's input steps, over every place it is needed. */
  const below = new Map<string, Set<string>>();
  let order = 0;
  const add = (step: Omit<FuseStep, "order" | "height">, inputs: readonly string[]) => {
    const deps = below.get(step.key) ?? new Set<string>();
    inputs.forEach((key) => deps.add(key));
    below.set(step.key, deps);
    const known = steps.get(step.key);
    if (!known) {
      steps.set(step.key, { ...step, height: 0, order: order++ });
      return;
    }
    known.quantity += step.quantity;
    known.crafts += step.crafts;
    known.inputs = known.inputs.map((input, index) => ({ ...input, quantity: input.quantity + (step.inputs[index]?.quantity ?? 0) }));
  };
  /** The steps that make this demand (a split demand: each way's), none when it is farmed, bought or owned. */
  const walk = (tree: InventoryRecipeTree, root: StepRoot): string[] => {
    if (Array.isArray(tree)) return tree.flatMap((part) => walk(part, root));
    if (tree.method === "direct" || tree.method === "inventory") return [];
    // Only an unsplit root shows the shards produced (today's top-level node); everything else its own quantity.
    const quantity = tree === root.tree ? root.rootQuantity : tree.quantity;
    if (tree.method === "cycle") {
      const inputs = [tree.inputRecipe, ...tree.cycleInputs].flatMap((input) => walk(input, root));
      const recipe = tree.steps.find((step) => step.outputShard === tree.shard)?.recipe ?? null;
      const key = `cycle:${tree.shard}`;
      add({ key, kind: "cycle", shard: tree.shard, quantity, crafts: tree.craftsNeeded, inputs: [], recipe }, inputs);
      return [key];
    }
    const inputs = tree.inputs.flatMap((input) => walk(input, root));
    const key = stepKey(tree.shard, tree.recipe);
    add(
      {
        key,
        kind: "fuse",
        shard: tree.shard,
        quantity,
        crafts: tree.craftsNeeded ?? 1,
        inputs: tree.inputs.map((input) => ({ shard: shardOf(input), quantity: totalOf(input) })),
        recipe: tree.recipe,
      },
      inputs,
    );
    return [key];
  };
  roots.forEach((root) => walk(root.tree, root));

  // Heights over the merged steps (a loop between two trees' recipes can't happen without a recipe loop, which the engine
  // turns into one cycle step; a back edge would be ignored).
  const visiting = new Set<string>();
  const heightOf = (key: string): number => {
    const step = steps.get(key);
    if (!step) return 0;
    if (step.height > 0 || visiting.has(key)) return step.height;
    visiting.add(key);
    let height = 1;
    for (const input of below.get(key) ?? []) if (input !== key) height = Math.max(height, heightOf(input) + 1);
    visiting.delete(key);
    step.height = height;
    return height;
  };
  steps.forEach((_, key) => heightOf(key));
  return [...steps.values()].sort((a, b) => a.height - b.height || a.order - b.order);
};

/** The fusion order of one tree, leaves to target. `rootQuantity` is what the target's own step makes (the shards produced). */
export const buildSteps = (root: InventoryRecipeTree, rootQuantity: number): FuseStep[] => buildStepsOf([{ tree: root, rootQuantity }]);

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
