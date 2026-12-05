import {
  calculateMultipliers,
  computeCycleQuantities,
  craftsForQuantity,
  getDirectCost,
  getEffectiveOutputQuantity,
  snapToInteger,
} from "../../services/fusionMath";
import { buildRecipeTree } from "../../services/recipeTree";
import type { Recipe, RecipeTree } from "../../types/types";
import { compareIds, LedgerBuilder } from "./ledger";
import { largestRemainder } from "./split";
import {
  DEFAULT_POLICY,
  type CycleInfo,
  type InventoryPolicy,
  type Plan,
  type PlanContext,
  type PlanNode,
  type PlanTotals,
  type Regime,
  type ShardId,
  type Target,
} from "./types";

/**
 * Stage A of the Plan model (calculator-audit §2.6): aggregated demand over every target,
 * one shared inventory ledger, the standard calculator's recipe choices.
 *
 * 1. Order every node reachable from the targets so each consumer comes before its inputs.
 * 2. Walk that order once. A node's demand is complete when it is reached (all its
 *    consumers are done): take what the ledger can give, then farm the rest (direct), or
 *    craft it (`craftsForQuantity`, rounded once on the aggregated net demand), or run
 *    the loop (`computeCycleQuantities`), and add the inputs' demand.
 *
 * For fixed recipe choices this is exact: a shard has one node, so there is no choice
 * left about where an owned unit goes, and nothing is counted twice across targets.
 * With nothing owned it is the standard tree, except that an intermediate crafted in
 * several branches is rounded up once instead of once per branch.
 */
export const planTargets = (
  ctx: PlanContext,
  targets: readonly Target[],
  inventory: ReadonlyMap<ShardId, number>,
  policy: Partial<InventoryPolicy> = {},
): Plan => {
  const { disabled, countOwnedTargets } = { ...DEFAULT_POLICY, ...policy };
  const { data, params } = ctx;
  const { crocodileMultiplier, craftPenalty } = calculateMultipliers(params);
  const targetCount = targets.length;
  const zeros = () => new Array<number>(targetCount).fill(0);
  const templates = templatesFor(ctx);

  const planned = targets.map((target) => Boolean(data.shards[target.shard]) && target.quantity > 0);

  // 1. Topological order: reverse DFS post-order over inputs in recipe order, targets in the order given.
  const postOrder: string[] = [];
  const seen = new Set<string>();
  const visit = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    for (const child of templates.get(key).inputs) visit(child);
    postOrder.push(key);
  };
  targets.forEach((target, t) => {
    if (planned[t]) visit(target.shard);
  });

  // 2. Demand, total and per target. `ownDemand` is the part that is a target's own request.
  const demand = new Map<string, number>();
  const demandBy = new Map<string, number[]>();
  const ownDemand = new Map<string, number[]>();
  const addDemand = (key: string, perTarget: readonly number[], own = false) => {
    let shares = demandBy.get(key);
    if (!shares) demandBy.set(key, (shares = zeros()));
    for (let t = 0; t < targetCount; t++) shares[t] += perTarget[t];
    demand.set(key, (demand.get(key) ?? 0) + perTarget.reduce((sum, quantity) => sum + quantity, 0));
    if (own) {
      let mine = ownDemand.get(key);
      if (!mine) ownDemand.set(key, (mine = zeros()));
      for (let t = 0; t < targetCount; t++) mine[t] += perTarget[t];
    }
  };
  targets.forEach((target, t) => {
    if (!planned[t]) return;
    const request = zeros();
    request[t] = target.quantity;
    addDemand(target.shard, request, true);
  });

  const ledger = new LedgerBuilder(inventory, disabled);
  const nodes = new Map<string, PlanNode>();
  const order: string[] = [];

  for (const key of postOrder.reverse()) {
    const total = demand.get(key) ?? 0;
    if (total <= 0) continue;
    const template = templates.get(key);
    const { shard, regime, method, recipe, cycle } = template;
    const byTarget = demandBy.get(key)!;
    const own = ownDemand.get(key) ?? zeros();
    const multiplier = regime === "entry" ? 1 : crocodileMultiplier;

    // How many crafts (laps for a loop) a net demand needs; the inputs scale with it.
    const loop = (net: number) => (net > 0 && cycle ? computeCycleQuantities(shard, cycle.steps, net, data, crocodileMultiplier) : null);
    const craftsFor = (net: number): number => {
      if (method === "recipe") return craftsForQuantity(net, getEffectiveOutputQuantity(recipe!, multiplier));
      if (method === "cycle") return loop(net)?.roundedCrafts ?? 0;
      return 0;
    };

    // Inventory: everything the ledger has, except units that would save nothing (crafts
    // round up, so the last few owned units can leave the crafts unchanged).
    const ownTotal = own.reduce((sum, quantity) => sum + quantity, 0);
    const usable = countOwnedTargets ? total : total - ownTotal;
    const maxTake = Math.max(0, Math.min(ledger.available(shard), usable));
    const take = method === "direct" ? maxTake : smallestTakeWithSameCrafts(craftsFor, total, maxTake);
    ledger.take(shard, take);
    const net = total - take;

    let crafts = 0;
    let farmed = 0;
    let produced = take;
    let inputs: PlanNode["inputs"] = [];
    if (method === "direct") {
      farmed = net;
      produced += net;
    } else if (method === "recipe") {
      const outputPerCraft = getEffectiveOutputQuantity(recipe!, multiplier);
      crafts = craftsFor(net);
      produced += snapToInteger(crafts * outputPerCraft);
      inputs = recipe!.inputs.map((input) => ({ key: keyOf(input, regime), shard: input, quantity: crafts * data.shards[input].fuse_amount }));
    } else {
      const lapQuantities = loop(net);
      crafts = lapQuantities?.roundedCrafts ?? 0;
      // What the standard path reports as produced for a loop target: crafts of its own step.
      const outputPerCraft = getEffectiveOutputQuantity(recipe!, crocodileMultiplier);
      produced += net > 0 ? snapToInteger(craftsForQuantity(net, outputPerCraft) * outputPerCraft) : 0;
      inputs = [
        { key: keyOf(cycle!.entry.shard, "entry"), shard: cycle!.entry.shard, quantity: net > 0 ? cycle!.entry.quantity : 0 },
        ...cycle!.inputs.map((input) => ({ key: keyOf(input, "cycle"), shard: input, quantity: lapQuantities?.quantityForInput(input) ?? 0 })),
      ];
    }

    // Per-target shares: inventory by usable demand, then crafts and farming by what is left.
    const fromInventoryBy = largestRemainder(
      take,
      byTarget.map((quantity, t) => (countOwnedTargets ? quantity : quantity - own[t])),
    );
    const netBy = byTarget.map((quantity, t) => quantity - fromInventoryBy[t]);
    const craftsBy = largestRemainder(crafts, netBy);
    const farmedBy = largestRemainder(farmed, netBy);
    const inputsBy = inputs.map(({ quantity }, i) =>
      method === "recipe" ? craftsBy.map((targetCrafts) => targetCrafts * data.shards[recipe!.inputs[i]].fuse_amount) : largestRemainder(quantity, craftsBy),
    );
    inputs.forEach(({ key: inputKey }, i) => addDemand(inputKey, inputsBy[i]));

    nodes.set(key, {
      key,
      shard,
      regime,
      method,
      recipe,
      ...(cycle ? { cycle } : {}),
      demand: total,
      fromInventory: take,
      farmed,
      crafts,
      produced,
      inputs,
      byTarget: { demand: [...byTarget], fromInventory: fromInventoryBy, farmed: farmedBy, crafts: craftsBy, inputs: inputsBy },
    });
    order.push(key);
  }

  // 3. Totals, per target and overall, from the integer shares (so they add up exactly).
  const totalsFor = (pick: (shares: number[]) => number, producedShare: number): PlanTotals => {
    const farmedByShard = new Map<ShardId, number>();
    const usedByShard = new Map<ShardId, number>();
    let crafts = 0;
    for (const key of order) {
      const node = nodes.get(key)!;
      const farmed = pick(node.byTarget.farmed);
      const used = pick(node.byTarget.fromInventory);
      if (farmed > 0) farmedByShard.set(node.shard, (farmedByShard.get(node.shard) ?? 0) + farmed);
      if (used > 0) usedByShard.set(node.shard, (usedByShard.get(node.shard) ?? 0) + used);
      crafts += pick(node.byTarget.crafts);
    }
    const farmed = sortedMap(farmedByShard);
    let cost = 0;
    for (const [shard, quantity] of farmed) cost += getDirectCost(data.shards[shard], params.rateAsCoinValue) * quantity;
    const craftCost = crafts * craftPenalty;
    return { cost: cost + craftCost, craftCost, crafts, produced: producedShare, farmed, usedFromInventory: sortedMap(usedByShard) };
  };

  const producedFor = (t: number): number => {
    const root = planned[t] ? nodes.get(targets[t].shard) : undefined;
    if (!root) return 0;
    // A target's share of what its node yields; the whole of it when nothing else needs that shard.
    return targets[t].quantity === root.demand ? root.produced : (targets[t].quantity * root.produced) / root.demand;
  };
  const perTarget = targets.map((_, t) => totalsFor((shares) => shares[t], producedFor(t)));
  const produced = perTarget.reduce((sum, totals) => sum + totals.produced, 0);
  const totals = totalsFor((shares) => shares.reduce((sum, share) => sum + share, 0), produced);

  return { targets, order, nodes, totals: { ...totals, leftover: ledger.leftover() }, perTarget, stage: "substitution" };
};

/**
 * The smallest take that still needs only as many crafts as taking `maxTake`: owned
 * units beyond it would be fused away for nothing (the crafted output covers them).
 */
const smallestTakeWithSameCrafts = (craftsFor: (net: number) => number, demand: number, maxTake: number): number => {
  if (maxTake <= 0) return 0;
  const crafts = craftsFor(demand - maxTake);
  let low = 0;
  let high = maxTake;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (craftsFor(demand - middle) <= crafts) high = middle;
    else low = middle + 1;
  }
  return low;
};

const sortedMap = (map: Map<ShardId, number>): Map<ShardId, number> => new Map([...map].sort(([a], [b]) => compareIds(a, b)));

export const keyOf = (shard: ShardId, regime: Regime): string => (regime === "main" ? shard : `${shard}@${regime}`);

/* ── Node templates: how each node is made, independent of quantities ──────────────── */

interface NodeTemplate {
  shard: ShardId;
  regime: Regime;
  method: PlanNode["method"];
  recipe: Recipe | null;
  cycle?: CycleInfo;
  /** Input keys, in the order the standard tree lists them. */
  inputs: string[];
}

interface Templates {
  get(key: string): NodeTemplate;
}

/**
 * Templates are memoised per context. Loops are read off the standard tree builder
 * itself (`buildRecipeTree` on a loop member), so the entry member, its no-Crocodile
 * subtree and the external inputs are exactly the ones the standard path uses.
 */
const templateCache = new WeakMap<PlanContext, Templates>();

const templatesFor = (ctx: PlanContext): Templates => {
  const cached = templateCache.get(ctx);
  if (cached) return cached;

  const byKey = new Map<string, NodeTemplate>();
  /** The no-Crocodile choices, as seen in the loop subtrees the standard builder made. */
  const loopChoices = new Map<ShardId, Recipe | null>();
  const recordLoopChoices = (tree: RecipeTree) => {
    if (tree.method === "cycle") throw new Error(`plan: nested recipe loop at ${tree.shard}`);
    loopChoices.set(tree.shard, tree.method === "recipe" ? tree.recipe : null);
    if (tree.method === "recipe") tree.inputs.forEach(recordLoopChoices);
  };

  const build = (key: string): NodeTemplate => {
    const [shard, regimeName] = key.split("@");
    const regime: Regime = (regimeName as Regime | undefined) ?? "main";

    if (regime === "main" && ctx.cycleNodes.some((members) => members.includes(shard))) {
      const tree = buildRecipeTree(ctx.data, shard, ctx.choices, ctx.cycleNodes, ctx.params);
      if (tree.method !== "cycle") throw new Error(`plan: expected a loop node for ${shard}`);
      recordLoopChoices(tree.inputRecipe);
      tree.cycleInputs.forEach(recordLoopChoices);
      const cycle: CycleInfo = {
        steps: tree.steps,
        entry: { shard: tree.inputRecipe.shard, quantity: tree.inputRecipe.quantity },
        inputs: tree.cycleInputs.map((input) => input.shard),
      };
      const recipe = tree.steps.find((step) => step.outputShard === shard)!.recipe;
      return {
        shard,
        regime,
        method: "cycle",
        recipe,
        cycle,
        inputs: [keyOf(cycle.entry.shard, "entry"), ...cycle.inputs.map((input) => keyOf(input, "cycle"))],
      };
    }

    const recipe = regime === "main" ? (ctx.choices.get(shard)?.recipe ?? null) : (loopChoices.get(shard) ?? null);
    if (!recipe) return { shard, regime, method: "direct", recipe: null, inputs: [] };
    return { shard, regime, method: "recipe", recipe, inputs: recipe.inputs.map((input) => keyOf(input, regime)) };
  };

  const templates: Templates = {
    get(key) {
      let template = byKey.get(key);
      if (!template) byKey.set(key, (template = build(key)));
      return template;
    },
  };
  templateCache.set(ctx, templates);
  return templates;
};
