import type { CalculationParams, Shard } from "../types/types";
import type { AcquisitionMethod, ShardSource } from "../data/shardSourceTypes";
import { SHARD_SOURCES } from "../data/shardSources";
import { KUUDRA_DOWNTIME_SECONDS, KUUDRA_RUNS } from "../constants/kuudra";
import { calculateMultipliers } from "./fusionMath";

/*
 * The one place a shard's hourly rate is derived (time mode; in coin mode the "rate" is
 * a Bazaar price and none of this applies). What a shard is and how its base rate was
 * measured lives in data/shardSources.ts; which stat applies to which method lives in
 * MODIFIERS below. Every shard goes through the same fold:
 *
 *   rate = override ?? base × Π(rate steps) × (1 + Σ(fortuneAdd steps) × Π(fortuneMult steps) / 100)
 *
 * and the steps come back as a breakdown, so the UI can explain every number.
 * Revamp PLAN P3.3 / research/revamp-audit/import-and-fortune.md §D.4.
 */

export const KRAKEN_INTERNAL_ID = "SHARD_KRAKEN";
export const CHAMELEON_INTERNAL_ID = "SHARD_CHAMELEON";

/**
 * Methods Hunting Fortune applies to, and with it karma. Fishing and Star Bait
 * catches are unverified (the wiki is silent; Hotspot fishing is affected): kept, as before.
 * Safari (Safari Hunting Fortune only), Honeyhives, Tree-Gift shard items and every non-hunting source don't get it.
 */
export const HUNTING_FORTUNE_METHODS: ReadonlySet<AcquisitionMethod> = new Set<AcquisitionMethod>([
  "black_hole",
  "lasso",
  "net",
  "trap",
  "charm",
  "critter",
  "floor_drop",
  "fishing",
  "star_bait",
]);

/**
 * Whether Hunting Fortune applies to a rate measured with `method`. `null` is a shard with
 * no table entry (no base rate, fusion only): a custom rate on it counts as hunted, as before.
 */
export const getsHuntingFortune = (method: AcquisitionMethod | null): boolean => method === null || HUNTING_FORTUNE_METHODS.has(method);

/** The source of a shard's base rate, by internal id (undefined: no base rate, fusion only). */
export const shardSource = (internalId: string): ShardSource | undefined => SHARD_SOURCES[internalId];

type Rarity = Shard["rarity"];
type LevelKey = "newtLevel" | "salamanderLevel" | "lizardKingLevel" | "leviathanLevel";

/** The attribute that adds Hunting Fortune to shards of one rarity. Not boosted by Echo. */
export interface Karma {
  level: LevelKey;
  perLevel: number;
  shard: string;
  attribute: string;
}

export const KARMA: Readonly<Record<Rarity, Karma | null>> = {
  common: { level: "newtLevel", perLevel: 2, shard: "Newt", attribute: "Decent Karma" },
  uncommon: { level: "salamanderLevel", perLevel: 2, shard: "Salamander", attribute: "Good Karma" },
  rare: { level: "lizardKingLevel", perLevel: 1, shard: "Lizard King", attribute: "Great Karma" },
  epic: { level: "leviathanLevel", perLevel: 1, shard: "Leviathan", attribute: "Excellent Karma" },
  legendary: null,
};

/** Attribute levels go up to 10 ("Max Stats" sets every one to this). */
export const MAX_ATTRIBUTE_LEVEL = 10;

/** Hunting Fortune karma adds to each rarity at level 10 (+20/+20/+10/+10/0). */
export const MAX_KARMA_FORTUNE = Object.fromEntries(
  Object.entries(KARMA).map(([rarity, karma]) => [rarity, karma ? karma.perLevel * MAX_ATTRIBUTE_LEVEL : 0]),
) as Readonly<Record<Rarity, number>>;

/** Hunting Fortune every hunted shard gets, by source, at its maximum (the wiki's 181). */
export const UNIVERSAL_HUNTING_FORTUNE: readonly { bonus: number; source: string }[] = [
  { bonus: 50, source: "HotF 3 perk" },
  { bonus: 50, source: "Hunting level 50" },
  { bonus: 30, source: "David's Cloak (Attribute Stacks 30)" },
  { bonus: 30, source: "Safari Belt (Max Haunted Biome Milestone)" },
  { bonus: 13, source: "Megalith (Sea Serpent + Tiamat max)" },
  { bonus: 4, source: "Safari Belt Mythic Reforge" },
  { bonus: 3, source: "Infernal Kuudra Core" },
  { bonus: 1, source: "Starborn Century Cake" },
];

/** What "Max Stats" sets Hunting Fortune to. */
export const MAX_HUNTING_FORTUNE = UNIVERSAL_HUNTING_FORTUNE.reduce((sum, { bonus }) => sum + bonus, 0);

/**
 * The only Hunting Fortune that counts inside the Critter Safari ("most sources of HF do
 * not apply within the Critter Safari", wiki Hunting Fortune page), at its maximum.
 * `alwaysOn`: gear that is always worn; Hotspots and Eagle pets depend on the moment.
 */
export const SAFARI_HUNTING_FORTUNE: readonly { bonus: number; source: string; alwaysOn: boolean }[] = [
  { bonus: 30, source: "Safari Belt (Max Haunted Biome Milestone)", alwaysOn: true },
  { bonus: 4, source: "Safari Belt Mythic Reforge", alwaysOn: true },
  { bonus: 25, source: "Hunting Hotspot", alwaysOn: false },
  { bonus: 10, source: "Eagle pets (+2.5 each)", alwaysOn: false },
];

/** What "Max Stats" sets Safari Hunting Fortune to: the always-on gear (34 of the wiki's 69). */
export const MAX_SAFARI_HUNTING_FORTUNE = SAFARI_HUNTING_FORTUNE.reduce((sum, { bonus, alwaysOn }) => (alwaysOn ? sum + bonus : sum), 0);

/**
 * The most Python multiplies a black-hole farm limited by both the black hole and mob supply
 * (`limitedBy: "both"`): it helps fully until the mobs run out at +32.5 %, half of its maximum
 * +65 % (Python X with both Echoes). Owner decision D6 follow-up 2026-12-06 ("Option 2"),
 * research/fortune/python-review.md § Partial factor.
 */
export const PYTHON_MIXED_CAP = 1.325;

export type RateStage = "base" | "rate" | "fortuneAdd" | "fortuneMult" | "override";

export type RateStepId =
  "baseRate" | "customRate" | "kraken" | "woodenBait" | "python" | "huntingFortune" | "karma" | "safariFortune" | "kingCobra" | "chameleon";

/** One applied step: `value` is the rate (base), a factor (rate, fortuneMult), fortune added (fortuneAdd) or the new rate (override). */
export interface RateStep {
  id: RateStepId;
  label: string;
  stage: RateStage;
  value: number;
}

export interface RateResult {
  rate: number;
  /** The rate before modifiers: custom rate, else rates.json, else the Kuudra rate for Kraken. */
  base: number;
  /** How the base rate was measured; null for a shard without a table entry. */
  method: AcquisitionMethod | null;
  /** Hunting Fortune applied (after King Cobra); 0 when none applies. */
  fortune: number;
  /** The steps that changed something, in the order they were applied. */
  breakdown: RateStep[];
}

/** What the rate model needs to know about a shard. */
export interface RateShard {
  id: string;
  internal_id: string;
  rarity: Rarity;
}

type Multipliers = ReturnType<typeof calculateMultipliers>;

interface RateContext {
  shard: RateShard;
  source: ShardSource | undefined;
  method: AcquisitionMethod | null;
  params: CalculationParams;
  multipliers: Multipliers;
}

interface Modifier {
  id: RateStepId;
  stage: Exclude<RateStage, "base">;
  appliesTo: (c: RateContext) => boolean;
  value: (c: RateContext) => number;
  label: (c: RateContext) => string;
}

const karmaOf = (c: RateContext): Karma | null => KARMA[c.shard.rarity] ?? null;

/** Python's full speed-up of the capture animation, ×(1 + 5 % × level × Echo). */
const pythonSpeed = (c: RateContext): number => 1 + c.multipliers.pythonMultiplier;
/** Where mob supply also limits the farm, Python stops helping at the cap. */
const pythonCapped = (c: RateContext): boolean => c.source?.limitedBy === "both" && pythonSpeed(c) > PYTHON_MIXED_CAP;

/**
 * Every rule, in the order it is applied. Rate steps multiply the rate, fortuneAdd steps
 * sum the fortune, fortuneMult steps scale that sum; overrides replace the result.
 * Rate and fortune steps only run on a positive rate.
 *
 * No Frog pet: its "+10% shards" perk became a Galatea fishing perk on 2026-08-11, so
 * `frogBonus` (still in old saved forms) changes nothing (audit C11).
 */
export const MODIFIERS: readonly Modifier[] = [
  {
    id: "woodenBait",
    stage: "rate",
    appliesTo: (c) => c.params.noWoodenBait && c.source?.bait !== undefined,
    value: (c) => c.source?.bait?.withoutFactor ?? 1,
    label: () => "No Wooden Bait",
  },
  {
    // Python speeds up the black hole's capture animation, so it only helps where the black hole is
    // the bottleneck: fully when it is, up to PYTHON_MIXED_CAP when mob supply limits too, not at all
    // when only mob supply does (`limitedBy`, D6 follow-up 2026-12-06). Still a flat approximation
    // of each farm's animation share (audit C9).
    id: "python",
    stage: "rate",
    appliesTo: (c) => c.method === "black_hole" && (c.source?.limitedBy === "black_hole" || c.source?.limitedBy === "both"),
    // Math.min keeps a NaN level NaN, as before.
    value: (c) => (c.source?.limitedBy === "both" ? Math.min(pythonSpeed(c), PYTHON_MIXED_CAP) : pythonSpeed(c)),
    label: (c) => `Python ${c.params.pythonLevel} (≈${pythonCapped(c) ? ", capped: mob supply" : ""})`,
  },
  {
    id: "huntingFortune",
    stage: "fortuneAdd",
    appliesTo: (c) => getsHuntingFortune(c.method),
    value: (c) => c.params.hunterFortune,
    label: () => "Hunting Fortune",
  },
  {
    id: "karma",
    stage: "fortuneAdd",
    appliesTo: (c) => getsHuntingFortune(c.method) && karmaOf(c) !== null,
    // `|| 0`: an unset (NaN) level adds nothing, as it always has.
    value: (c) => {
      const karma = karmaOf(c);
      return karma ? karma.perLevel * c.params[karma.level] || 0 : 0;
    },
    label: (c) => {
      const karma = karmaOf(c);
      return karma ? `${karma.shard} ${c.params[karma.level]} (${karma.attribute})` : "";
    },
  },
  {
    // Instead of Hunting Fortune and karma, not on top: inside the Safari only the belt, Hotspots and Eagle pets count.
    id: "safariFortune",
    stage: "fortuneAdd",
    appliesTo: (c) => c.method === "safari",
    // ?? 0: params built before the field existed (old saved forms, other callers) mean none.
    value: (c) => c.params.safariFortune ?? 0,
    label: () => "Safari Hunting Fortune",
  },
  {
    id: "kingCobra",
    stage: "fortuneMult",
    appliesTo: (c) => c.method === "black_hole",
    value: (c) => 1 + c.multipliers.kingCobraMultiplier,
    label: (c) => `King Cobra ${c.params.kingCobraLevel}`,
  },
  {
    id: "chameleon",
    stage: "override",
    appliesTo: (c) => c.params.excludeChameleon && c.shard.internal_id === CHAMELEON_INTERNAL_ID,
    value: () => 0,
    label: () => "Exclude Chameleon",
  },
];

/**
 * Kraken shards per hour from Kuudra runs. Key cost is converted into time at
 * `moneyPerHour`: Infinity ignores it, 0 makes keys effectively unaffordable.
 */
export const kuudraRate = (kuudraTier: string, moneyPerHour: number, customTimeSeconds: number | null): number => {
  const tier = KUUDRA_RUNS[kuudraTier];
  if (!tier) return 0;

  const runTime = customTimeSeconds !== null ? customTimeSeconds : tier.baseTime;
  const totalTime = runTime + KUUDRA_DOWNTIME_SECONDS;

  let costTime: number;
  if (moneyPerHour === Infinity) {
    costTime = 0;
  } else if (moneyPerHour === 0) {
    costTime = 1e12;
  } else {
    costTime = (tier.cost / moneyPerHour) * 3600;
  }
  return tier.multiplier * (3600 / (totalTime + costTime));
};

const BY_STAGE = {
  rate: MODIFIERS.filter((modifier) => modifier.stage === "rate"),
  fortuneAdd: MODIFIERS.filter((modifier) => modifier.stage === "fortuneAdd"),
  fortuneMult: MODIFIERS.filter((modifier) => modifier.stage === "fortuneMult"),
  override: MODIFIERS.filter((modifier) => modifier.stage === "override"),
};

/** A step that changes nothing is left out of the breakdown (×1, +0). */
const isIdentity = (stage: RateStage, value: number): boolean =>
  stage === "fortuneAdd" ? value === 0 : stage === "rate" || stage === "fortuneMult" ? value === 1 : false;

/** A modifier's value if it applies to the shard, else null. */
type ValueOf = (modifier: Modifier) => number | null;

/** `method` overrides how the rate is taken to be measured (a rate report's method); default: the shard's `rateMethod`. */
const contextFor = (shard: RateShard, params: CalculationParams, multipliers: Multipliers, method?: AcquisitionMethod): RateContext => {
  const source = SHARD_SOURCES[shard.internal_id];
  return { shard, source, method: method ?? source?.rateMethod ?? null, params, multipliers };
};

/**
 * Σ(fortuneAdd) × Π(fortuneMult), or null when no fortune applies to the method. A step
 * that changes nothing still takes part, so a NaN elsewhere propagates as it always has.
 */
const foldFortune = (valueOf: ValueOf): number | null => {
  let fortune = 0;
  let applies = false;
  for (const modifier of BY_STAGE.fortuneAdd) {
    const add = valueOf(modifier);
    if (add === null) continue;
    fortune += add;
    applies = true;
  }
  if (!applies) return null;
  for (const modifier of BY_STAGE.fortuneMult) {
    const factor = valueOf(modifier);
    if (factor !== null) fortune *= factor;
  }
  return fortune;
};

/**
 * A shard's hourly rate in time mode, with the steps that produced it. `defaultRate` is
 * its rates.json entry; a custom rate replaces it and still gets every modifier.
 * Pass `multipliers` when rating many shards with the same params.
 * `method` rates the shard as if hunted that way (a rate report for one of its other methods,
 * D16): the modifiers follow it instead of the shard's `rateMethod`; omitted, nothing changes.
 */
export const effectiveRate = (
  shard: RateShard,
  defaultRate: number | undefined,
  params: CalculationParams,
  multipliers: Multipliers = calculateMultipliers(params),
  method?: AcquisitionMethod,
): RateResult => {
  const c = contextFor(shard, params, multipliers, method);
  const breakdown: RateStep[] = [];

  const custom = params.customRates[shard.id];
  let base = custom ?? defaultRate ?? 0;
  const isCustom = custom !== undefined && custom !== null;
  breakdown.push({ id: isCustom ? "customRate" : "baseRate", label: isCustom ? "Custom rate" : "Base rate", stage: "base", value: base });

  if (shard.internal_id === KRAKEN_INTERNAL_ID && base === 0) {
    base = kuudraRate(params.kuudraTier, params.moneyPerHour ?? Infinity, params.customKuudraTime ? params.kuudraTimeSeconds : null);
    breakdown.push({ id: "kraken", label: `Kuudra ${String(params.kuudraTier).toUpperCase()}`, stage: "base", value: base });
  }

  /** Recorded in the breakdown unless it changes nothing. */
  const valueOf: ValueOf = (modifier) => {
    if (!modifier.appliesTo(c)) return null;
    const value = modifier.value(c);
    if (!isIdentity(modifier.stage, value)) breakdown.push({ id: modifier.id, label: modifier.label(c), stage: modifier.stage, value });
    return value;
  };

  let rate = base;
  let fortune = 0;
  if (rate > 0) {
    for (const modifier of BY_STAGE.rate) {
      const factor = valueOf(modifier);
      if (factor !== null) rate *= factor;
    }
    const folded = foldFortune(valueOf);
    if (folded !== null) {
      fortune = folded;
      rate = rate * (1 + fortune / 100);
    }
  }

  for (const modifier of BY_STAGE.override) {
    const value = valueOf(modifier);
    if (value !== null) rate = value;
  }

  return { rate, base, method: c.method, fortune, breakdown };
};

/**
 * The Hunting Fortune the model applies to this shard (karma and King Cobra included),
 * whatever its rate; 0 when its method gets none. E.g. how many shards one bait brings.
 */
export const huntingFortune = (shard: RateShard, params: CalculationParams, multipliers: Multipliers = calculateMultipliers(params)): number => {
  const c = contextFor(shard, params, multipliers);
  return foldFortune((modifier) => (modifier.appliesTo(c) ? modifier.value(c) : null)) ?? 0;
};
