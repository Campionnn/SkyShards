import type { CycleTreeNode, Data, InventoryRecipeTree, InventoryTreeNode, Recipe, Shard } from "../../../types/types";

// The Fusion Tree as flat rows (P5 build, mockup-spec §3): one list for standard and inventory trees (inventory leaves,
// demands split across several ways, recipe loops), in the depth-first order today's nested cards show. Rows carry their
// ancestors so a collapsed one hides its subtree; the card draws indent guides from `depth`.

export interface TreeInput {
  shard: string;
  quantity: number;
}

export type TreeRowKind =
  /** Fused by a recipe. */
  | "recipe"
  /** Farmed (Ironman) or bought (Normal). */
  | "direct"
  /** Taken from the inventory (all of it: `fromInventory` = `quantity`). */
  | "inventory"
  /** A recipe loop's head (`recipe` = the recipe that makes this shard inside the loop, `crafts` = runs). */
  | "cycle"
  /** One fusion of a loop (last step first; `step` 1 holds the entry input's subtree). */
  | "cycleStep"
  /** The "Cycle Fodder" heading (shard = the loop's shard, quantity 0): the inputs every run consumes. */
  | "fodder"
  /** All targets: the "Farmed directly (N)" heading (shard "", quantity = N): the targets that are one farmed row. */
  | "group";

export interface TreeRow {
  /**
   * "r", "r-0", "r-0-1" (input index per level, like today's node ids); a loop adds "-s<n>" (its steps), "-in" (the
   * entry input), "-f" (fodder) and "-c<n>" (fodder inputs); a demand made two ways adds "~1" for its second way.
   */
  id: string;
  depth: number;
  shard: string;
  quantity: number;
  kind: TreeRowKind;
  recipe: Recipe | null;
  /** The equation's terms ("= 45x Glacite Walker + 18x Alligator"); loop steps: one fusion's amounts. */
  inputs: TreeInput[];
  /** Fusions (cycle: runs); 0 on leaves. */
  crafts: number;
  hasChildren: boolean;
  /** Ancestors' ids, outermost first. */
  ancestors: string[];
  /** Taken from the inventory: all of an inventory row; part of a split row (with `crafted` the rest). */
  fromInventory?: number;
  /** Split rows: the part made (fused, farmed or bought) here. */
  crafted?: number;
  /** Pure Reptile procs this fusion needs (only when > 0). */
  reptileProcs?: number;
  /** cycleStep rows: the step's number (1 = the loop's entry). */
  step?: number;
  /** All targets: the target whose tree the row is in (its ids are prefixed "<target>:"). */
  target?: string;
}

type Node = Exclude<InventoryRecipeTree, InventoryRecipeTree[]>;
type Made = Exclude<Node, InventoryTreeNode>;

/** A tree's single nodes, an array (a demand split several ways) flattened. */
export const partsOf = (tree: InventoryRecipeTree, into: Node[] = []): Node[] => {
  if (Array.isArray(tree)) tree.forEach((part) => partsOf(part, into));
  else into.push(tree);
  return into;
};

/** The shard a (possibly split) demand is for. */
export const shardOf = (tree: InventoryRecipeTree): string => partsOf(tree)[0]?.shard ?? "";

/** How many shards a (possibly split) demand asks for. */
export const totalOf = (tree: InventoryRecipeTree): number => partsOf(tree).reduce((sum, part) => sum + part.quantity, 0);

const isReptileFamily = (shard: Shard | undefined) => !!shard?.family?.toLowerCase().includes("reptile");

const isReptileRecipe = (recipe: Recipe, data: Data) =>
  recipe.isReptile || isReptileFamily(data.shards[recipe.inputs[0]]) || isReptileFamily(data.shards[recipe.inputs[1]]);

/**
 * The Pure Reptile procs a fusion needs (today's tree badge, components/tree/treeHelpers `getCrocodileProcs`), or null when
 * Crocodile can't double anything here. A loop with a reptile step needs half its quantity.
 */
export const crocodileProcs = (node: Made, data: Data): number | null => {
  if (node.method === "cycle") return node.steps.some((step) => isReptileRecipe(step.recipe, data)) ? Math.ceil(node.quantity / 2) : null;
  if (node.method !== "recipe" || !isReptileRecipe(node.recipe, data)) return null;
  const [first, second] = node.recipe.inputs.map((id) => data.shards[id]);
  let reptileInput = 0;
  let fuse = 0;
  // A split input (part owned, part made) counts in full: today's renderer counted it as 0, which overstated the procs.
  if (isReptileFamily(first)) {
    reptileInput = totalOf(node.inputs[0]);
    fuse = first.fuse_amount;
  } else if (isReptileFamily(second)) {
    reptileInput = totalOf(node.inputs[1]);
    fuse = second.fuse_amount;
  }
  return Math.ceil(node.quantity / node.recipe.outputQuantity - reptileInput / fuse);
};

/** What makes a loop's shard inside the loop (today's "Show alternatives" on a cycle). */
export const loopRecipe = (node: CycleTreeNode<InventoryRecipeTree>): Recipe | null =>
  node.steps.find((step) => step.outputShard === node.shard)?.recipe ?? node.steps[0]?.recipe ?? null;

/** A loop step's output per fusion: reptile steps make `multiplier` times as many (today's CycleNode). */
const stepOutput = (recipe: Recipe, multiplier: number) => (recipe.isReptile ? recipe.outputQuantity * multiplier : recipe.outputQuantity);

/**
 * The tree as flat rows, depth first. `rootQuantity` is what the root shows (the shards produced, floored, as today's
 * top-level node); a split demand is one row with its inventory part ("30 from inventory · 20 crafted"), plus a row per
 * further way it is made (the plan's second segment).
 */
export const flattenTree = (tree: InventoryRecipeTree, rootQuantity: number, data: Data): TreeRow[] => {
  const rows: TreeRow[] = [];
  const fuse = (shard: string) => data.shards[shard]?.fuse_amount ?? 1;

  const walk = (tree: InventoryRecipeTree, id: string, depth: number, ancestors: string[]) => {
    const parts = partsOf(tree);
    if (parts.length === 0) return;
    const fromInventory = parts.reduce((sum, part) => sum + (part.method === "inventory" ? part.quantity : 0), 0);
    const made = parts.filter((part): part is Made => part.method !== "inventory");
    const shard = parts[0].shard;
    if (made.length === 0) {
      rows.push({
        id,
        depth,
        shard,
        quantity: fromInventory,
        kind: "inventory",
        recipe: null,
        inputs: [],
        crafts: 0,
        hasChildren: false,
        ancestors,
        fromInventory,
      });
      return;
    }
    made.forEach((node, index) => {
      const rowId = index === 0 ? id : `${id}~${index}`;
      const own = index === 0 && depth === 0 && made.length === 1 ? rootQuantity : node.quantity + (index === 0 ? fromInventory : 0);
      const split = index === 0 && fromInventory > 0 ? { fromInventory, crafted: Math.max(0, own - fromInventory) } : {};
      madeRow(node, rowId, depth, ancestors, own, split);
    });
  };

  const madeRow = (node: Made, id: string, depth: number, ancestors: string[], quantity: number, split: Pick<TreeRow, "fromInventory" | "crafted">) => {
    const base = { id, depth, shard: node.shard, quantity, ancestors, ...split };
    if (node.method === "direct") {
      rows.push({ ...base, kind: "direct", recipe: null, inputs: [], crafts: 0, hasChildren: false });
      return;
    }
    const procs = crocodileProcs(node, data);
    const reptile = procs !== null && procs > 0 ? { reptileProcs: procs } : {};
    const inside = [...ancestors, id];
    if (node.method === "recipe") {
      rows.push({
        ...base,
        kind: "recipe",
        recipe: node.recipe,
        inputs: node.inputs.map((input) => ({ shard: shardOf(input), quantity: totalOf(input) })),
        crafts: node.craftsNeeded ?? 1,
        hasChildren: true,
        ...reptile,
      });
      node.inputs.forEach((input, index) => walk(input, `${id}-${index}`, depth + 1, inside));
      return;
    }
    // A recipe loop (only reachable through overrides): the head, its steps last first (step 1 holds the entry input's
    // subtree), then the fodder every run consumes.
    rows.push({ ...base, kind: "cycle", recipe: loopRecipe(node), inputs: [], crafts: node.craftsNeeded, hasChildren: true, ...reptile });
    node.steps
      .map((step, index) => ({ step, number: index + 1 }))
      .reverse()
      .forEach(({ step, number }) => {
        const stepId = `${id}-s${number}`;
        rows.push({
          id: stepId,
          depth: depth + 1,
          shard: step.outputShard,
          quantity: stepOutput(step.recipe, node.multiplier),
          kind: "cycleStep",
          recipe: step.recipe,
          inputs: step.recipe.inputs.map((input) => ({ shard: input, quantity: fuse(input) })),
          crafts: node.craftsNeeded,
          hasChildren: number === 1,
          ancestors: inside,
          step: number,
        });
        if (number === 1) walk(node.inputRecipe, `${id}-in`, depth + 2, [...inside, stepId]);
      });
    if (node.cycleInputs.length > 0) {
      const fodderId = `${id}-f`;
      rows.push({
        id: fodderId,
        depth: depth + 1,
        shard: node.shard,
        quantity: 0,
        kind: "fodder",
        recipe: null,
        inputs: [],
        crafts: 0,
        hasChildren: true,
        ancestors: inside,
      });
      node.cycleInputs.forEach((input, index) => walk(input, `${id}-c${index}`, depth + 2, [...inside, fodderId]));
    }
  };

  walk(tree, "r", 0, []);
  return rows;
};

/** Rows that open the inspector (a loop's steps and its fodder heading only fold). */
export const opensInspector = (row: TreeRow): boolean => row.kind === "recipe" || row.kind === "direct" || row.kind === "inventory" || row.kind === "cycle";

/** Rows that are made here (fused or farmed / bought): they have other ways. */
export const isMade = (row: TreeRow): boolean => row.kind === "recipe" || row.kind === "direct" || row.kind === "cycle";

/**
 * The collapsed rows that still apply to `rows`: collapsing remembers the row's shard too, so a recalculation that moves
 * another shard into that place (a pin, another target) shows it open.
 */
export const collapsedIn = (rows: readonly TreeRow[], collapsed: ReadonlyMap<string, string>): Set<string> =>
  new Set(collapsed.size === 0 ? [] : rows.filter((row) => row.hasChildren && collapsed.get(row.id) === row.shard).map((row) => row.id));

/** The rows a reader sees: every row whose ancestors are all open. */
export const visibleRows = (rows: readonly TreeRow[], collapsed: ReadonlySet<string>): TreeRow[] =>
  collapsed.size === 0 ? [...rows] : rows.filter((row) => !row.ancestors.some((id) => collapsed.has(id)));

/** "Collapse All": every row with children below the root (the target's own row stays open, its inputs show). */
export const collapseAllOf = (rows: readonly TreeRow[]): Map<string, string> =>
  new Map(rows.filter((row) => row.hasChildren && row.depth > 0).map((row) => [row.id, row.shard]));

/** One entry per shard made in the tree (its first made row) and what makes it now: the shards whose other ways get priced. */
export const pricedShards = (rows: readonly TreeRow[]): { shard: string; recipe: Recipe | null }[] => {
  const seen = new Map<string, Recipe | null>();
  for (const row of rows) {
    if (!isMade(row) || seen.has(row.shard)) continue;
    seen.set(row.shard, row.kind === "direct" ? null : row.recipe);
  }
  return [...seen].map(([shard, recipe]) => ({ shard, recipe }));
};

/** What the plan does with one shard (the inspector's header): how many, fusions, from the inventory. */
export const usageOf = (rows: readonly TreeRow[], shard: string): { quantity: number; crafts: number; fromInventory: number } => {
  let quantity = 0;
  let crafts = 0;
  let fromInventory = 0;
  for (const row of rows) {
    if (row.shard !== shard || row.kind === "cycleStep" || row.kind === "fodder" || row.kind === "group") continue;
    quantity += row.quantity;
    if (row.kind === "recipe" || row.kind === "cycle") crafts += row.crafts;
    fromInventory += row.fromInventory ?? 0;
  }
  return { quantity, crafts, fromInventory };
};

/** The first row of a shard that opens the inspector (the roving stop after a selection from elsewhere). */
export const firstRowOf = (rows: readonly TreeRow[], shard: string): TreeRow | undefined => rows.find((row) => row.shard === shard && opensInspector(row));
