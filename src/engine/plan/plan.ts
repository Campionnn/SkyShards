import { areRecipesEqual } from "../../services/fusionMath";
import { allocate, type Rule } from "./allocate";
import { compareIds } from "./ledger";
import { repriceContextCached } from "./reprice";
import { shardOfKey, templatesFor } from "./templates";
import { DEFAULT_POLICY, type InventoryPolicy, type Plan, type PlanContext, type ShardId, type Target } from "./types";

/** Stage B re-solves at most this many times (calculator-audit §2.6). */
export const MAX_REPRICE_ROUNDS = 4;

/**
 * Plans every target at once on one shared inventory ledger (calculator-audit §2.6).
 *
 * Stage A (always): the standard recipe choices; owned shards substitute for farming and
 * crafting wherever the plan needs them. For fixed choices this is exact: a shard has one
 * node, so nothing is counted twice across targets and crafts are rounded once on the
 * aggregated demand. With nothing owned it is the standard tree, except that an
 * intermediate crafted in several branches is rounded up once instead of once per branch.
 *
 * Stage B (when the policy gives owned shards a keep value λ): owned shards are priced at
 * λ and the recipe choices re-solved, so owning the inputs of another recipe, at any
 * depth, can change how a shard is made (and owning a shard worth more kept than making
 * it leaves it alone). Where ownership runs out a node splits: the owned-input recipe for
 * the crafts its owned inputs cover, the standard way for the rest. Shards that ran out
 * are priced normally again and the choices re-solved, at most MAX_REPRICE_ROUNDS times.
 *
 * The result is the candidate with the lowest objective = cost + Σ λ × used, among Stage
 * A, every Stage B round, and ignoring the inventory, so it never costs more than ignoring
 * the inventory and never spends more inventory value than it saves.
 */
export const planTargets = (
  ctx: PlanContext,
  targets: readonly Target[],
  inventory: ReadonlyMap<ShardId, number>,
  policyIn: Partial<InventoryPolicy> = {},
): Plan => {
  const policy: InventoryPolicy = { ...DEFAULT_POLICY, ...policyIn };
  const targetShards = new Set(targets.map((target) => target.shard));
  // Owned copies of a target, counted towards it, are meant for it: worth nothing kept.
  const keepValue = (shard: ShardId): number => (policy.countOwnedTargets && targetShards.has(shard) ? 0 : (policy.keepValue?.(shard) ?? 0));
  const minCost = (shard: ShardId) => ctx.minCosts.get(shard) ?? Infinity;
  // With keep values, a shard worth at least what it costs to make is never worth using.
  const worthUsing = (shard: ShardId) => !policy.keepValue || keepValue(shard) < minCost(shard);
  const standard = templatesFor(ctx);
  const tolerance = 1e-9;

  const substitution = allocate(
    ctx,
    targets,
    inventory,
    policy,
    keepValue,
    (key) => {
      const primary = standard.get(key);
      return { takeInventory: worthUsing(primary.shard), primary };
    },
    "substitution",
  ).plan;
  if (!policy.keepValue || !policy.allowRecipeChanges) return substitution;

  const ignoring = allocate(ctx, targets, inventory, policy, keepValue, (key) => ({ takeInventory: false, primary: standard.get(key) }), "none").plan;
  let best = better(substitution, ignoring);

  const ownedUsable = (shard: ShardId) =>
    (inventory.get(shard) ?? 0) > 0 && !policy.disabled.has(shard) && Boolean(ctx.data.shards[shard]) && worthUsing(shard);
  // The price of each owned shard in the re-solve: its keep value to start with.
  const prices = new Map(
    [...inventory.keys()]
      .filter(ownedUsable)
      .sort(compareIds)
      .map((shard): [ShardId, number] => [shard, keepValue(shard)]),
  );
  const rounds = policy.repriceRounds ?? MAX_REPRICE_ROUNDS;
  for (let round = 0; round < rounds && prices.size > 0; round++) {
    const repriced = repriceContextCached(ctx, prices);
    const fromInventory = (shard: ShardId) => prices.has(shard) && repriced.choices.get(shard)?.recipe === null;
    // Re-priced below its standard cost: only cheap as far as the owned shards behind it go.
    const cheapened = (shard: ShardId) => (repriced.minCosts.get(shard) ?? Infinity) < minCost(shard) - tolerance * Math.max(1, minCost(shard));
    const chosen = templatesFor(repriced);

    /**
     * `takeOwned`: whether an owned shard the re-solve would rather make than spend is still
     * taken. The re-solve prices owned inputs at their keep value as if they never ran out, so
     * making a shard can look cheaper than it is once they do; each round allocates both ways
     * and keeps the better plan.
     */
    const ruleFor =
      (takeOwned: boolean) =>
      (key: string): Rule => {
        const primary = chosen.get(key);
        const usual = standard.get(key);
        if (primary.regime !== "main" || primary.method === "cycle" || usual.method === "cycle") return { takeInventory: worthUsing(primary.shard), primary };
        // Owning it is the cheapest way to get it: take it, and make any shortfall the standard way.
        if (fromInventory(primary.shard)) return { takeInventory: true, inventoryPriced: true, primary: usual, primaryIsFallback: true };
        // Owned units are still taken first wherever keeping them is worth less than making one now
        // (a shard that ran short is re-priced at a blend, but its owned units cost only their keep value).
        const owned = ownedUsable(primary.shard);
        const cheaperToMake = owned && !(keepValue(primary.shard) < (repriced.minCosts.get(primary.shard) ?? Infinity));
        if (cheaperToMake) keptOwned = true;
        const takeInventory = owned && (takeOwned || !cheaperToMake);
        const cheapInputs = [...new Set(primary.inputs.filter((input) => cheapened(shardOfKey(input))))];
        // A recipe owned shards make cheap: as far as they go, the standard way for the rest. Only
        // inputs the standard recipe doesn't also use limit it: one both need (Wither Spectre in
        // Grove + Wither Spectre vs Verdant + Wither Spectre) costs the same either way once it runs out.
        if (primary.method === "recipe" && cheapInputs.length > 0 && !areRecipesEqual(primary.recipe, usual.recipe)) {
          const limiting = cheapInputs.filter((input) => !usual.inputs.includes(input));
          return limiting.length > 0 ? { takeInventory, primary, cheapInputs: limiting, fallback: usual } : { takeInventory, primary, cheapInputs: [] };
        }
        return { takeInventory, primary, cheapInputs };
      };

    let keptOwned = false;
    const keeping = allocate(ctx, targets, inventory, policy, keepValue, ruleFor(false), "repriced");
    // The other way only differs if the plan kept an owned shard somewhere.
    const spending = keptOwned ? allocate(ctx, targets, inventory, policy, keepValue, ruleFor(true), "repriced") : keeping;
    const { plan, shortfall } = better(keeping.plan, spending.plan) === keeping.plan ? keeping : spending;
    best = better(best, plan);

    // Shards that ran short cost, per unit wanted, their keep value for the owned units and
    // their standard cost for the rest: re-solve with that blend (dropped once it is no cheaper).
    let changed = false;
    for (const [shard, short] of shortfall) {
      const price = prices.get(shard);
      if (price === undefined) continue;
      const owned = inventory.get(shard)!;
      const blended = (owned * keepValue(shard) + short * minCost(shard)) / (owned + short);
      if (!(blended > price + tolerance * Math.max(1, price))) continue;
      changed = true;
      if (blended < minCost(shard) - tolerance * Math.max(1, minCost(shard))) prices.set(shard, blended);
      else prices.delete(shard);
    }
    if (!changed) break;
  }
  return best;
};

/** The candidate with the lower objective; the earlier one on a tie. */
const better = (current: Plan, candidate: Plan): Plan => {
  const tolerance = 1e-9 * Math.max(1, Math.abs(current.totals.objective));
  return candidate.totals.objective < current.totals.objective - tolerance ? candidate : current;
};
