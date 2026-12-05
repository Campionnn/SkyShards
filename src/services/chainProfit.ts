import { DEFAULT_CALCULATION_PARAMS } from "../constants";
import type { CalculationParams, Data, Recipe } from "../types/types";
import { getEffectiveOutputQuantity, snapToInteger } from "./fusionMath";
import { computeMinCosts, findCycleNodesIfNeeded } from "./minCostSolver";
import { afterTax, buyOrderHours, buyVolume, sellOfferHours, sellVolume, worstSpread, type MarketData, type MarketSettings } from "./profitCalculator";
import { assignQuantities, buildRecipeTree, collectTreeStats } from "./recipeTree";
import type { RecipeTree } from "../types/types";

/*
 * Multi-step fusion profits ("Fusion chains"): what each shard costs to make by fusing,
 * when every input is either bought or fused itself, whichever is cheaper, all the way
 * down. This is the calculator's own min-cost solver run in coin mode with Bazaar buy
 * prices as the direct costs, so the chains match what the calculator would build for
 * the same prices.
 *
 * The result itself is always fused, even when buying it would be cheaper: with buy
 * orders and sell offers, a shard can be cheaper to buy (at the highest buy order) than
 * to fuse and still sell (at the cheapest sell offer) for more than fusing costs.
 *
 * Only top-of-book prices are used (no order-book walking), and fusing costs no coins.
 */

export interface ChainRow {
  outputId: string;
  /** The cheapest final recipe; its inputs may themselves be fused. */
  recipe: Recipe;
  /** Shards one final fusion yields (fractional for reptile recipes with a Crocodile pet). */
  outputQuantity: number;
  /** Coins per output shard: buying every raw input and fusing up the cheapest way. */
  costPerShard: number;
  /** Sale price per shard, before tax. */
  price: number;
  /** Per output shard, after tax. */
  profit: number;
  /** profit / costPerShard. */
  margin: number;
  /** Fusion steps in the cheapest path: 1 = the inputs are bought, more = some inputs are fused first. */
  depth: number;
  /** Fusions needed for one batch (CHAIN_BATCH_SIZE output shards), counting every step. */
  fusionsPerBatch: number;
  /**
   * One batch with whole fusions: the shards its fusions make (CHAIN_BATCH_SIZE, or a little more
   * when the last fusion over-produces, e.g. reptile recipes) sold after tax, minus `batchCost`.
   * Shards left over from intermediate fusions are not counted.
   */
  batchProfit: number;
  /** Coins to buy `materials`: the batch's shopping list. */
  batchCost: number;
  /** Shards of the result one batch makes (expected value for reptile recipes). */
  batchShards: number;
  /** Raw shards bought for one batch. */
  materials: Map<string, number>;
  /**
   * Lowest hourly Bazaar volume among the result (on the selling side) and the materials (on the
   * buying side): the bottleneck shard.
   */
  volume: number;
  /**
   * Shards of the result per hour the market allows at marketShare: limited by selling the result
   * and by buying each material in the amounts a batch needs.
   */
  shardsPerHour: number;
  /** profit × shardsPerHour (0 for unprofitable chains). */
  profitPerHour: number;
  /** Hours until an hour's worth of orders fills: the slowest of buying the materials and selling the result (0 if all instant). */
  fillHours: number;
  /** Largest spread among the result and every bought material, as a share of the buy order. */
  maxSpread: number;
  /** Whether any material is bought at one of the user's price overrides. */
  usesOverride: boolean;
}

/** Output shards one chain row is worked out for: enough to make whole crafts meaningful. */
export const CHAIN_BATCH_SIZE = 10;

/** Coin-mode params: direct cost = buy price (Infinity when a shard can't be bought), no craft cost. */
const coinParams = (buyPrices: Record<string, number>, crocodileLevel: number): CalculationParams => ({
  ...DEFAULT_CALCULATION_PARAMS,
  rateAsCoinValue: true,
  customRates: buyPrices,
  craftPenalty: 0,
  crocodileLevel,
});

/** `data` with every shard's rate replaced by its buy price, as the solver reads it in coin mode (and a chain's tree shows it). */
export const pricedData = (data: Data, buyPrices: Record<string, number>): Data => ({
  recipes: data.recipes,
  shards: Object.fromEntries(Object.entries(data.shards).map(([id, shard]) => [id, { ...shard, rate: buyPrices[id] ?? Infinity }])),
});

/** Fusion steps on the longest branch of a tree (0 for a bought shard). */
const treeDepth = (tree: RecipeTree): number => {
  if (tree.method === "direct") return 0;
  if (tree.method === "recipe") return 1 + Math.max(treeDepth(tree.inputs[0]), treeDepth(tree.inputs[1]));
  return 1 + Math.max(treeDepth(tree.inputRecipe), ...tree.cycleInputs.map(treeDepth));
};

export interface ChainResult {
  rows: ChainRow[];
  /** The priced data the trees were built from, for drawing a row's tree. */
  pricedData: Data;
  /** The cheapest way to fuse a batch of a shard (its rows' recipe at the top), quantified. */
  treeFor: (outputId: string) => RecipeTree;
}

/**
 * How much of a chain the market allows, like a Fusions row: the result is sold on the selected
 * selling side, every material bought on the selected buying side, in the amounts a batch of
 * CHAIN_BATCH_SIZE needs, at your market share; orders queue behind the best price.
 */
const chainLiquidity = (outputId: string, materials: Map<string, number>, market: MarketData, settings: MarketSettings) => {
  const { buyMode, sellMode, marketShare } = settings;
  let volume = sellVolume(market.volumes[outputId], sellMode);
  let limit = volume;
  for (const [shardId, amount] of materials) {
    if (amount <= 0) continue;
    const materialVolume = buyVolume(market.volumes[shardId], buyMode);
    volume = Math.min(volume, materialVolume);
    limit = Math.min(limit, (materialVolume * CHAIN_BATCH_SIZE) / amount);
  }
  const shardsPerHour = limit * marketShare;

  let fillHours = Infinity;
  if (shardsPerHour > 0) {
    fillHours = 0;
    if (buyMode === "order") {
      for (const [shardId, amount] of materials) {
        if (amount > 0) fillHours = Math.max(fillHours, buyOrderHours(shardId, (shardsPerHour * amount) / CHAIN_BATCH_SIZE, market, marketShare));
      }
    }
    if (sellMode === "offer") fillHours = Math.max(fillHours, sellOfferHours(outputId, shardsPerHour, market, marketShare));
  }
  return { volume, shardsPerHour, fillHours };
};

/**
 * The cheapest recipe for every shard that can be fused, and its cost per shard made, with
 * the inputs at their cheapest (bought or fused). Where the solver already fuses a shard,
 * that is its own choice and cost; where it buys one, the cheapest of its recipes.
 */
const bestRecipes = (data: Data, minCosts: Map<string, number>, choices: Map<string, { recipe: Recipe | null }>, crocodileMultiplier: number) => {
  const best = new Map<string, { recipe: Recipe; cost: number }>();
  for (const [outputId, choice] of choices) {
    if (choice.recipe) {
      best.set(outputId, { recipe: choice.recipe, cost: minCosts.get(outputId) ?? Infinity });
      continue;
    }
    for (const recipe of data.recipes[outputId] ?? []) {
      // The solver's own unit cost (fuse amounts, effective output; fusing is free here).
      const [input1, input2] = recipe.inputs;
      const inputsCost =
        (minCosts.get(input1) ?? Infinity) * data.shards[input1].fuse_amount + (minCosts.get(input2) ?? Infinity) * data.shards[input2].fuse_amount;
      const cost = inputsCost / getEffectiveOutputQuantity(recipe, crocodileMultiplier);
      if (cost < (best.get(outputId)?.cost ?? Infinity)) best.set(outputId, { recipe, cost });
    }
  }
  return best;
};

/**
 * Every fusable shard, made by its cheapest recipe (with the inputs bought or fused, whichever
 * is cheaper), priced with buy prices for the materials and the sale price for the result.
 */
export const getChainRows = (data: Data, market: MarketData, settings: MarketSettings, crocodileLevel: number): ChainResult => {
  const keep = afterTax(settings.taxPercent);
  const params = coinParams(market.buyPrices, crocodileLevel);
  const priced = pricedData(data, market.buyPrices);
  const { minCosts, choices } = computeMinCosts(priced, params);
  const crocodileMultiplier = 1 + (2 * crocodileLevel) / 100;
  const best = bestRecipes(priced, minCosts, choices, crocodileMultiplier);
  // With a Crocodile pet, reptile recipes can make fusing loops cheaper on every lap; the
  // calculator's cycle nodes keep such a loop finite, exactly as in its own trees.
  const cycleNodes = findCycleNodesIfNeeded(choices, params, []);
  const inCycle = new Set(cycleNodes.flat());
  // The top fusion is built here rather than from `choices`, so a shard the solver would rather
  // buy is still fused at the top; below it, every shard follows the solver. A shard inside a
  // loop is the loop's own cycle node.
  const treeFor = (outputId: string): RecipeTree => {
    let tree: RecipeTree;
    if (inCycle.has(outputId)) {
      tree = buildRecipeTree(priced, outputId, choices, cycleNodes, params);
    } else {
      const recipe = best.get(outputId)!.recipe;
      const [input1, input2] = recipe.inputs;
      tree = {
        shard: outputId,
        method: "recipe",
        recipe,
        inputs: [buildRecipeTree(priced, input1, choices, cycleNodes, params), buildRecipeTree(priced, input2, choices, cycleNodes, params)],
        quantity: 0,
        craftsNeeded: 0,
      };
    }
    assignQuantities(tree, CHAIN_BATCH_SIZE, priced, { total: 0 }, crocodileMultiplier);
    return tree;
  };

  const rows: ChainRow[] = [];
  for (const [outputId, { recipe, cost: costPerShard }] of best) {
    const price = market.sellPrices[outputId];
    if (price === undefined || !Number.isFinite(costPerShard)) continue;

    const tree = treeFor(outputId);
    const stats = collectTreeStats(tree, params);
    const materials = stats.totalQuantities;
    const profit = price * keep - costPerShard;
    const { volume, shardsPerHour, fillHours } = chainLiquidity(outputId, materials, market, settings);
    const outputQuantity = getEffectiveOutputQuantity(recipe, crocodileMultiplier);
    // Whole fusions: the last one can make more than the batch needs (2 at a time, or 2.4 with a
    // Crocodile). A loop at the top is run for the batch itself.
    const batchShards = tree.method === "recipe" ? snapToInteger(tree.craftsNeeded * outputQuantity) : CHAIN_BATCH_SIZE;
    let batchCost = 0;
    for (const [shardId, amount] of materials) batchCost += amount * (market.buyPrices[shardId] ?? 0);
    rows.push({
      outputId,
      recipe,
      outputQuantity,
      costPerShard,
      price,
      profit,
      margin: costPerShard > 0 ? profit / costPerShard : 0,
      depth: treeDepth(tree),
      fusionsPerBatch: stats.craftsNeeded,
      batchProfit: batchShards * price * keep - batchCost,
      batchCost,
      batchShards,
      materials,
      volume,
      shardsPerHour,
      profitPerHour: profit > 0 ? profit * shardsPerHour : 0,
      fillHours,
      maxSpread: worstSpread([outputId, ...materials.keys()], market.orderBooks),
      usesOverride: [...materials.keys()].some((id) => market.buyOverrides.has(id)),
    });
  }
  return { rows, pricedData: priced, treeFor };
};
