import { buildRecipeTree } from "../../services/recipeTree";
import type { Recipe, RecipeTree } from "../../types/types";
import type { CycleInfo, PlanContext, PlanSegment, Regime, ShardId } from "./types";

/** How a node is made under one set of recipe choices, independent of quantities. */
export interface NodeTemplate {
  shard: ShardId;
  regime: Regime;
  method: PlanSegment["method"];
  recipe: Recipe | null;
  cycle?: CycleInfo;
  /** Input keys, in the order the standard tree lists them. */
  inputs: string[];
}

export interface Templates {
  get(key: string): NodeTemplate;
}

export const keyOf = (shard: ShardId, regime: Regime): string => (regime === "main" ? shard : `${shard}@${regime}`);

export const shardOfKey = (key: string): ShardId => key.split("@")[0];

export const directTemplate = (shard: ShardId, regime: Regime): NodeTemplate => ({ shard, regime, method: "direct", recipe: null, inputs: [] });

/**
 * Templates are memoised per context object. Loops are read off the standard tree
 * builder itself (`buildRecipeTree` on a loop member), so the entry member, its
 * no-Crocodile subtree and the external inputs are exactly the ones the standard path uses.
 */
const templateCache = new WeakMap<PlanContext, Templates>();

export const templatesFor = (ctx: PlanContext): Templates => {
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
    if (!recipe) return directTemplate(shard, regime);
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
