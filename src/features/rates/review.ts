import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { SHARD_SOURCES } from "../../data/shardSources";
import { MAX_HUNTING_FORTUNE, MAX_SAFARI_HUNTING_FORTUNE, type RateShard } from "../../services/rateModel";
import { isFarFromToday, reportMethods, reportMultiplier, todayBaseFor, type ReportStats } from "./reportModel";

/*
 * The owner's review of "Report my rate" reports (D16 phase C, docs/revamp/rate-reports.md §3–§4,
 * research/rate-reports/contract.md §5): moderated player reports in, one row per shard × method out, with the
 * proposed new base where the rules allow one. Pure: scripts/rate-review.ts fetches the admin dump, calls
 * `buildReview` and writes the files (reviewFormat.ts). Every report is re-normalised with today's rate model
 * (`reportMultiplier`), never with the multiplier the client sent: raw numbers + stats are stored so a model change
 * re-normalises old reports.
 */

/** One row of `GET /skyshards/admin/rates/reports` (contract §3 "AdminReport"): a Report + what moderation sees. */
export interface AdminReport {
  id: string;
  /** Internal id (`SHARD_GHOST`). */
  shard: string;
  method: string;
  /** Null for a "rate" measurement. */
  shards: number | null;
  minutes: number | null;
  /** The server's own value: shards ÷ minutes × 60 for a session. */
  perHour: number;
  /** perHour ÷ the client's multiplier (provisional). */
  base: number;
  multiplier: number;
  stats: ReportStats;
  gear?: { tool: string } | null;
  /** Unix seconds. */
  createdAt: number;
  changeableUntil?: number;
  nextReportAt?: number;
  user: { id: string; username: string; global_name?: string | null; banned: boolean; muted: boolean };
  /** Salted IP hash; null once purged (30 days). */
  ipHash: string | null;
  hidden: boolean;
  deletedAt: number | null;
  flagged?: boolean;
  flags?: string[];
  build?: string;
  /** The M the site computed when the report was sent. */
  clientMultiplier?: number;
  /** The API's own "latest counted report" mark; the review decides for itself. */
  countsFor?: boolean;
}

/** A balance-change cutoff (`GET /skyshards/admin/rates/cutoffs`): reports before `since` stop counting. */
export interface RateCutoff {
  id?: number;
  /** Internal id, or null for every shard. */
  shard: string | null;
  /** Unix seconds. */
  since: number;
  note?: string;
  createdAt?: number;
}

/** The admin list's body (`{reports, total}`), plus the cutoffs when the dump carries them. */
export interface AdminDump {
  reports: AdminReport[];
  total?: number;
  cutoffs?: RateCutoff[];
}

/** What the review needs to know about a shard: fusion-data's `shards` entries, keyed by display id. */
export interface ReviewShard {
  internal_id: string;
  name: string;
  rarity: RateShard["rarity"];
}

/** The review rules (owner decision Q6). */
export const REVIEW_RULES = {
  /** Players (one vote each: their latest counted report) a proposal needs; log-MAD flags need as many. */
  minPlayers: 5,
  /** Distinct IP hashes behind them (a purged hash is its own group). */
  minIpGroups: 3,
  /** Older reports stop counting. */
  maxAgeDays: 365,
  /** Flag beyond this many scaled MADs of log(base) from the median. */
  madLimit: 3,
  /** MAD → σ for normal data. */
  madScale: 1.4826,
  /** Propose only when the median moves the base by at least this much. */
  minChange: 0.15,
  /** The client's M and the review's may differ by this much before a report is marked. */
  multiplierTolerance: 0.01,
  /** "Base holds stats?": today ÷ proposed within this of the Max Stats M… */
  holdsStatsTolerance: 0.25,
  /** …or above this. */
  holdsStatsAbove: 2,
} as const;

/** The calculator's Max Stats button (CalculatorForm: HF 181, Safari HF 34, every level 10) + Wooden Bait. */
export const MAX_STATS: ReportStats = {
  hunterFortune: MAX_HUNTING_FORTUNE,
  safariFortune: MAX_SAFARI_HUNTING_FORTUNE,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 10,
  leviathanLevel: 10,
  pythonLevel: 10,
  kingCobraLevel: 10,
  seaSerpentLevel: 10,
  tiamatLevel: 10,
  woodenBait: true,
};

/** Why a report doesn't count. */
export type IgnoreReason =
  | "unknownShard"
  | "notReportable"
  | "deleted"
  | "hidden"
  | "banned"
  | "muted"
  | "beforeSince"
  | "tooOld"
  | "beforeCutoff"
  | "noBait"
  | "badMeasurement"
  | "superseded";

export const IGNORE_REASONS: Readonly<Record<IgnoreReason, string>> = {
  unknownShard: "unknown shard",
  notReportable: "shard × method takes no reports",
  deleted: "deleted",
  hidden: "hidden",
  banned: "user banned",
  muted: "user muted",
  beforeSince: "before --since",
  tooOld: `older than ${REVIEW_RULES.maxAgeDays} days`,
  beforeCutoff: "before the balance cutoff",
  noBait: "bait shard fished without Wooden Bait",
  badMeasurement: "no usable rate or multiplier",
  superseded: "a newer report of the same player counts",
};

export interface IgnoredReport {
  id: string;
  shard: string;
  method: string;
  userId: string;
  reason: IgnoreReason;
}

/** A counted report (each player's latest eligible one), re-normalised. */
export interface ReviewedReport {
  id: string;
  userId: string;
  /** Discord display name, else username: for the owner's eyes only (the review stays local). */
  user: string;
  ipHash: string | null;
  perHour: number;
  /** The M the site sent. */
  clientMultiplier: number;
  /** Today's M from the stored stats. */
  multiplier: number;
  /** |M ÷ client M − 1| > 1 %: the model (or the client) changed since. */
  mismatch: boolean;
  /** perHour ÷ multiplier. */
  base: number;
  createdAt: number;
  /** More than 20× from today's base. */
  far: boolean;
  /** Left out of the proposal: beyond the log-MAD limit (≥ 5 players), or far (fewer). */
  flag: "logMad" | "far" | null;
}

/** Why a row has no proposal. */
export type RowStatus = "proposed" | "smallChange" | "fewPlayers" | "fewIpGroups" | "otherMethod" | "noReports";

export const ROW_STATUS: Readonly<Record<RowStatus, string>> = {
  proposed: "proposed",
  smallChange: `|Δ| < ${REVIEW_RULES.minChange * 100} %`,
  fewPlayers: `< ${REVIEW_RULES.minPlayers} players`,
  fewIpGroups: `< ${REVIEW_RULES.minIpGroups} IP groups`,
  otherMethod: "information only",
  noReports: "no counted reports",
};

export interface ReviewRow {
  internalId: string;
  /** Display id (rates.json's key). */
  id: string;
  name: string;
  rarity: RateShard["rarity"];
  method: AcquisitionMethod;
  /** The method today's base is measured with; only it gets a proposal. */
  rateMethod: AcquisitionMethod;
  /** rates.json today. */
  today: number;
  /** Counted players (one latest report each). */
  players: number;
  ipGroups: number;
  /** Players left after flags: the median's sample. */
  used: number;
  usedIpGroups: number;
  flagged: number;
  median: number | null;
  p25: number | null;
  p75: number | null;
  /** median ÷ today − 1. */
  change: number | null;
  /** Newest month (YYYY-MM, UTC) among the used reports. */
  newest: string | null;
  status: RowStatus;
  /** The new base (rounded) when status is "proposed". */
  proposed: number | null;
  /** M at Max Stats for this shard × method. */
  maxStatsMultiplier: number;
  /** today ÷ median. */
  todayOverMedian: number | null;
  /** Today's base looks like it already holds stats (Q4: it drops in review). */
  holdsStats: boolean;
  /** Counted reports whose client M differs from today's by > 1 %. */
  mismatches: number;
  /** Counted reports, lowest base first. */
  reports: ReviewedReport[];
  /** Reports of this shard × method that don't count, by reason. */
  ignored: Partial<Record<IgnoreReason, number>>;
}

export interface Review {
  /** The review's day (YYYY-MM-DD, UTC). */
  date: string;
  rules: typeof REVIEW_RULES;
  /** Unix seconds; reports before it were not asked for. */
  since: number | null;
  cutoffs: RateCutoff[];
  totals: { reports: number; counted: number; players: number; ignored: number; rows: number; proposed: number; mismatches: number };
  /** Proposed rows first, then by |Δ| (largest first). */
  rows: ReviewRow[];
  ignored: IgnoredReport[];
}

export interface ReviewInput {
  reports: readonly AdminReport[];
  /** fusion-data.json `shards`. */
  shards: Readonly<Record<string, ReviewShard>>;
  /** rates.json. */
  rates: Readonly<Record<string, number>>;
  today: Date;
  cutoffs?: readonly RateCutoff[];
  /** Unix seconds. */
  since?: number | null;
}

const DAY = 86_400;

/** Linear-interpolated quantile (type 7) of ascending values. */
export const quantile = (sorted: readonly number[], q: number): number => {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
};

const ascending = (values: readonly number[]): number[] => [...values].sort((a, b) => a - b);
const median = (values: readonly number[]): number => quantile(ascending(values), 0.5);

/** A rate the way rates.json writes them: whole numbers from 100, else 3 significant figures. */
export const roundRate = (rate: number): number => (Math.abs(rate) >= 100 ? Math.round(rate) : Number(rate.toPrecision(3)));

export const monthOf = (unixSeconds: number): string => new Date(unixSeconds * 1000).toISOString().slice(0, 7);

/** Distinct IP hashes; each purged (null) hash is its own group. */
export const ipGroups = (reports: readonly { ipHash: string | null }[]): number => {
  const hashes = new Set<string>();
  let purged = 0;
  for (const { ipHash } of reports) {
    if (ipHash === null) purged++;
    else hashes.add(ipHash);
  }
  return hashes.size + purged;
};

/**
 * Indexes of the bases beyond `madLimit` × 1.4826 × MAD of log(base) from the median log. Only with at least
 * `minPlayers` bases; a MAD of 0 (most reports identical) flags nothing.
 */
export const logMadOutliers = (bases: readonly number[]): Set<number> => {
  const flagged = new Set<number>();
  if (bases.length < REVIEW_RULES.minPlayers) return flagged;
  const logs = bases.map((base) => Math.log(base));
  const center = median(logs);
  const mad = median(logs.map((value) => Math.abs(value - center)));
  const limit = REVIEW_RULES.madLimit * REVIEW_RULES.madScale * mad;
  if (!(limit > 0)) return flagged;
  logs.forEach((value, index) => {
    if (Math.abs(value - center) > limit) flagged.add(index);
  });
  return flagged;
};

/** "Base holds stats?": today ÷ the reported base close to the Max Stats M, or above 2. */
export const holdsStats = (todayOverMedian: number | null, maxStatsMultiplier: number): boolean =>
  todayOverMedian !== null &&
  (todayOverMedian > REVIEW_RULES.holdsStatsAbove || Math.abs(todayOverMedian / maxStatsMultiplier - 1) <= REVIEW_RULES.holdsStatsTolerance);

const isBaitFishing = (internalId: string, method: string): boolean =>
  SHARD_SOURCES[internalId]?.bait !== undefined && (method === "fishing" || method === "star_bait");

/** The latest cutoff that applies to a shard (its own or a global one), or -Infinity. */
const cutoffFor = (cutoffs: readonly RateCutoff[], internalId: string): number =>
  cutoffs.reduce((latest, cutoff) => (cutoff.shard === null || cutoff.shard === internalId ? Math.max(latest, cutoff.since) : latest), -Infinity);

/** Why a report of a reportable shard × method doesn't count (contract §3 + the bait rule), or null. */
const ineligible = (
  report: AdminReport,
  method: AcquisitionMethod,
  multiplier: number,
  window: { since: number | null; oldest: number; cutoff: number },
): IgnoreReason | null => {
  if (report.deletedAt !== null && report.deletedAt !== undefined) return "deleted";
  if (report.hidden) return "hidden";
  if (report.user.banned) return "banned";
  if (report.user.muted) return "muted";
  if (window.since !== null && report.createdAt < window.since) return "beforeSince";
  if (report.createdAt < window.oldest) return "tooOld";
  if (report.createdAt <= window.cutoff) return "beforeCutoff";
  // No Wooden Bait keeps 5 % of the rate: dividing that out would amplify noise 20× (design §2).
  if (isBaitFishing(report.shard, method) && report.stats?.woodenBait !== true) return "noBait";
  const usable = (value: number) => value > 0 && Number.isFinite(value);
  if (!usable(report.perHour) || !usable(multiplier)) return "badMeasurement";
  return null;
};

const byChange = (a: ReviewRow, b: ReviewRow): number => {
  const proposedFirst = Number(b.status === "proposed") - Number(a.status === "proposed");
  if (proposedFirst) return proposedFirst;
  const change = (row: ReviewRow) => (row.change === null ? -1 : Math.abs(row.change));
  return change(b) - change(a) || a.name.localeCompare(b.name) || a.method.localeCompare(b.method);
};

interface Candidate {
  report: AdminReport;
  internalId: string;
  method: AcquisitionMethod;
  multiplier: number;
}

/** Builds the review: eligibility (contract §3), latest report per player, re-normalised bases, flags, proposals. */
export const buildReview = ({ reports, shards, rates, today, cutoffs = [], since = null }: ReviewInput): Review => {
  const todaySeconds = today.getTime() / 1000;
  const oldest = todaySeconds - REVIEW_RULES.maxAgeDays * DAY;
  const byInternal = new Map(Object.entries(shards).map(([id, shard]) => [shard.internal_id, { id, ...shard }]));
  const rateShard = (internalId: string): RateShard => {
    const shard = byInternal.get(internalId)!;
    return { id: shard.id, internal_id: internalId, rarity: shard.rarity };
  };

  const ignored: IgnoredReport[] = [];
  const ignore = (report: AdminReport, reason: IgnoreReason) =>
    ignored.push({ id: report.id, shard: report.shard, method: report.method, userId: report.user.id, reason });
  const rowKey = (internalId: string, method: string) => `${internalId}\u0000${method}`;
  /** Every reportable shard × method seen in the dump gets a row, even when nothing of it counts. */
  const seen = new Map<string, { internalId: string; method: AcquisitionMethod }>();

  // 1. Eligibility, report by report.
  const latest = new Map<string, Candidate>();
  for (const report of reports) {
    const shard = byInternal.get(report.shard);
    if (!shard) {
      ignore(report, "unknownShard");
      continue;
    }
    const method = reportMethods(report.shard, rates[shard.id]).find((m) => m === report.method);
    if (!method) {
      ignore(report, "notReportable");
      continue;
    }
    seen.set(rowKey(report.shard, method), { internalId: report.shard, method });
    const multiplier = reportMultiplier(rateShard(report.shard), method, report.stats ?? {});
    const reason = ineligible(report, method, multiplier, { since, oldest, cutoff: cutoffFor(cutoffs, report.shard) });
    if (reason) {
      ignore(report, reason);
      continue;
    }
    // 2. One vote per player per shard × method: the latest eligible report.
    const key = `${rowKey(report.shard, method)}\u0000${report.user.id}`;
    const previous = latest.get(key);
    const candidate: Candidate = { report, internalId: report.shard, method, multiplier };
    if (!previous) latest.set(key, candidate);
    else if (report.createdAt >= previous.report.createdAt) {
      ignore(previous.report, "superseded");
      latest.set(key, candidate);
    } else ignore(report, "superseded");
  }

  const counted = new Map<string, Candidate[]>();
  for (const candidate of latest.values()) {
    const key = rowKey(candidate.internalId, candidate.method);
    counted.set(key, [...(counted.get(key) ?? []), candidate]);
  }
  const ignoredByRow = new Map<string, Partial<Record<IgnoreReason, number>>>();
  for (const { shard, method, reason } of ignored) {
    const key = rowKey(shard, method);
    if (!seen.has(key)) continue;
    const counts = ignoredByRow.get(key) ?? {};
    counts[reason] = (counts[reason] ?? 0) + 1;
    ignoredByRow.set(key, counts);
  }

  // 3. One row per shard × method.
  const rows = [...seen.entries()].map(([key, { internalId, method }]): ReviewRow => {
    const shard = byInternal.get(internalId)!;
    const today = rates[shard.id];
    const rateMethod = SHARD_SOURCES[internalId].rateMethod;
    const candidates = counted.get(key) ?? [];
    const reviewed = candidates
      .map(({ report, multiplier }): ReviewedReport => {
        const clientMultiplier = report.clientMultiplier ?? report.multiplier;
        const base = report.perHour / multiplier;
        return {
          id: report.id,
          userId: report.user.id,
          user: report.user.global_name || report.user.username,
          ipHash: report.ipHash,
          perHour: report.perHour,
          clientMultiplier,
          multiplier,
          mismatch: !(clientMultiplier > 0) || Math.abs(multiplier / clientMultiplier - 1) > REVIEW_RULES.multiplierTolerance,
          base,
          createdAt: report.createdAt,
          // Only against the base rate's own method: another method has no base today.
          far: isFarFromToday(base, todayBaseFor(internalId, method, today)),
          flag: null,
        };
      })
      .sort((a, b) => a.base - b.base || a.createdAt - b.createdAt);

    // Outliers: log-MAD with enough players, else only the 20× rule (design §3).
    if (reviewed.length >= REVIEW_RULES.minPlayers) {
      for (const index of logMadOutliers(reviewed.map((r) => r.base))) reviewed[index].flag = "logMad";
    } else for (const report of reviewed) if (report.far) report.flag = "far";

    const used = reviewed.filter((report) => report.flag === null);
    const bases = used.map((report) => report.base); // ascending already
    const med = bases.length ? quantile(bases, 0.5) : null;
    const usedIpGroups = ipGroups(used);
    const change = med === null ? null : med / today - 1;
    const maxStatsMultiplier = reportMultiplier(rateShard(internalId), method, MAX_STATS);
    const todayOverMedian = med === null || !(med > 0) ? null : today / med;
    const status: RowStatus =
      reviewed.length === 0
        ? "noReports"
        : method !== rateMethod
          ? "otherMethod"
          : used.length < REVIEW_RULES.minPlayers
            ? "fewPlayers"
            : usedIpGroups < REVIEW_RULES.minIpGroups
              ? "fewIpGroups"
              : change === null || Math.abs(change) < REVIEW_RULES.minChange
                ? "smallChange"
                : "proposed";
    return {
      internalId,
      id: shard.id,
      name: shard.name,
      rarity: shard.rarity,
      method,
      rateMethod,
      today,
      players: reviewed.length,
      ipGroups: ipGroups(reviewed),
      used: used.length,
      usedIpGroups,
      flagged: reviewed.length - used.length,
      median: med,
      p25: bases.length ? quantile(bases, 0.25) : null,
      p75: bases.length ? quantile(bases, 0.75) : null,
      change,
      newest: used.length ? monthOf(Math.max(...used.map((report) => report.createdAt))) : null,
      status,
      proposed: status === "proposed" && med !== null ? roundRate(med) : null,
      maxStatsMultiplier,
      todayOverMedian,
      holdsStats: holdsStats(todayOverMedian, maxStatsMultiplier),
      mismatches: reviewed.filter((report) => report.mismatch).length,
      reports: reviewed,
      ignored: ignoredByRow.get(key) ?? {},
    };
  });
  rows.sort(byChange);

  const countedReports = [...latest.values()];
  return {
    date: today.toISOString().slice(0, 10),
    rules: REVIEW_RULES,
    since,
    cutoffs: [...cutoffs],
    totals: {
      reports: reports.length,
      counted: countedReports.length,
      players: new Set(countedReports.map(({ report }) => report.user.id)).size,
      ignored: ignored.length,
      rows: rows.length,
      proposed: rows.filter((row) => row.status === "proposed").length,
      mismatches: rows.reduce((sum, row) => sum + row.mismatches, 0),
    },
    rows,
    ignored,
  };
};
