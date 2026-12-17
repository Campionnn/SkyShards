import { DEFAULT_CALCULATION_PARAMS } from "../../constants/calculator";
import type { AcquisitionMethod, ShardSource } from "../../data/shardSourceTypes";
import { SHARD_SOURCES } from "../../data/shardSources";
import { effectiveRate, HUNTING_FORTUNE_METHODS, KARMA, type RateShard } from "../../services/rateModel";
import type { CalculationParams } from "../../types/types";

/*
 * "Report my rate" (D16, docs/revamp/rate-reports.md): what a report is, which shards and methods take one,
 * the stats it carries and how it becomes a base rate. Pure; shared by the report dialog, the review script
 * (scripts/rate-review.ts) and the export the API validates against (scripts/export-shard-sources.ts →
 * SkyShards-API data/shard-sources.json). The API repeats REPORT_LIMITS: change both together.
 */

/** Methods a report can be for: hunting (Hunting Fortune applies) and Critter Safari. Never shop, collection, Kuudra… (Q2). */
export const REPORT_METHODS: readonly AcquisitionMethod[] = [
  "black_hole",
  "charm",
  "lasso",
  "trap",
  "net",
  "critter",
  "floor_drop",
  "fishing",
  "star_bait",
  "safari",
];

const REPORTABLE: ReadonlySet<AcquisitionMethod> = new Set(REPORT_METHODS);

/** Bounds a report must meet; the API checks the same numbers. */
export const REPORT_LIMITS = {
  /** A session shorter than this is too noisy. */
  minMinutes: 10,
  maxMinutes: 24 * 60,
  maxShards: 100_000,
  maxPerHour: 50_000,
  /** The multiplier the reporter's stats give (M): outside this, the stats are nonsense. */
  minMultiplier: 0.04,
  maxMultiplier: 8,
  /** A base further than this factor from today's is kept but flagged ("far"). */
  farFactor: 20,
} as const;

/** Stats a report can carry: the calculator's own param names. */
export type ReportStatKey =
  | "hunterFortune"
  | "safariFortune"
  | "newtLevel"
  | "salamanderLevel"
  | "lizardKingLevel"
  | "leviathanLevel"
  | "pythonLevel"
  | "kingCobraLevel"
  | "seaSerpentLevel"
  | "tiamatLevel";

/** One field of "Your stats for this method"; `woodenBait` is the bait shards' yes/no. */
export type ReportField = ReportStatKey | "woodenBait";

export const STAT_BOUNDS: Readonly<Record<ReportStatKey, { min: number; max: number }>> = {
  hunterFortune: { min: 0, max: 1000 },
  safariFortune: { min: 0, max: 500 },
  newtLevel: { min: 0, max: 10 },
  salamanderLevel: { min: 0, max: 10 },
  lizardKingLevel: { min: 0, max: 10 },
  leviathanLevel: { min: 0, max: 10 },
  pythonLevel: { min: 0, max: 10 },
  kingCobraLevel: { min: 0, max: 10 },
  seaSerpentLevel: { min: 0, max: 10 },
  tiamatLevel: { min: 0, max: 10 },
};

/** The stats as sent: the fields the method asks for, nothing else. */
export type ReportStats = Partial<Record<ReportStatKey, number>> & { woodenBait?: boolean };

/**
 * The methods a shard takes reports for, its base rate's method first, then the hunting methods its lore also
 * lists. Empty when it takes none: no base rate (fusion only, rate 0) or a base that isn't hunted (Q2).
 */
export const reportMethods = (internalId: string, defaultRate: number | undefined): AcquisitionMethod[] => {
  const source = SHARD_SOURCES[internalId];
  if (!source || !(defaultRate !== undefined && defaultRate > 0) || !REPORTABLE.has(source.rateMethod)) return [];
  return [...new Set([source.rateMethod, ...(source.alsoFrom ?? []).filter((method) => REPORTABLE.has(method))])];
};

/**
 * The stats a report for `method` asks for: what the rate model reads for it (Hunting Fortune + the karma of the
 * shard's rarity; a black hole adds Python, King Cobra and the two Echoes; Safari only Safari Hunting Fortune) plus
 * "used Wooden Bait" when a bait shard is fished. Python is asked on every black-hole report even where the model
 * doesn't apply it: raw data for the Python refit (C9).
 */
export const reportFields = (
  shard: RateShard,
  method: AcquisitionMethod,
  source: ShardSource | undefined = SHARD_SOURCES[shard.internal_id],
): ReportField[] => {
  const fields: ReportField[] = [];
  if (method === "safari") fields.push("safariFortune");
  else if (HUNTING_FORTUNE_METHODS.has(method)) {
    fields.push("hunterFortune");
    const karma = KARMA[shard.rarity];
    if (karma) fields.push(karma.level);
  }
  if (method === "black_hole") fields.push("pythonLevel", "kingCobraLevel", "seaSerpentLevel", "tiamatLevel");
  // Bait only matters when the shard is fished (a trap report on a bait shard has no bait to ask about).
  if (source?.bait && (method === "fishing" || method === "star_bait")) fields.push("woodenBait");
  return fields;
};

/** The calculator's values for `fields` (the dialog's prefill): from the calculator settings, so from the import. */
export const statsFromParams = (params: CalculationParams, fields: readonly ReportField[]): ReportStats => {
  const stats: ReportStats = {};
  for (const field of fields) {
    if (field === "woodenBait") stats.woodenBait = !params.noWoodenBait;
    else {
      const value = Number(params[field] ?? 0);
      stats[field] = Number.isFinite(value) ? value : 0;
    }
  }
  return stats;
};

/** Calculation params holding only the report's stats (everything else neutral: no custom rate, no Chameleon rule). */
export const paramsFromStats = (stats: ReportStats): CalculationParams => {
  const params: CalculationParams = { ...DEFAULT_CALCULATION_PARAMS, customRates: {}, excludeChameleon: false, rateAsCoinValue: false };
  for (const key of Object.keys(STAT_BOUNDS) as ReportStatKey[]) {
    const value = stats[key];
    if (typeof value === "number" && Number.isFinite(value)) params[key] = value;
  }
  params.noWoodenBait = stats.woodenBait === false;
  return params;
};

/**
 * M: how many times the base rate the reporter's stats give with `method` — the calculator's own effectiveRate on a
 * base of 1 (D16 Q4: a report becomes a true base, measured ÷ M).
 */
export const reportMultiplier = (shard: RateShard, method: AcquisitionMethod, stats: ReportStats): number =>
  effectiveRate(shard, 1, paramsFromStats(stats), undefined, method).rate;

/** What the player typed: a session ("N shards in H h M min", the default) or a known rate per hour. */
export type Measurement = { kind: "session"; shards: number; minutes: number } | { kind: "rate"; perHour: number };

/** Shards per hour from a measurement; NaN when it isn't a usable number. */
export const perHourOf = (m: Measurement): number => (m.kind === "session" ? (m.minutes > 0 ? (m.shards / m.minutes) * 60 : NaN) : m.perHour);

/** A reason the measurement can't be sent, or null. Words for the dialog's field hint. */
export const measurementProblem = (m: Measurement): string | null => {
  if (m.kind === "session") {
    if (!Number.isFinite(m.shards) || m.shards < 1 || !Number.isInteger(m.shards)) return "Enter how many shards you got.";
    if (m.shards > REPORT_LIMITS.maxShards) return `At most ${REPORT_LIMITS.maxShards.toLocaleString("en-US")} shards.`;
    if (!Number.isFinite(m.minutes) || m.minutes < REPORT_LIMITS.minMinutes) return `Report a session of ${REPORT_LIMITS.minMinutes} minutes or more.`;
    if (m.minutes > REPORT_LIMITS.maxMinutes) return "Report a session of 24 hours or less.";
  } else if (!Number.isFinite(m.perHour) || m.perHour <= 0) return "Enter your rate per hour.";
  const perHour = perHourOf(m);
  if (perHour > REPORT_LIMITS.maxPerHour) return `That's over ${REPORT_LIMITS.maxPerHour.toLocaleString("en-US")} per hour.`;
  return null;
};

/** The base a report counts as: measured per hour ÷ M. */
export const baseOf = (perHour: number, multiplier: number): number => perHour / multiplier;

/**
 * Today's base a report for `method` is compared with: the rates.json base, but only for the method it was measured
 * with. Another method has no base today (Ghost by Charm runs ~20× below its black-hole base), so null: never "far".
 */
export const todayBaseFor = (internalId: string, method: AcquisitionMethod, defaultRate: number | undefined): number | null =>
  SHARD_SOURCES[internalId]?.rateMethod === method && defaultRate !== undefined && defaultRate > 0 ? defaultRate : null;

/** A base more than REPORT_LIMITS.farFactor× away from today's is kept but flagged. No base today (null): never far. */
export const isFarFromToday = (base: number, todayBase: number | null): boolean =>
  todayBase !== null && todayBase > 0 && Number.isFinite(base) && (base > todayBase * REPORT_LIMITS.farFactor || base * REPORT_LIMITS.farFactor < todayBase);
