import { calculateMultipliers, craftsForQuantity, getEffectiveOutputQuantity, snapToInteger } from "../../services/fusionMath";
import type { CycleTreeNode, FusionTreeNode, InventoryRecipeTree } from "../../types/types";
import { largestRemainder } from "./split";
import type { Plan, PlanContext, PlanNode, PlanSegment } from "./types";

/** One place a node appears in the projected tree: where its subtree goes and how much it must provide. */
interface Place {
  quantity: number;
  /** Child indices from the root: sorting by it gives the tree's depth-first order. */
  position: number[];
  attach: (tree: InventoryRecipeTree) => void;
}

const byPosition = (a: Place, b: Place): number => {
  for (let i = 0; i < Math.min(a.position.length, b.position.length); i++) {
    if (a.position[i] !== b.position[i]) return a.position[i] - b.position[i];
  }
  return a.position.length - b.position.length;
};

/** Hands `total` out in order, each place up to its own `limit`; anything left goes to the first place that can take it. */
const fillInOrder = (total: number, limits: number[]): number[] => {
  let left = total;
  const shares = limits.map((limit) => {
    const share = Math.min(left, limit);
    left -= share;
    return share;
  });
  if (left > 0)
    shares[
      Math.max(
        0,
        limits.findIndex((limit) => limit > 0),
      )
    ] += left;
  return shares;
};

/**
 * One target's part of a plan as a tree in today's vocabulary (direct, recipe, cycle and
 * inventory nodes, arrays for a demand met several ways), so the existing tree views and
 * exports render plans unchanged.
 *
 * A plan node appears once per place the target's tree needs it. Its share for this target
 * is handed out over those places in depth-first order, like today's tree rewrite: owned
 * shards first, then each segment's output (a recipe from owned inputs before the standard
 * way), as each place needs it. The tree's crafts, materials and inventory leaves add up
 * exactly to the target's totals. When an intermediate is needed in several places (or by
 * several targets) its crafts are rounded up once, so a later place can show fewer crafts
 * than its quantity needs, or none (another place's crafts cover it); its inputs then
 * show quantity 0.
 */
export const projectTree = (plan: Plan, ctx: PlanContext, targetIndex: number): InventoryRecipeTree => {
  const target = plan.targets[targetIndex];
  if (!target) throw new Error(`projectTree: no target ${targetIndex}`);
  const { crocodileMultiplier } = calculateMultipliers(ctx.params);

  let root: InventoryRecipeTree = { shard: target.shard, method: "direct", quantity: 0 };
  const requests = new Map<string, Place[]>();
  if (plan.nodes.has(target.shard)) requests.set(target.shard, [{ quantity: target.quantity, position: [], attach: (tree) => (root = tree) }]);

  for (const key of plan.order) {
    const places = requests.get(key)?.sort(byPosition);
    if (!places) continue;
    const node = plan.nodes.get(key)!;
    const fromInventory = fillInOrder(
      node.byTarget.fromInventory[targetIndex],
      places.map((place) => place.quantity),
    );
    const need = places.map((place, i) => place.quantity - fromInventory[i]);
    const parts: InventoryRecipeTree[][] = places.map((_, i) =>
      fromInventory[i] > 0 ? [{ shard: node.shard, method: "inventory", quantity: fromInventory[i] }] : [],
    );

    node.segments.forEach((segment, s) => {
      const last = s === node.segments.length - 1;
      let made: number[];
      let crafts: number[];
      if (segment.method === "direct") {
        made = fillInOrder(segment.byTarget.farmed[targetIndex], need);
        crafts = made.map(() => 0);
      } else {
        const outputPerCraft = segment.method === "recipe" ? getEffectiveOutputQuantity(segment.recipe!, node.regime === "entry" ? 1 : crocodileMultiplier) : 0;
        crafts =
          segment.method === "recipe"
            ? fillInOrder(
                segment.byTarget.crafts[targetIndex],
                need.map((quantity) => craftsForQuantity(Math.max(0, quantity), outputPerCraft)),
              )
            : largestRemainder(segment.byTarget.crafts[targetIndex], need);
        // The last segment covers whatever is still needed; an earlier one what its crafts make, in whole shards.
        made = need.map((quantity, i) => (last ? quantity : Math.min(quantity, Math.floor(snapToInteger(crafts[i] * outputPerCraft)))));
      }
      const inputShares = segment.inputs.map((_, i) => largestRemainder(segment.byTarget.inputs[i][targetIndex], crafts));
      places.forEach((place, i) => {
        if (made[i] > 0 || crafts[i] > 0)
          parts[i].push(madeNode(node, segment, made[i], crafts[i], crocodileMultiplier, inputShares, i, [...place.position, s], requests));
        need[i] -= made[i];
      });
    });

    places.forEach((place, i) => {
      if (parts[i].length === 0) place.attach({ shard: node.shard, method: "direct", quantity: 0 });
      else place.attach(parts[i].length === 1 ? parts[i][0] : parts[i]);
    });
  }
  return root;
};

/** One segment's part of one place, registering its inputs' places. */
const madeNode = (
  node: PlanNode,
  segment: PlanSegment,
  quantity: number,
  crafts: number,
  crocodileMultiplier: number,
  inputShares: number[][],
  place: number,
  position: number[],
  requests: Map<string, Place[]>,
): InventoryRecipeTree => {
  const request = (inputIndex: number, attach: Place["attach"]) => {
    const key = segment.inputs[inputIndex].key;
    let places = requests.get(key);
    if (!places) requests.set(key, (places = []));
    places.push({ quantity: inputShares[inputIndex][place], position: [...position, inputIndex], attach });
  };
  // Replaced when the input's own places are projected; stays (as "nothing needed") if the input has no demand.
  const pending = (index: number): InventoryRecipeTree => ({ shard: segment.inputs[index].shard, method: "direct", quantity: 0 });

  if (segment.method === "direct") return { shard: node.shard, method: "direct", quantity };

  if (segment.method === "recipe") {
    const made: FusionTreeNode<InventoryRecipeTree> = {
      shard: node.shard,
      method: "recipe",
      quantity,
      recipe: segment.recipe!,
      inputs: [pending(0), pending(1)],
      craftsNeeded: crafts,
    };
    request(0, (tree) => (made.inputs[0] = tree));
    request(1, (tree) => (made.inputs[1] = tree));
    return made;
  }

  const cycle = segment.cycle!;
  const made: CycleTreeNode<InventoryRecipeTree> = {
    shard: node.shard,
    method: "cycle",
    quantity,
    steps: cycle.steps,
    multiplier: crocodileMultiplier,
    craftsNeeded: crafts,
    inputRecipe: pending(0),
    cycleInputs: cycle.inputs.map((_, i) => pending(i + 1)),
  };
  request(0, (tree) => (made.inputRecipe = tree));
  cycle.inputs.forEach((_, i) => request(i + 1, (tree) => (made.cycleInputs[i] = tree)));
  return made;
};
