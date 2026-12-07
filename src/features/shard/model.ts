// The ShardSheet's view model (connected-site S-SHEET-02…10): everything one shard's sheet (and its /shards/<slug> page,
// D9) shows, built from the real data files, the rate model, the Bazaar snapshot and the player's data. Pure: no React,
// no fetching, no formatting (numbers stay numbers; the presentation formats them). The recipe ranking ("fastest" /
// "cheapest" for the player's stats) and the Fusion Lines neighbours come from the engine worker (job `shardSheet`);
// `rankRecipes` and `buildFusionLine` map its answer.

import type { AcquisitionMethod, BlackHoleLimit } from "../../data/shardSourceTypes";
import { parseHowToHunt } from "../../data/howToHunt";
import type { ShardFusionLine } from "../../engine/engine";
import type { RecipeOptionCost } from "../../engine/recipeOptions";
import { calculateMultipliers } from "../../services/fusionMath";
import { CHAMELEON_INTERNAL_ID, effectiveRate, getsHuntingFortune, shardSource, type RateStage, type RateStepId } from "../../services/rateModel";
import type { OrderBook, OrderLevel, ShardVolume } from "../../services/dataService";
import { fusedCountToTierLevel, maxQuantityForRarity } from "../../constants";
import { remainingToMax } from "../../components/calculator/targetQuantity";
import { compareShardKeys } from "../../utilities/shardKeys";
import { isRangeSegment, type Segment, type ShardDescRecord, type ShardDescriptions } from "../../types/shardDescription";
import type { CalculationParams, FusionJson, Recipe, Shard } from "../../types/types";
import { calculatorLink, fusionLinesLink, profitsLink, recipesLink, shardPageLink, shardSlug } from "../links";

/** The parsed data files the sheet reads. `descriptions` (src/desc.json, loaded lazily) is null while it loads. */
export interface SheetData {
  fusion: FusionJson;
  /** rates.json: base shards per hour. */
  rates: Readonly<Record<string, number>>;
  descriptions: ShardDescriptions | null;
}

export type Rarity = Shard["rarity"];
export const RARITIES: readonly Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];

/** How a base rate was measured, in words (`SHARD_SOURCES` rateMethod / alsoFrom). */
export const METHOD_WORDS: Readonly<Record<AcquisitionMethod, string>> = {
  black_hole: "Pocket Black Hole",
  lasso: "Lasso",
  net: "Fishing Net",
  trap: "Hunting Traps",
  charm: "Charm",
  critter: "Hunting where it lives",
  floor_drop: "Floor drops",
  safari: "Critter Safari",
  fishing: "Fishing with Wooden Bait",
  star_bait: "Star Bait",
  tree_gift_item: "Tree Gifts",
  honeyhive: "Honeyhives",
  kuudra: "Kuudra runs",
  dungeon: "Dungeons",
  slayer: "Slayer bosses",
  boss: "Boss drops",
  shop: "Shop",
  collection: "Collection reward",
  crafted: "Crafting",
  crop_analyzer: "Crop Analyzer",
  beacon: "Moonglade Beacon",
  atominizer: "Atominizer",
  fusion: "Fusion",
};

// ─── Header ───────────────────────────────────────────────────────────────────────────────────────

/** fusion-data's shard record (own keys only: "constructor" is not a shard). */
const rawShard = (fusion: FusionJson, id: string): FusionJson["shards"][string] | undefined =>
  Object.hasOwn(fusion.shards, id) ? fusion.shards[id] : undefined;

/** The shard as the app's other components take it (`rate` = rates.json, like DataService.loadShards). Null: unknown id. */
export const sheetShard = (data: Pick<SheetData, "fusion" | "rates">, id: string): Shard | null => {
  const raw = rawShard(data.fusion, id);
  if (!raw) return null;
  const { name, family, type, rarity, fuse_amount, internal_id } = raw;
  return { id, name, family, type, rarity, fuse_amount, internal_id, rate: data.rates[id] || 0 };
};

export interface SheetHeader {
  shard: Shard;
  /** The shard's address in links ("glacite-walker"). */
  slug: string;
  /** The attribute it levels (desc.json: title "Veil", Hypixel key "veil"); null while descriptions load or when it has none. */
  attribute: { title: string; key: string } | null;
}

export const buildHeader = (data: SheetData, id: string): SheetHeader | null => {
  const shard = sheetShard(data, id);
  if (!shard) return null;
  const desc = data.descriptions?.[id];
  return { shard, slug: shardSlug(shard), attribute: desc?.title ? { title: desc.title, key: desc.id } : null };
};

// ─── Overview: description, how to get it, the measured method ─────────────────────────────────────

/** One "How to Hunt" lore line. */
export interface HowToGetLine {
  /** Plain text without the bullet: "Catch with Pocket Black Hole." */
  text: string;
  /** The lore's coloured segments without the leading " - " bullet (for a lore-coloured rendering). */
  segments: Segment[];
  /** The acquisition methods the line names (data/howToHunt rules); empty when no rule knows it. */
  methods: readonly AcquisitionMethod[];
}

/** How the shard is obtained directly, as far as the rate model knows. */
export type SheetSource =
  | {
      kind: "measured";
      /** How the rates.json number was measured: decides which stats apply. */
      method: AcquisitionMethod;
      methodWords: string;
      /** Other ways the lore lists (informational). */
      alsoFrom: { method: AcquisitionMethod; words: string }[];
      /** Which fortune applies to the rate: Hunting Fortune (+ karma, King Cobra), only Safari Hunting Fortune, or none. */
      fortune: "hunting" | "safari" | "none";
      /** Black-hole rates: what limits the farm (how much Python helps). */
      limitedBy: BlackHoleLimit | null;
      /** Fished with Wooden Bait ("No Wooden Bait" lowers the rate). */
      woodenBait: boolean;
      /** Charming the mob always drops it. */
      charmGuaranteed: boolean;
    }
  /** No base rate: only made by fusion ("Only from fusion"). */
  | { kind: "fusion-only" }
  /** No base rate and no recipe (no shard today; kept honest for new data). */
  | { kind: "none" };

export interface SheetOverview {
  /** The desc.json record (for the app's `ShardDescription` component); null while loading or when there is none. */
  description: ShardDescRecord | null;
  descriptionStatus: "loading" | "ready" | "missing";
  howToGet: HowToGetLine[];
  source: SheetSource;
  /** Shards of this kind one fusion takes. */
  fuseAmount: number;
}

/** A lore bullet: one "-" followed by a space (or the end of its segment). */
const DASH = /^-(?=\s|$)/;

/** The segments after the lore bullet (" ", "- ", or " - Catch…" in one segment): leading space and one dash removed. */
export const stripBullet = (segments: readonly Segment[]): Segment[] => {
  const out: Segment[] = [];
  let leading = true;
  let dashSeen = false;
  for (const segment of segments) {
    if (!leading || isRangeSegment(segment)) {
      leading = false;
      out.push(segment);
      continue;
    }
    let text = segment.t.replace(/^\s+/, "");
    if (!dashSeen && DASH.test(text)) {
      dashSeen = true;
      text = text.slice(1).replace(/^\s+/, "");
    }
    if (text) {
      leading = false;
      out.push({ ...segment, t: text });
    }
  }
  return out;
};

const plainText = (segments: readonly Segment[]): string =>
  segments
    .map((segment) => (isRangeSegment(segment) ? "" : segment.t))
    .join("")
    .trim();

export const howToGetLines = (record: Pick<ShardDescRecord, "how_to_hunt"> | undefined): HowToGetLine[] =>
  (record?.how_to_hunt ?? [])
    .map((line) => {
      const segments = stripBullet(line);
      const text = plainText(segments);
      return { text, segments, methods: text ? (parseHowToHunt({ how_to_hunt: [[{ t: text }]] }).lines[0]?.methods ?? []) : [] };
    })
    .filter((line) => line.text !== "");

const fortuneOf = (method: AcquisitionMethod): "hunting" | "safari" | "none" =>
  method === "safari" ? "safari" : getsHuntingFortune(method) ? "hunting" : "none";

export const sourceOf = (data: Pick<SheetData, "fusion">, id: string): SheetSource => {
  const shard = rawShard(data.fusion, id);
  const source = shard ? shardSource(shard.internal_id) : undefined;
  if (source)
    return {
      kind: "measured",
      method: source.rateMethod,
      methodWords: METHOD_WORDS[source.rateMethod],
      alsoFrom: (source.alsoFrom ?? []).map((method) => ({ method, words: METHOD_WORDS[method] })),
      fortune: fortuneOf(source.rateMethod),
      limitedBy: source.limitedBy ?? null,
      woodenBait: source.bait !== undefined,
      charmGuaranteed: source.charmGuaranteed === true,
    };
  return recipeCount(data.fusion, id) > 0 ? { kind: "fusion-only" } : { kind: "none" };
};

export const buildOverview = (data: SheetData, id: string): SheetOverview | null => {
  const shard = rawShard(data.fusion, id);
  if (!shard) return null;
  const description = data.descriptions?.[id] ?? null;
  return {
    description,
    descriptionStatus: data.descriptions === null ? "loading" : description ? "ready" : "missing",
    howToGet: howToGetLines(description ?? undefined),
    source: sourceOf(data, id),
    fuseAmount: shard.fuse_amount,
  };
};

// ─── Your rate (Ironman) / price (Normal) ─────────────────────────────────────────────────────────

/**
 * One row of the rate breakdown, in the order the rate model applies them:
 * base → rate factors → fortune added → fortune multiplied → fortune applied → override.
 */
export interface SheetRateRow {
  id: RateStepId | "fortune";
  stage: RateStage | "fortune";
  /** The rate model's words: "Base rate", "Custom rate", "Kuudra T5", "No Wooden Bait", "Python 10 (≈, capped: mob supply)", "Hunting Fortune", "Newt 10 (Decent Karma)", "King Cobra 10", then "Fortune applied" … */
  label: string;
  /** base / override: shards per hour; rate / fortuneMult / fortune: a factor; fortuneAdd: Hunting Fortune added. */
  value: number;
  /** After this row: shards per hour (base, rate, fortune, override rows) or the Hunting Fortune so far (fortuneAdd, fortuneMult). */
  running: number;
  /** Python: a flat approximation of its capture-animation speed-up (the "≈" in its label). */
  approximate?: true;
  /** Python held at the mixed cap because mob supply limits the farm too ("capped: mob supply"). */
  capped?: true;
  /** A base row a later one replaces (Kraken's rates.json 0 before the Kuudra rate). */
  replaced?: true;
  /** Changes nothing here (King Cobra multiplying no fortune). */
  noEffect?: true;
}

/** Why the rate gets the modifiers it gets. */
export type RateSituation = "hunted" | "safari" | "kuudra" | "not-hunted";

export interface SheetRateBreakdown {
  kind: "rate";
  situation: RateSituation;
  /** Shards per hour with the player's stats (what the calculator uses). */
  rate: number;
  /** 1 / rate; Infinity when the rate is 0. */
  hoursPerShard: number;
  /** The rate before modifiers: custom rate, else rates.json, else the Kuudra rate. */
  base: number;
  /** rates.json's number (0 when it has none). */
  defaultRate: number;
  method: AcquisitionMethod | null;
  methodWords: string | null;
  /** Hunting Fortune applied (after King Cobra); 0 when none applies. */
  fortune: number;
  rows: SheetRateRow[];
  /** A custom rate replaced the base rate (D15: a neutral "custom" pill naming its source). `fortuneOnTop`: stats still apply on top. */
  custom: { rate: number; source: "shards-page"; fortuneOnTop: boolean } | null;
  /** "Exclude Chameleon" set its rate to 0. */
  excluded: boolean;
}

export type PriceSource = "buyOrder" | "instantBuy";

/** Normal profile: the calculator prices the shard from the Bazaar instead of hunting it (no modifiers). */
export interface SheetPrice {
  kind: "price";
  /** The calculator's price source (form "instantBuyPrices"): instantBuy = the cheapest sell offer, buyOrder = the highest buy order. */
  source: PriceSource;
  /** The Bazaar's state for the live price. */
  status: MarketStatus;
  /** Live Bazaar price for that source; null while loading, when it failed, or when the shard isn't listed. */
  live: number | null;
  /** Your price for that source (Shards page → Bazaar Prices, D15). */
  custom: number | null;
  /** What the calculator uses: your price, else the live one; null = no price (the engine can't buy it). */
  value: number | null;
}

/** Ironman, no base rate and no custom rate: "Only from fusion" when recipes make it ("none": not even that). */
export interface SheetNoRate {
  kind: "fusion-only" | "none";
}

/** The rate section: Ironman = the rate and its steps; Normal = the price instead (coin mode, no modifiers). */
export type SheetRate = SheetRateBreakdown | SheetNoRate | SheetPrice;

const situationOf = (method: AcquisitionMethod | null, kraken: boolean): RateSituation =>
  kraken || method === "kuudra" ? "kuudra" : method === "safari" ? "safari" : getsHuntingFortune(method) ? "hunted" : "not-hunted";

/**
 * The Ironman rate (time-mode `params`, as `buildCalculationParams` builds them) with every step the rate model applied,
 * as rows with running values. Null: unknown shard.
 */
export const buildRate = (data: Pick<SheetData, "fusion" | "rates">, id: string, params: CalculationParams): SheetRateBreakdown | SheetNoRate | null => {
  const shard = rawShard(data.fusion, id);
  if (!shard) return null;
  const custom = params.customRates[id] as number | undefined;
  const hasCustom = custom !== undefined && custom !== null;
  const defaultRate = data.rates[id] ?? 0;
  const source = shardSource(shard.internal_id);
  if (!hasCustom && !source && !(defaultRate > 0)) return recipeCount(data.fusion, id) > 0 ? { kind: "fusion-only" } : { kind: "none" };

  const multipliers = calculateMultipliers(params);
  const result = effectiveRate({ id, internal_id: shard.internal_id, rarity: shard.rarity }, data.rates[id], params, multipliers);
  const rows: SheetRateRow[] = [];
  let rate = 0;
  let fortune = 0;
  let fortuneRows = 0;
  const applyFortune = () => {
    // The fold applies (1 + fortune / 100) once, after the last fortune step.
    if (fortuneRows === 0) return;
    fortuneRows = 0;
    if (fortune === 0) return;
    const factor = 1 + fortune / 100;
    rate = rate * factor;
    rows.push({ id: "fortune", stage: "fortune", label: "Fortune applied", value: factor, running: rate });
  };
  for (const step of result.breakdown) {
    if (step.stage !== "fortuneAdd" && step.stage !== "fortuneMult") applyFortune();
    switch (step.stage) {
      case "base": {
        const previous = rows[rows.length - 1];
        if (previous?.stage === "base") previous.replaced = true;
        rate = step.value;
        rows.push({ id: step.id, stage: "base", label: step.label, value: step.value, running: rate });
        break;
      }
      case "rate": {
        rate *= step.value;
        const row: SheetRateRow = { id: step.id, stage: "rate", label: step.label, value: step.value, running: rate };
        if (step.id === "python") {
          row.approximate = true;
          // Held below Python's full speed-up: the mixed cap (limitedBy "both").
          if (source?.limitedBy === "both" && step.value < 1 + multipliers.pythonMultiplier) row.capped = true;
        }
        rows.push(row);
        break;
      }
      case "fortuneAdd":
        fortune += step.value;
        fortuneRows++;
        rows.push({ id: step.id, stage: "fortuneAdd", label: step.label, value: step.value, running: fortune });
        break;
      case "fortuneMult": {
        const before = fortune;
        fortune *= step.value;
        fortuneRows++;
        const row: SheetRateRow = { id: step.id, stage: "fortuneMult", label: step.label, value: step.value, running: fortune };
        if (before === 0) row.noEffect = true;
        rows.push(row);
        break;
      }
      case "override":
        rate = step.value;
        rows.push({ id: step.id, stage: "override", label: step.label, value: step.value, running: rate });
        break;
    }
  }
  applyFortune();

  const kraken = result.breakdown.some((step) => step.id === "kraken");
  const situation = situationOf(result.method, kraken);
  return {
    kind: "rate",
    situation,
    rate: result.rate,
    hoursPerShard: result.rate > 0 ? 1 / result.rate : Infinity,
    base: result.base,
    defaultRate,
    method: result.method,
    methodWords: result.method ? METHOD_WORDS[result.method] : null,
    fortune: result.fortune,
    rows,
    custom: hasCustom ? { rate: custom, source: "shards-page", fortuneOnTop: situation === "hunted" || situation === "safari" } : null,
    excluded: result.breakdown.some((step) => step.id === "chameleon"),
  };
};

/** Normal profile: the price the calculator uses for the shard (your price, else the live Bazaar price for the chosen source). */
export const buildPrice = (
  id: string,
  source: PriceSource,
  market: { status: MarketStatus; snapshot: MarketSnapshot | null },
  customPrices: Readonly<Record<PriceSource, ReadonlyMap<string, number>>>,
): SheetPrice => {
  const prices = market.status === "ready" && market.snapshot ? (source === "instantBuy" ? market.snapshot.instantBuy : market.snapshot.instantSell) : null;
  const live = prices && Object.hasOwn(prices, id) ? prices[id] : null;
  const custom = customPrices[source].get(id) ?? null;
  return { kind: "price", source, status: market.status, live, custom, value: custom ?? live };
};

// ─── Recipes: made from / used in ─────────────────────────────────────────────────────────────────

/** Recipes kinds as the Recipes page and Fusion Lines name them: special (makes 2), id (any catalyst), Chameleon. */
export type FusionKind = "special" | "id" | "chameleon";

export interface RecipeInput {
  shardId: string;
  /** Shards of it one fusion takes (its fuse_amount). */
  amount: number;
}

export interface SheetRecipe {
  output: string;
  /** In data order. */
  inputs: [RecipeInput, RecipeInput];
  /** Shards one fusion makes (2 = special). Reptile recipes make more with Crocodile (expected value). */
  outputQuantity: number;
  kind: FusionKind;
  /** An input is in a Reptile family: Crocodile adds to the output. */
  reptile: boolean;
  /** Unique within the output: "C1+C2x1". */
  key: string;
}

/** Every recipe of one output that takes this shard. */
export interface UsedInGroup {
  output: string;
  recipes: SheetRecipe[];
  /** The other inputs, each once, in data order (the shard itself for a recipe that fuses it with itself). */
  partners: string[];
  /** One of them is a special fusion (makes 2). */
  special: boolean;
}

export interface SheetRecipes {
  /** Recipes that make this shard, in data order (`rankRecipes` orders them by cost). */
  madeFrom: SheetRecipe[];
  /** Outputs this shard is an input of: special first, then by output rarity, then most recipes. */
  usedIn: UsedInGroup[];
  madeFromCount: number;
  /** Recipes (not outputs) this shard is an input of. */
  usedInCount: number;
  usedInOutputs: number;
}

/** A recipe's key within its output ("C1+C2x1"): matches a ranked engine option to its row. */
export const recipeKey = (inputs: readonly [string, string], outputQuantity: number): string => `${inputs[0]}+${inputs[1]}x${outputQuantity}`;

const chameleonIds = new WeakMap<FusionJson, string | null>();
/** Chameleon's display id, found by internal id (display ids get renumbered). */
const chameleonId = (fusion: FusionJson): string | null => {
  if (!chameleonIds.has(fusion))
    chameleonIds.set(fusion, Object.keys(fusion.shards).find((id) => fusion.shards[id].internal_id === CHAMELEON_INTERNAL_ID) ?? null);
  return chameleonIds.get(fusion)!;
};

/** A pair as the engine flattens it (services/shardData buildData: reptile if either input is in a Reptile family), with amounts and its kind. */
export const toSheetRecipe = (fusion: FusionJson, output: string, inputs: readonly [string, string], outputQuantity: number): SheetRecipe => {
  const [a, b] = inputs;
  const cham = chameleonId(fusion);
  return {
    output,
    inputs: [
      { shardId: a, amount: fusion.shards[a]?.fuse_amount ?? 0 },
      { shardId: b, amount: fusion.shards[b]?.fuse_amount ?? 0 },
    ],
    outputQuantity,
    kind: a === cham || b === cham ? "chameleon" : outputQuantity === 2 ? "special" : "id",
    reptile: inputs.some((input) => fusion.shards[input]?.family.includes("Reptile") ?? false),
    key: recipeKey(inputs, outputQuantity),
  };
};

const recipeCount = (fusion: FusionJson, id: string): number => {
  const byQuantity = Object.hasOwn(fusion.recipes, id) ? fusion.recipes[id] : undefined;
  let count = 0;
  for (const quantity in byQuantity) count += byQuantity[quantity].length;
  return count;
};

const SCANS_KEPT = 8;
const scans = new WeakMap<FusionJson, Map<string, { output: string; quantity: number; inputs: [string, string] }[]>>();

/** Every recipe that takes the shard: one linear pass over the ~131k recipes (≈1–3 ms), memoised for the last few shards (no reverse index is built). */
const recipesUsing = (fusion: FusionJson, id: string) => {
  let cache = scans.get(fusion);
  if (!cache) scans.set(fusion, (cache = new Map()));
  const cached = cache.get(id);
  if (cached) return cached;
  const found: { output: string; quantity: number; inputs: [string, string] }[] = [];
  for (const output in fusion.recipes) {
    const byQuantity = fusion.recipes[output];
    for (const quantityKey in byQuantity) {
      const list = byQuantity[quantityKey];
      let quantity = 0;
      for (let i = 0; i < list.length; i++) {
        const inputs = list[i];
        if (inputs[0] !== id && inputs[1] !== id) continue;
        quantity ||= parseInt(quantityKey);
        found.push({ output, quantity, inputs });
      }
    }
  }
  cache.set(id, found);
  if (cache.size > SCANS_KEPT) cache.delete(cache.keys().next().value!);
  return found;
};

const rarityIndex = (fusion: FusionJson, id: string): number => RARITIES.indexOf(fusion.shards[id]?.rarity ?? "common");

/**
 * Used-in groups in display order: (optionally) the outputs whose chosen recipe uses the shard first, then special
 * fusions, then by output rarity, then most recipes, then by shard key.
 */
export const orderUsedIn = (fusion: FusionJson, groups: readonly UsedInGroup[], chosenUses?: ReadonlySet<string>): UsedInGroup[] =>
  [...groups].sort(
    (a, b) =>
      (chosenUses ? Number(chosenUses.has(b.output)) - Number(chosenUses.has(a.output)) : 0) ||
      Number(b.special) - Number(a.special) ||
      rarityIndex(fusion, a.output) - rarityIndex(fusion, b.output) ||
      b.recipes.length - a.recipes.length ||
      compareShardKeys(a.output, b.output),
  );

export const buildRecipes = (data: Pick<SheetData, "fusion">, id: string): SheetRecipes | null => {
  const { fusion } = data;
  if (!rawShard(fusion, id)) return null;
  const madeFrom: SheetRecipe[] = [];
  const byQuantity = Object.hasOwn(fusion.recipes, id) ? fusion.recipes[id] : {};
  for (const quantityKey in byQuantity) {
    const quantity = parseInt(quantityKey);
    for (const inputs of byQuantity[quantityKey]) madeFrom.push(toSheetRecipe(fusion, id, inputs, quantity));
  }

  const groups = new Map<string, UsedInGroup>();
  const using = recipesUsing(fusion, id);
  for (const { output, quantity, inputs } of using) {
    const recipe = toSheetRecipe(fusion, output, inputs, quantity);
    let group = groups.get(output);
    if (!group) groups.set(output, (group = { output, recipes: [], partners: [], special: false }));
    group.recipes.push(recipe);
    const partner = inputs[0] === id ? inputs[1] : inputs[0];
    if (!group.partners.includes(partner)) group.partners.push(partner);
    if (recipe.kind === "special") group.special = true;
  }

  return {
    madeFrom,
    usedIn: orderUsedIn(fusion, [...groups.values()]),
    madeFromCount: madeFrom.length,
    usedInCount: using.length,
    usedInOutputs: groups.size,
  };
};

// ─── Fusion line: the shard's neighbours on the Fusion Lines graph ───────────────────────────────────

export interface LineNeighbour {
  shardId: string;
  /** special: a family upgrade (makes 2); id: fuses with a catalyst. */
  edge: "special" | "id";
}

export interface SheetFusionLine {
  /** Line parents: shards that dominate this shard's recipes. */
  from: LineNeighbour[];
  /** Outputs this shard is a line parent of. */
  into: LineNeighbour[];
}

const byLineOrder = (a: LineNeighbour, b: LineNeighbour) =>
  Number(b.edge === "special") - Number(a.edge === "special") || compareShardKeys(a.shardId, b.shardId);

/**
 * The engine's neighbours (job `shardSheet`: the Fusion Lines page's own graph, built once in the worker — dominance
 * edges pruned by min cost and dead roots) in display order: special first, then by rarity and number. Null: none.
 */
export const buildFusionLine = (line: ShardFusionLine): SheetFusionLine | null =>
  line.from.length + line.into.length === 0 ? null : { from: [...line.from].sort(byLineOrder), into: [...line.into].sort(byLineOrder) };

// ─── Recipe ranking (engine worker answer) ──────────────────────────────────────────────────────────

/** The ranking part of the engine's `shardSheet` answer (workers/workerProtocol.ts; engine/recipeOptions `shardRecipes`). */
export interface ShardRecipesAnswer {
  options: readonly RecipeOptionCost[];
  minCost: number;
  pinned: boolean;
  chosenUses: readonly string[];
}

export interface RankedRecipe {
  /** null: get it directly (hunt it on Ironman, buy it on Normal). */
  recipe: SheetRecipe | null;
  /** Hours (Ironman) or coins (Normal) per shard, inputs at their min cost, nothing owned. Infinity: can't be made or bought. */
  unitCost: number;
  /** unitCost minus the calculator's pick's: 0 for the pick, > 0 slower or dearer (< 0 only when an override pins a worse one). */
  delta: number;
  /** The calculator's pick (a saved recipe override included). */
  chosen: boolean;
  /** The cheapest option (the first one). */
  best: boolean;
}

export interface SheetRecipeRanking {
  /** Ironman: hours per shard; Normal: coins per shard. */
  unit: "hours" | "coins";
  /** Every recipe and the direct way, cheapest first (ties: data order, direct last). */
  options: RankedRecipe[];
  /** The "hunt it / buy it" baseline row (also in `options`). */
  direct: RankedRecipe;
  /** What one shard costs the calculator (its min cost). */
  minCost: number;
  /** A saved recipe override pins the shard's recipe: the chosen row's pill reads "Your pick" (else "Fastest" / "Cheapest"; lead, 2026-12-06). */
  pinned: boolean;
  /** Shards whose chosen recipe takes this shard (for "used in the fastest way to make N"). */
  chosenUses: ReadonlySet<string>;
}

export const rankRecipes = (data: Pick<SheetData, "fusion">, id: string, answer: ShardRecipesAnswer, coins: boolean): SheetRecipeRanking => {
  const options = answer.options.map((option, index): RankedRecipe => ({
    recipe: option.recipe ? toSheetRecipe(data.fusion, id, option.recipe.inputs, option.recipe.outputQuantity) : null,
    unitCost: option.unitCost,
    delta: option.delta,
    chosen: option.isCurrent,
    best: index === 0,
  }));
  return {
    unit: coins ? "coins" : "hours",
    options,
    direct: options.find((option) => option.recipe === null) ?? { recipe: null, unitCost: Infinity, delta: Infinity, chosen: false, best: false },
    minCost: answer.minCost,
    pinned: answer.pinned,
    chosenUses: new Set(answer.chosenUses),
  };
};

/** The engine's recipe for a ranked option (to pin it as an override). */
export const engineRecipe = (recipe: SheetRecipe): Recipe => ({
  inputs: [recipe.inputs[0].shardId, recipe.inputs[1].shardId],
  outputQuantity: recipe.outputQuantity,
  isReptile: recipe.reptile,
});

// ─── Market ─────────────────────────────────────────────────────────────────────────────────────────

export type MarketStatus = "loading" | "ready" | "failed";

/** The Bazaar as DataService serves it (one cached request). */
export interface MarketSnapshot {
  /** loadShardCosts(true): the cheapest sell offer, what buying instantly costs. */
  instantBuy: Readonly<Record<string, number>>;
  /** loadShardCosts(false): the highest buy order, what selling instantly pays. */
  instantSell: Readonly<Record<string, number>>;
  /** loadShardVolumes: units per hour, 7-day average. */
  volumes: Readonly<Record<string, ShardVolume>>;
  /** loadShardOrderBooks: up to 30 levels per side, best first. */
  books: Readonly<Record<string, OrderBook>>;
  /** loadBazaarUpdatedAt: when Hypixel updated it (ms); null = unknown. */
  updatedAt: number | null;
}

/** Order-book levels the summary keeps per side. */
export const MARKET_BOOK_LEVELS = 5;

export interface SheetMarketSummary {
  instantBuy: number | null;
  instantSell: number | null;
  /** Instant buy − instant sell, and as a fraction of the buy order (0.1 = 10 %, as on Profits); null when a side is empty. */
  spread: { coins: number; fraction: number } | null;
  /** Units per hour (7-day average) bought instantly / sold instantly. */
  volume: ShardVolume | null;
  /** The top `MARKET_BOOK_LEVELS` levels per side; `depth` = how many levels each side has in the snapshot. */
  book: { sellOffers: OrderLevel[]; buyOrders: OrderLevel[]; depth: { sellOffers: number; buyOrders: number } };
  updatedAt: number | null;
  /** Your prices per source (Shards page; they replace what you pay, never what you sell for). */
  overrides: Record<PriceSource, number | null>;
}

export type SheetMarket =
  | { status: "loading"; summary: null; reason: null }
  /** The Bazaar didn't answer: everything else on the sheet still works. */
  | { status: "failed"; summary: null; reason: "bazaar-failed" }
  /** `summary` null with reason "not-listed": the Bazaar doesn't sell this shard. */
  | { status: "ready"; summary: SheetMarketSummary; reason: null }
  | { status: "ready"; summary: null; reason: "not-listed" };

const own = <T>(record: Readonly<Record<string, T>>, id: string): T | null => (Object.hasOwn(record, id) ? record[id] : null);

/** One shard's Bazaar facts, or null when the snapshot doesn't list it. */
export const buildMarketSummary = (
  id: string,
  snapshot: MarketSnapshot,
  customPrices: Readonly<Record<PriceSource, ReadonlyMap<string, number>>>,
  levels = MARKET_BOOK_LEVELS,
): SheetMarketSummary | null => {
  const instantBuy = own(snapshot.instantBuy, id);
  const instantSell = own(snapshot.instantSell, id);
  const book = own(snapshot.books, id);
  const volume = own(snapshot.volumes, id);
  if (instantBuy === null && instantSell === null && !book && !volume) return null;
  const spread =
    instantBuy !== null && instantSell !== null
      ? { coins: instantBuy - instantSell, fraction: instantSell > 0 ? (instantBuy - instantSell) / instantSell : 0 }
      : null;
  return {
    instantBuy,
    instantSell,
    spread,
    volume,
    book: {
      sellOffers: book?.sellOffers.slice(0, levels) ?? [],
      buyOrders: book?.buyOrders.slice(0, levels) ?? [],
      depth: { sellOffers: book?.sellOffers.length ?? 0, buyOrders: book?.buyOrders.length ?? 0 },
    },
    updatedAt: snapshot.updatedAt,
    overrides: { buyOrder: customPrices.buyOrder.get(id) ?? null, instantBuy: customPrices.instantBuy.get(id) ?? null },
  };
};

export const buildMarket = (
  id: string,
  market: { status: MarketStatus; snapshot: MarketSnapshot | null },
  customPrices: Readonly<Record<PriceSource, ReadonlyMap<string, number>>>,
): SheetMarket => {
  if (market.status === "loading") return { status: "loading", summary: null, reason: null };
  if (market.status === "failed" || !market.snapshot) return { status: "failed", summary: null, reason: "bazaar-failed" };
  const summary = buildMarketSummary(id, market.snapshot, customPrices);
  return summary ? { status: "ready", summary, reason: null } : { status: "ready", summary: null, reason: "not-listed" };
};

// ─── Yours ──────────────────────────────────────────────────────────────────────────────────────────

/** The player's data the sheet reads (the You store, src/features/profile). */
export interface YouInput {
  inventory: ReadonlyMap<string, number>;
  /** Raw fused counts (not levels). */
  ownedAttributes: ReadonlyMap<string, number>;
  disabledShards: ReadonlySet<string>;
  customRates: Readonly<Record<string, number | undefined>>;
  customPrices: Readonly<Record<PriceSource, ReadonlyMap<string, number>>>;
}

export interface SheetYours {
  /** In the inventory. */
  owned: number;
  /** Shards fused into the attribute (raw; can exceed the cap on imported profiles). */
  fused: number;
  /** Attribute level 0–10 (`fusedCountToTierLevel`). */
  level: number;
  /** Fused shards for level 10 (by rarity). */
  maxFused: number;
  /** Still to fuse for level 10; 0 when maxed. */
  toMax: number;
  maxed: boolean;
  /**
   * The quantity "Calculate" carries, as the calculator's shard picker sets it (`remainingToMax`): what is left to max,
   * the full max when nothing is fused; null once the attribute is maxed (no quantity in the link).
   */
  calculateQuantity: number | null;
  /** Excluded from inventory-aware calculations ("Use in calculations" off). */
  excluded: boolean;
  /** Your Ironman rate (before Hunting Fortune) and rates.json's. */
  customRate: { rate: number; defaultRate: number } | null;
  customPrices: Record<PriceSource, number | null>;
}

export const buildYours = (data: Pick<SheetData, "fusion" | "rates">, id: string, you: YouInput): SheetYours | null => {
  const shard = rawShard(data.fusion, id);
  if (!shard) return null;
  const fused = you.ownedAttributes.get(id) ?? 0;
  const maxFused = maxQuantityForRarity(shard.rarity);
  const maxed = fused >= maxFused;
  const rate = you.customRates[id];
  return {
    owned: you.inventory.get(id) ?? 0,
    fused,
    level: fusedCountToTierLevel(fused, shard.rarity),
    maxFused,
    toMax: Math.max(0, maxFused - fused),
    maxed,
    calculateQuantity: maxed ? null : remainingToMax(shard.rarity, fused),
    excluded: you.disabledShards.has(id),
    customRate: rate !== undefined && rate !== null ? { rate, defaultRate: data.rates[id] ?? 0 } : null,
    customPrices: { buyOrder: you.customPrices.buyOrder.get(id) ?? null, instantBuy: you.customPrices.instantBuy.get(id) ?? null },
  };
};

// ─── Links (the sheet's actions; router paths, features/links) ───────────────────────────────────────

export interface SheetLinks {
  /** The calculator with the shard as target (and the quantity left to max when some are fused). */
  calculate: string;
  /** Recipes, "how to make it". */
  recipes: string;
  /** Recipes, "what it makes". */
  usedIn: string;
  fusionLine: string;
  market: string;
  /** /shards/<slug> (D9). */
  page: string;
}

export const sheetLinks = (shard: Pick<Shard, "name">, calculateQuantity: number | null = null): SheetLinks => ({
  calculate: calculatorLink(shard, calculateQuantity ?? undefined),
  recipes: recipesLink(shard, "out"),
  usedIn: recipesLink(shard, "in"),
  fusionLine: fusionLinesLink(shard),
  market: profitsLink({ shard }),
  page: shardPageLink(shard),
});
