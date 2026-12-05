import {
  calculateMultipliers,
  computeCycleQuantities,
  craftsForQuantity,
  getDirectCost,
  getEffectiveOutputQuantity,
  snapToInteger,
} from "../../services/fusionMath";
import { compareIds, LedgerBuilder } from "./ledger";
import { largestRemainder } from "./split";
import { directTemplate, shardOfKey, type NodeTemplate } from "./templates";
import type { InventoryPolicy, Plan, PlanContext, PlanNode, PlanSegment, PlanStage, PlanTotals, ShardId, Target } from "./types";

/** How one node is planned. */
export interface Rule {
  /** Owned units of the node's shard may be taken. */
  takeInventory: boolean;
  /** How whatever isn't taken is made. */
  primary: NodeTemplate;
  /** Stage B: the inventory is this shard's cheapest source, so it is only cheap up to what is owned. */
  inventoryPriced?: boolean;
  /** Stage B, owned shard: `primary` is the standard way, for when ownership runs out; its inputs may be dropped (to farming) if they close a loop with the re-priced choices. */
  primaryIsFallback?: boolean;
  /** Stage B: inputs of `primary` that are only cheap thanks to owned shards (re-priced below their standard cost): cheap up to their capacity. */
  cheapInputs?: string[];
  /** Stage B: `primary` is a recipe the standard choices don't use; past its cheap inputs' capacity, `fallback` makes the rest. */
  fallback?: NodeTemplate;
}

export type RuleFor = (key: string) => Rule;

export interface Allocation {
  plan: Plan;
  /** Owned shards that ran out: how many more were wanted from the inventory than it had. */
  shortfall: Map<ShardId, number>;
}

/**
 * One walk of the plan: order every node reachable from the targets so each consumer
 * comes before its inputs, then visit each node once its demand is complete (all its
 * consumers are done): take what the rule allows from the shared ledger, then make the
 * rest by the rule's segments (farm, craft with `craftsForQuantity` rounded once on the
 * aggregated net demand, or run a loop with `computeCycleQuantities`), adding the
 * inputs' demand. Every total is split into whole per-target shares (largest remainder).
 */
export const allocate = (
  ctx: PlanContext,
  targets: readonly Target[],
  inventory: ReadonlyMap<ShardId, number>,
  policy: InventoryPolicy,
  keepValue: (shard: ShardId) => number,
  ruleFor: RuleFor,
  stage: PlanStage,
): Allocation => {
  const { data, params } = ctx;
  const { crocodileMultiplier, craftPenalty } = calculateMultipliers(params);
  const targetCount = targets.length;
  const zeros = () => new Array<number>(targetCount).fill(0);
  const planned = targets.map((target) => Boolean(data.shards[target.shard]) && target.quantity > 0);
  // Walked from the targets in id order, so the totals don't depend on the order they were picked in.
  const roots = [...new Set(targets.filter((_, t) => planned[t]).map((target) => target.shard))].sort(compareIds);

  const dropped = new Set<string>();
  const rules = new Map<string, Rule>();
  const rule = (key: string): Rule => {
    let found = rules.get(key);
    if (!found) {
      const base = ruleFor(key);
      found = !dropped.has(key)
        ? base
        : base.primaryIsFallback
          ? { takeInventory: base.takeInventory, inventoryPriced: base.inventoryPriced, primary: directTemplate(base.primary.shard, base.primary.regime) }
          : { takeInventory: base.takeInventory, primary: base.primary, cheapInputs: base.cheapInputs };
      rules.set(key, found);
    }
    return found;
  };
  let order: string[];
  for (;;) {
    const result = topologicalOrder(roots, rule);
    if (Array.isArray(result)) {
      order = result;
      break;
    }
    dropped.add(result.drop);
    rules.delete(result.drop);
  }

  // Demand, total and per target. `ownDemand` is the part that is a target's own request.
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

  const ledger = new LedgerBuilder(inventory, policy.disabled);
  const shortfall = new Map<ShardId, number>();
  const shortOf = (shard: ShardId, units: number) => {
    if (units > 0) shortfall.set(shard, (shortfall.get(shard) ?? 0) + units);
  };
  const nodes = new Map<string, PlanNode>();
  const kept: string[] = [];
  const fuse = (shard: ShardId) => data.shards[shard].fuse_amount;
  const multiplierOf = (template: NodeTemplate) => (template.regime === "entry" ? 1 : crocodileMultiplier);

  /** Crafts (laps for a loop) a net quantity needs by `template`; 0 for farming. */
  const craftsFor = (template: NodeTemplate, net: number): number => {
    if (net <= 0) return 0;
    if (template.method === "recipe") return craftsForQuantity(net, getEffectiveOutputQuantity(template.recipe!, multiplierOf(template)));
    if (template.method === "cycle") {
      return computeCycleQuantities(template.shard, template.cycle!.steps, Math.ceil(snapToInteger(net)), data, crocodileMultiplier)?.roundedCrafts ?? 0;
    }
    return 0;
  };

  /** A segment making `quantity` (whole or fractional) by `template`: `crafts` crafts (by default, as many as it needs). */
  const segment = (template: NodeTemplate, quantity: number, reason: PlanSegment["reason"], crafts = craftsFor(template, quantity)): PlanSegment => {
    const base = { method: template.method, recipe: template.recipe, reason, byTarget: { farmed: [], crafts: [], inputs: [] } };
    if (template.method === "direct") {
      const farmed = Math.ceil(snapToInteger(quantity));
      return { ...base, farmed, crafts: 0, produced: farmed, inputs: [] };
    }
    if (template.method === "recipe") {
      const outputPerCraft = getEffectiveOutputQuantity(template.recipe!, multiplierOf(template));
      return {
        ...base,
        farmed: 0,
        crafts,
        produced: snapToInteger(crafts * outputPerCraft),
        inputs: template.inputs.map((key) => ({ key, shard: shardOfKey(key), quantity: crafts * fuse(shardOfKey(key)) })),
      };
    }
    const cycle = template.cycle!;
    const whole = Math.ceil(snapToInteger(quantity));
    const laps = whole > 0 ? computeCycleQuantities(template.shard, cycle.steps, whole, data, crocodileMultiplier) : null;
    // What the standard path reports as produced for a loop target: crafts of its own step.
    const outputPerCraft = getEffectiveOutputQuantity(template.recipe!, crocodileMultiplier);
    return {
      ...base,
      cycle,
      farmed: 0,
      crafts: laps?.roundedCrafts ?? 0,
      produced: whole > 0 ? snapToInteger(craftsForQuantity(whole, outputPerCraft) * outputPerCraft) : 0,
      inputs: template.inputs.map((key, i) => ({
        key,
        shard: shardOfKey(key),
        quantity: i === 0 ? (whole > 0 ? cycle.entry.quantity : 0) : (laps?.quantityForInput(shardOfKey(key)) ?? 0),
      })),
    };
  };

  /** Uses of each input key in one craft of `template` (a recipe may fuse the same shard twice). */
  const usesPerCraft = (template: NodeTemplate) => {
    const uses = new Map<string, number>();
    for (const input of template.inputs) uses.set(input, (uses.get(input) ?? 0) + 1);
    return uses;
  };

  /**
   * How many units of a node can still be had at its re-priced (cheap) cost: an owned
   * shard's inventory; a shard crafted from cheap inputs, what their capacity makes.
   * Measured once per walk, when first asked.
   */
  const capacities = new Map<string, number>();
  const capacity = (key: string): number => {
    const known = capacities.get(key);
    if (known !== undefined) return known;
    const { takeInventory, primary, inventoryPriced, cheapInputs } = rule(key);
    let units = Infinity;
    if (takeInventory && inventoryPriced) units = ledger.available(primary.shard);
    else if (primary.method === "recipe" && cheapInputs && cheapInputs.length > 0) {
      const uses = usesPerCraft(primary);
      const outputPerCraft = getEffectiveOutputQuantity(primary.recipe!, multiplierOf(primary));
      for (const input of cheapInputs) {
        units = Math.min(units, Math.floor(snapToInteger(capacity(input) / (fuse(shardOfKey(input)) * (uses.get(input) ?? 1)))) * outputPerCraft);
      }
    }
    capacities.set(key, units);
    return units;
  };

  for (const key of order) {
    const total = demand.get(key) ?? 0;
    if (total <= 0) continue;
    const { takeInventory, primary, cheapInputs, fallback } = rule(key);
    const { shard, regime } = primary;
    const byTarget = demandBy.get(key)!;
    const own = ownDemand.get(key) ?? zeros();

    // Inventory: what the ledger has, except units that would save nothing (crafts
    // round up, so the last few owned units can leave the crafts unchanged).
    const usable = policy.countOwnedTargets ? total : total - own.reduce((sum, quantity) => sum + quantity, 0);
    const available = takeInventory ? ledger.available(shard) : 0;
    const maxTake = Math.max(0, Math.min(available, usable));
    const take = primary.method === "direct" ? maxTake : smallestTakeWithSameCrafts((net) => craftsFor(primary, net), total, maxTake);
    ledger.take(shard, take);
    if (takeInventory) shortOf(shard, usable - available);
    const net = total - take;

    const segments: PlanSegment[] = [];
    if (net > 0 && fallback && cheapInputs && cheapInputs.length > 0 && primary.method === "recipe") {
      // A recipe that owned shards make cheap, for as many crafts as its cheap inputs can
      // still supply (what other consumers already claimed comes off), the standard way for the rest.
      const needed = craftsFor(primary, net);
      let crafts = needed;
      const uses = usesPerCraft(primary);
      for (const input of cheapInputs) {
        const inputShard = shardOfKey(input);
        const left = Math.max(0, capacity(input) - (demand.get(input) ?? 0));
        const supported = Math.floor(snapToInteger(left / (fuse(inputShard) * (uses.get(input) ?? 1))));
        if (supported < needed && rule(input).inventoryPriced) shortOf(inputShard, (needed - supported) * fuse(inputShard) * (uses.get(input) ?? 1));
        crafts = Math.min(crafts, supported);
      }
      if (crafts > 0) segments.push(segment(primary, net, "inventory", crafts));
      const covered = crafts * getEffectiveOutputQuantity(primary.recipe!, multiplierOf(primary));
      const rest = snapToInteger(net - covered);
      if (rest > 0) segments.push(segment(fallback, rest, "default"));
    } else if (net > 0) {
      segments.push(segment(primary, net, "default"));
    }

    // Per-target shares: inventory by usable demand, then each segment by what is left.
    const fromInventoryBy = largestRemainder(
      take,
      byTarget.map((quantity, t) => (policy.countOwnedTargets ? quantity : quantity - own[t])),
    );
    const netBy = byTarget.map((quantity, t) => quantity - fromInventoryBy[t]);
    for (const part of segments) {
      part.byTarget.crafts = largestRemainder(part.crafts, netBy);
      part.byTarget.farmed = largestRemainder(part.farmed, netBy);
      part.byTarget.inputs = part.inputs.map(({ shard: inputShard, quantity }) =>
        part.method === "recipe" ? part.byTarget.crafts.map((crafts) => crafts * fuse(inputShard)) : largestRemainder(quantity, part.byTarget.crafts),
      );
      part.inputs.forEach(({ key: inputKey }, i) => addDemand(inputKey, part.byTarget.inputs[i]));
    }

    nodes.set(key, {
      key,
      shard,
      regime,
      demand: total,
      fromInventory: take,
      farmed: segments.reduce((sum, part) => sum + part.farmed, 0),
      crafts: segments.reduce((sum, part) => sum + part.crafts, 0),
      produced: take + segments.reduce((sum, part) => sum + part.produced, 0),
      segments,
      byTarget: { demand: [...byTarget], fromInventory: fromInventoryBy },
    });
    kept.push(key);
  }

  // Totals, per target and overall, from the integer shares (so they add up exactly).
  const totalsFor = (pick: (shares: number[]) => number, produced: number): PlanTotals => {
    const farmedByShard = new Map<ShardId, number>();
    const usedByShard = new Map<ShardId, number>();
    let crafts = 0;
    for (const key of kept) {
      const node = nodes.get(key)!;
      const used = pick(node.byTarget.fromInventory);
      if (used > 0) usedByShard.set(node.shard, (usedByShard.get(node.shard) ?? 0) + used);
      for (const part of node.segments) {
        const farmed = pick(part.byTarget.farmed);
        if (farmed > 0) farmedByShard.set(node.shard, (farmedByShard.get(node.shard) ?? 0) + farmed);
        crafts += pick(part.byTarget.crafts);
      }
    }
    const farmed = sortedMap(farmedByShard);
    const usedFromInventory = sortedMap(usedByShard);
    let cost = 0;
    for (const [farmedShard, quantity] of farmed) cost += getDirectCost(data.shards[farmedShard], params.rateAsCoinValue) * quantity;
    const craftCost = crafts * craftPenalty;
    let inventoryValue = 0;
    for (const [usedShard, quantity] of usedFromInventory) inventoryValue += keepValue(usedShard) * quantity;
    cost += craftCost;
    return { cost, craftCost, crafts, inventoryValue, objective: cost + inventoryValue, produced, farmed, usedFromInventory };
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

  return {
    plan: { targets, order: kept, nodes, totals: { ...totals, leftover: ledger.leftover() }, perTarget, stage },
    shortfall,
  };
};

/**
 * Consumers-first order of every node reachable from `roots` (reverse DFS post-order over
 * inputs in recipe order, roots in the order given). Following the re-priced choices and
 * the standard ones together can close a loop; then the newest fallback edge on it is
 * reported (`drop`) so the caller can farm that node's fallback instead and retry.
 */
const topologicalOrder = (roots: readonly string[], rule: (key: string) => Rule): string[] | { drop: string } => {
  const postOrder: string[] = [];
  const done = new Set<string>();
  const onPath = new Map<string, number>();
  const path: { key: string; viaFallback: boolean }[] = [];
  let drop: string | null = null;

  const edges = (key: string): { child: string; fallback: boolean }[] => {
    const { primary, primaryIsFallback, fallback } = rule(key);
    return [
      ...primary.inputs.map((child) => ({ child, fallback: Boolean(primaryIsFallback) })),
      ...(fallback?.inputs ?? []).map((child) => ({ child, fallback: true })),
    ];
  };

  const visit = (key: string, viaFallback: boolean): boolean => {
    onPath.set(key, path.length);
    path.push({ key, viaFallback });
    for (const { child, fallback } of edges(key)) {
      if (done.has(child)) continue;
      const at = onPath.get(child);
      if (at !== undefined) {
        if (fallback) drop = key;
        else {
          for (let i = path.length - 1; i > at && drop === null; i--) if (path[i].viaFallback) drop = path[i - 1].key;
        }
        if (drop === null) throw new Error(`plan: recipe loop through ${child} outside the solver's loops`);
        return false;
      }
      if (!visit(child, fallback)) return false;
    }
    path.pop();
    onPath.delete(key);
    done.add(key);
    postOrder.push(key);
    return true;
  };

  for (const root of roots) {
    if (!done.has(root) && !visit(root, false)) return { drop: drop! };
  }
  return postOrder.reverse();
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
