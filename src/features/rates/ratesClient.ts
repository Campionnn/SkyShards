// The site's calls to SkyShards-API for "Report my rate" (D16, research/rate-reports/contract.md §3–§4).
//
// Public: how many players reported each shard, from GET /skyshards/rates/summary (unauthenticated, Cache-Control
// max-age=300). v1 shows only "N players reported" (Q5 a); medians come in phase D. One copy per page: the first caller
// starts the request, every caller meanwhile shares it, and the answer is reused for 300 s (the API's max-age) before
// the next caller fetches again. A failure answers null and is not retried for a minute, so a down server isn't asked on
// every sheet open. The summary calls never throw. No React in here: a hook can read the snapshot and subscribe
// (useSyncExternalStore).
//
// Yours (logged in, through features/auth apiFetch: Bearer token, a 401 drops it, a 403 marks the account banned):
// your latest reports, send, delete. These throw ApiError (status, code, retryAfter, errors) for the dialog to map to
// the mockup's words. A successful send or delete refetches the summary at once, past the browser's HTTP cache, so the
// sheet's "N players reported" follows (no optimistic count: whether a report adds a player depends on the player's
// other reports and on moderation, which only the server knows).

import { ApiError, apiFetch } from "../auth/authService";
import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import type { RateShard } from "../../services/rateModel";
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { reportFields, reportMultiplier, STAT_BOUNDS, type Measurement, type ReportStatKey, type ReportStats } from "./reportModel";

/** The API's max-age: an answer is reused this long. */
export const SUMMARY_MAX_AGE_MS = 300_000;
/** After a failed request, callers get null this long before the next attempt. */
export const SUMMARY_RETRY_MS = 60_000;
/** Budget for the request (the sheet shows nothing until it answers, so keep it short). */
export const SUMMARY_TIMEOUT_MS = 5_000;

/** Counted players (one vote each) and the newest month of their reports. */
export interface ReportCount {
  players: number;
  /** YYYY-MM, null when the API sent none. */
  month: string | null;
}

/** A shard: distinct players over all its methods, and per method. */
export interface ShardReportCount extends ReportCount {
  methods: Partial<Record<AcquisitionMethod, ReportCount>>;
}

export interface RatesSummary {
  /** Unix seconds when the API computed it; null when it sent none. */
  updated: number | null;
  /** By internal id; only shards with at least one counted player. */
  shards: Record<string, ShardReportCount>;
}

export interface SummaryDeps {
  /** Default: the global fetch. */
  fetch?: typeof fetch;
  /** API origin; default SKYSHARDS_API_BASE ("/api" in dev through the Vite proxy, else https://api.skyshards.com). */
  api?: string;
  /** Default Date.now (tests move the clock). */
  now?: () => number;
  /** Overrides SUMMARY_TIMEOUT_MS (tests). */
  timeoutMs?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const countOf = (value: unknown): ReportCount | null => {
  if (!isRecord(value)) return null;
  const { players, month } = value;
  if (typeof players !== "number" || !Number.isInteger(players) || players < 0) return null;
  return { players, month: typeof month === "string" && MONTH.test(month) ? month : null };
};

/** The summary body, or null when it isn't one; a malformed shard or method entry is left out. */
export const parseRatesSummary = (body: unknown): RatesSummary | null => {
  if (!isRecord(body) || !isRecord(body.shards)) return null;
  const shards: Record<string, ShardReportCount> = {};
  for (const [internalId, value] of Object.entries(body.shards)) {
    const count = countOf(value);
    if (!count || !isRecord(value)) continue;
    const methods: Partial<Record<AcquisitionMethod, ReportCount>> = {};
    if (isRecord(value.methods))
      for (const [method, methodValue] of Object.entries(value.methods)) {
        const methodCount = countOf(methodValue);
        if (methodCount) methods[method as AcquisitionMethod] = methodCount;
      }
    shards[internalId] = { ...count, methods };
  }
  return { updated: isNumber(body.updated) ? body.updated : null, shards };
};

/** Players who reported the shard (any method), or with `method` only; 0 when nobody did or the summary isn't there. */
export const playersFor = (summary: RatesSummary | null, internalId: string, method?: AcquisitionMethod): number => {
  const shard = summary?.shards[internalId];
  if (!shard) return 0;
  return method ? (shard.methods[method]?.players ?? 0) : shard.players;
};

/** The shard's counts, or null when nobody reported it (or the summary isn't there). */
export const reportCountFor = (summary: RatesSummary | null, internalId: string): ShardReportCount | null => summary?.shards[internalId] ?? null;

let summary: RatesSummary | null = null;
/** When the current answer (or failure) stops being reused (ms since the epoch). */
let validUntil = -Infinity;
let pending: Promise<RatesSummary | null> | null = null;
/** Bumped by every request and invalidation: an answer that isn't the latest request's is dropped. */
let generation = 0;
/** After a send or delete: ask past the browser's HTTP cache (the API's max-age=300) until an answer arrives. */
let revalidate = false;
const listeners = new Set<() => void>();

/** One GET within the budget: the parsed body, or null (network, timeout, non-200, a body that isn't a summary). */
const request = async (deps: SummaryDeps, cache: RequestCache): Promise<RatesSummary | null> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, deps.timeoutMs ?? SUMMARY_TIMEOUT_MS);
  });
  const doFetch = deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const url = `${(deps.api ?? SKYSHARDS_API_BASE).replace(/\/+$/, "")}/skyshards/rates/summary`;
  const attempt = (async () => {
    const response = await doFetch(url, { credentials: "omit", cache, signal: controller.signal });
    return response.status === 200 ? parseRatesSummary(await response.json()) : null;
  })().catch(() => null);
  try {
    return await Promise.race([attempt, expired]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * The summary: the cached one while it is fresh, else one shared request. When a refresh fails the last good answer
 * stays; with none, it resolves null (callers show nothing). Never rejects.
 */
export const loadRatesSummary = (deps: SummaryDeps = {}): Promise<RatesSummary | null> => {
  const now = deps.now ?? Date.now;
  if (pending) return pending;
  if (now() < validUntil) return Promise.resolve(summary);
  const mine = ++generation;
  const promise = request(deps, revalidate ? "no-cache" : "default").then((answer) => {
    if (mine !== generation) return summary; // an invalidation came after this request started
    pending = null;
    if (answer) {
      summary = answer;
      validUntil = now() + SUMMARY_MAX_AGE_MS;
      revalidate = false;
      for (const listener of listeners) listener();
    } else validUntil = now() + SUMMARY_RETRY_MS; // keeps the last good answer, if any
    return summary;
  });
  pending = promise;
  return promise;
};

/**
 * Forget the cached summary (a report was sent or deleted) and fetch it again now, past the HTTP cache; subscribers
 * hear when it arrives. Never rejects.
 */
export const refreshRatesSummary = (deps: SummaryDeps = {}): Promise<RatesSummary | null> => {
  generation++;
  pending = null;
  validUntil = -Infinity;
  revalidate = true;
  return loadRatesSummary(deps);
};

/** The last good summary, or null before one arrived. */
export const ratesSummarySnapshot = (): RatesSummary | null => summary;

/** Called whenever a new summary arrives. Returns the unsubscribe function. */
export const subscribeRatesSummary = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// ─── Your reports ───

/** Seconds a new report for the same shard × method replaces the last one, and before a new one is accepted (contract §3). */
const REPLACE_WINDOW_S = 15 * 60;
const COOLDOWN_S = 24 * 60 * 60;

/** The contract's Report object: what a player sees of their own report. */
export interface Report {
  id: string;
  /** Internal id. */
  shard: string;
  method: AcquisitionMethod;
  /** A session's numbers; null for a "rate" measurement. */
  shards: number | null;
  minutes: number | null;
  perHour: number;
  /** perHour ÷ multiplier (provisional: the review re-normalises); null when the API sent none. */
  base: number | null;
  multiplier: number | null;
  stats: ReportStats;
  gear: { tool: string } | null;
  /** Unix seconds. */
  createdAt: number;
  /** Until then a new report for the same shard × method replaces this one. */
  changeableUntil: number;
  /** From then a new report is accepted (and this one stays in the history). */
  nextReportAt: number;
}

export interface SendResult {
  report: Report;
  /** It replaced your report of the last 15 minutes for the same shard × method. */
  replaced: boolean;
  /** Far from today's base (> 20×): kept, flagged for the review. */
  flagged: boolean;
}

const STAT_KEYS = new Set<string>(Object.keys(STAT_BOUNDS));

const statsOf = (value: unknown): ReportStats => {
  const stats: ReportStats = {};
  if (!isRecord(value)) return stats;
  for (const [key, stat] of Object.entries(value)) {
    if (key === "woodenBait") {
      if (typeof stat === "boolean") stats.woodenBait = stat;
    } else if (STAT_KEYS.has(key) && isNumber(stat)) stats[key as ReportStatKey] = stat;
  }
  return stats;
};

const countOrNull = (value: unknown): number | null => (isNumber(value) && value >= 0 ? value : null);

/**
 * A Report from the API, or null without the fields a report can't do without (id, shard, method, perHour, createdAt).
 * Any other field that doesn't fit is left at its default (null, {}, or the contract's 15 min / 24 h after createdAt).
 */
export const parseReport = (value: unknown): Report | null => {
  if (!isRecord(value)) return null;
  const { id, shard, method, perHour, createdAt } = value;
  if (typeof id !== "string" || !id || typeof shard !== "string" || !shard || typeof method !== "string" || !method) return null;
  if (!isNumber(perHour) || perHour <= 0 || !isNumber(createdAt)) return null;
  const tool = isRecord(value.gear) && typeof value.gear.tool === "string" && value.gear.tool.trim() ? value.gear.tool : null;
  const session = countOrNull(value.shards) !== null && countOrNull(value.minutes) !== null;
  return {
    id,
    shard,
    method: method as AcquisitionMethod,
    shards: session ? (value.shards as number) : null,
    minutes: session ? (value.minutes as number) : null,
    perHour,
    base: countOrNull(value.base),
    multiplier: isNumber(value.multiplier) && value.multiplier > 0 ? value.multiplier : null,
    stats: statsOf(value.stats),
    gear: tool === null ? null : { tool },
    createdAt,
    changeableUntil: isNumber(value.changeableUntil) ? value.changeableUntil : createdAt + REPLACE_WINDOW_S,
    nextReportAt: isNumber(value.nextReportAt) ? value.nextReportAt : createdAt + COOLDOWN_S,
  };
};

/** POST /skyshards/rates/reports's body (contract §3): a session sends shards + minutes (the server computes per hour). */
export interface ReportBody {
  shard: string;
  method: AcquisitionMethod;
  shards?: number;
  minutes?: number;
  perHour?: number;
  stats: ReportStats;
  gear: { tool: string } | null;
  multiplier: number;
  build?: string;
}

export interface ReportInput {
  shard: RateShard;
  method: AcquisitionMethod;
  measurement: Measurement;
  /** The dialog's stats: only the fields the method asks are sent (the API refuses others). */
  stats: ReportStats;
  /** Optional gear (stored, unused in v1); blank = none. */
  tool?: string | null;
  /** Default: reportMultiplier for these stats, the number the dialog shows. */
  multiplier?: number;
  /** The site's build id when there is one (the API takes text ≤ 32); omitted otherwise. */
  build?: string;
}

/** The report as the API takes it. Doesn't validate the numbers: the dialog checks them first (measurementProblem). */
export const buildReportBody = ({ shard, method, measurement, stats, tool, multiplier, build }: ReportInput): ReportBody => {
  const asked: ReportStats = {};
  for (const field of reportFields(shard, method)) {
    if (field === "woodenBait") {
      if (stats.woodenBait !== undefined) asked.woodenBait = stats.woodenBait;
    } else if (stats[field] !== undefined) asked[field] = stats[field];
  }
  const gear = tool?.trim() ? { tool: tool.trim() } : null;
  const body: ReportBody = {
    shard: shard.internal_id,
    method,
    ...(measurement.kind === "session" ? { shards: measurement.shards, minutes: measurement.minutes } : { perHour: measurement.perHour }),
    stats: asked,
    gear,
    multiplier: multiplier ?? reportMultiplier(shard, method, asked),
  };
  if (build) body.build = build;
  return body;
};

const unexpected = (response: Response, what: string): ApiError => new ApiError(response.status, `Unexpected answer from ${what}.`);

/** Your latest report per shard × method (`shard`: one shard's only). Throws ApiError. */
export const fetchMyReports = async (shard?: string): Promise<Report[]> => {
  const path = `/skyshards/rates/reports/mine${shard ? `?shard=${encodeURIComponent(shard)}` : ""}`;
  const response = await apiFetch(path);
  const body: unknown = await response.json().catch(() => null);
  if (!isRecord(body) || !Array.isArray(body.reports)) throw unexpected(response, path);
  return body.reports.map(parseReport).filter((report): report is Report => report !== null);
};

/** Sends a report (or replaces yours of the last 15 minutes). Throws ApiError; on success the summary is refetched. */
export const sendReport = async (body: ReportBody): Promise<SendResult> => {
  const response = await apiFetch("/skyshards/rates/reports", { method: "POST", body: JSON.stringify(body) });
  const answer: unknown = await response.json().catch(() => null);
  const report = isRecord(answer) ? parseReport(answer.report) : null;
  if (!isRecord(answer) || !report) throw unexpected(response, "POST /skyshards/rates/reports");
  void refreshRatesSummary();
  return { report, replaced: answer.replaced === true, flagged: answer.flagged === true };
};

/** Deletes one of your reports. Throws ApiError (404 not_found when it isn't yours or is gone); on success the summary is refetched. */
export const deleteReport = async (id: string): Promise<void> => {
  await apiFetch(`/skyshards/rates/reports/${encodeURIComponent(id)}`, { method: "DELETE" });
  void refreshRatesSummary();
};
