import { gunzipSync } from "node:zlib";

/**
 * Test helper: a line-by-line port of how SkyOcean (meowdding/SkyOcean @ 52d6a68) turns a pasted
 * "<SkyOceanRecipe>(V2):" string into its craft helper display:
 *  - CraftHelperCommand "recipe skyshards": base64 → gunzip → SkyShardsMethod JSON;
 *  - SkyShardsTreeResolver: the root becomes the tree, a "recipe" element a recipe node
 *    (requiredAmount = quantity), any other element (direct, cycle) a leaf with its quantity;
 *  - CraftHelperParentNode.addChild: append, then stable sort by totalChildren;
 *  - RecipeView.evaluateNode / CraftHelperContext.toState: children in reverse order, depth first;
 *    each node is credited floor(required × parentTotal / parentRequired) "through parents"
 *    (32-bit float, like Kotlin), then takes what is still missing from the shared item tracker
 *    (the Hunting Box, among other sources).
 */

export interface SkyOceanElement {
  shard: string;
  method: "direct" | "recipe" | "cycle";
  quantity: number;
  inputs?: SkyOceanElement[];
}

export const decodeSkyOcean = (exported: string): SkyOceanElement => {
  const [prefix, suffix] = exported.split(":");
  if (!prefix.toLowerCase().startsWith("<skyoceanrecipe>(v") || suffix === undefined) throw new Error("not a SkyOcean string");
  return JSON.parse(gunzipSync(Buffer.from(suffix.trim(), "base64")).toString("utf8")) as SkyOceanElement;
};

interface Node {
  shard: string;
  quantity: number;
  isRecipe: boolean;
  nodes: Node[];
  totalChildren: number;
}

const resolve = (root: SkyOceanElement): Node => {
  const make = (element: SkyOceanElement, isRoot: boolean): Node => ({
    shard: element.shard.toLowerCase(),
    quantity: element.quantity,
    isRecipe: !isRoot && element.method === "recipe",
    nodes: [],
    totalChildren: 0,
  });
  const recalculate = (node: Node, isRoot: boolean) => {
    // CraftHelperTree keeps the interface default (no-op): its totalChildren stays 0.
    if (!isRoot) node.totalChildren = node.nodes.length + node.nodes.reduce((sum, child) => sum + child.totalChildren, 0);
  };
  const tree = make(root, true);
  // visitElements(parent, visitor): only recipe elements visit their inputs.
  const visit = (parent: Node, parentIsRoot: boolean, element: SkyOceanElement) => {
    const node = make(element, false);
    parent.nodes.push(node);
    parent.nodes = parent.nodes
      .map((n, i) => [n, i] as const)
      .sort((a, b) => a[0].totalChildren - b[0].totalChildren || a[1] - b[1])
      .map(([n]) => n);
    recalculate(parent, parentIsRoot);
    if (element.method === "recipe") for (const input of element.inputs ?? []) visit(node, false, input);
  };
  if (root.method === "recipe") for (const input of root.inputs ?? []) visit(tree, true, input);
  return tree;
};

export interface Line {
  depth: number;
  shard: string;
  /** What SkyOcean shows as needed at this line (getMax - amountThroughParents). */
  required: number;
  /** Taken from the item tracker (Hunting Box). */
  taken: number;
  throughParents: number;
  isRecipe: boolean;
  hasChildren: boolean;
}

/** Evaluates the pasted tree against `box` (shard id → owned), returning the display lines in tree order. */
export const simulateSkyOcean = (exported: string, box: ReadonlyMap<string, number>, { noRootItems = false } = {}): Line[] => {
  const tree = resolve(decodeSkyOcean(exported));
  const tracker = new Map([...box].map(([id, n]) => [id.toLowerCase(), n]));
  const take = (shard: string, amount: number) => {
    if (amount <= 0) return 0;
    const have = tracker.get(shard) ?? 0;
    const taken = Math.min(have, amount);
    tracker.set(shard, have - taken);
    return taken;
  };

  interface State {
    required: number;
    taken: number;
    throughParents: number;
    total: number;
    getRequired: number;
  }
  const lines: Line[] = [];
  const evaluate = (node: Node, parent: State | null, depth: number, isRoot: boolean): Line => {
    const getRequired = node.quantity;
    let throughParents = 0;
    if (parent) {
      const ratio = Math.fround(parent.total / Math.fround(parent.getRequired));
      throughParents = Math.min(Math.max(Math.floor(Math.fround(getRequired * ratio)), 0), getRequired);
    }
    const taken = isRoot && noRootItems ? 0 : take(node.shard, getRequired - throughParents);
    const state: State = { required: getRequired - throughParents, taken, throughParents, total: taken + throughParents, getRequired };
    const line: Line = {
      depth,
      shard: node.shard,
      required: state.required,
      taken,
      throughParents,
      isRecipe: node.isRecipe || isRoot,
      hasChildren: node.nodes.length > 0,
    };
    const children: Line[][] = [];
    for (const child of [...node.nodes].reverse()) {
      const before = lines.length;
      evaluate(child, state, depth + 1, false);
      children.push(lines.splice(before));
    }
    // Display order: childStates in evaluation order (reversed nodes).
    lines.push(line, ...children.flat());
    return line;
  };
  evaluate(tree, null, 0, true);
  return lines;
};

/** Per shard: what the player still has to farm or buy at the leaves (required − taken), as SkyOcean shows it. */
export const leafShortfall = (lines: Line[]): Map<string, number> => {
  const totals = new Map<string, number>();
  for (const line of lines) {
    if (line.hasChildren) continue;
    const missing = Math.max(0, line.required - line.taken);
    if (missing > 0) totals.set(line.shard, (totals.get(line.shard) ?? 0) + missing);
  }
  return totals;
};

/** Per shard: fusions' worth SkyOcean says are still to craft at recipe lines (required − taken). */
export const craftShortfall = (lines: Line[]): Map<string, number> => {
  const totals = new Map<string, number>();
  for (const line of lines) {
    if (!line.hasChildren) continue;
    const missing = Math.max(0, line.required - line.taken);
    if (missing > 0) totals.set(line.shard, (totals.get(line.shard) ?? 0) + missing);
  }
  return totals;
};
