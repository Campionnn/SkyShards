// The public side of "Report my rate" (D16, research/rate-reports/contract.md §3–§4): how many players reported each
// shard, from GET /skyshards/rates/summary (unauthenticated, Cache-Control max-age=300). v1 shows only "N players
// reported" (Q5 a); medians come in phase D.
//
// One copy per page: the first caller starts the request, every caller meanwhile shares it, and the answer is reused for
// 300 s (the API's max-age) before the next caller fetches again. A failure answers null and is not retried for a minute,
// so a down server isn't asked on every sheet open. Never throws. No React in here: a hook can read the snapshot and
// subscribe (useSyncExternalStore).

import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";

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
  const updated = typeof body.updated === "number" && Number.isFinite(body.updated) ? body.updated : null;
  return { updated, shards };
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
const listeners = new Set<() => void>();

/** One GET within the budget: the parsed body, or null (network, timeout, non-200, a body that isn't a summary). */
const request = async (deps: SummaryDeps): Promise<RatesSummary | null> => {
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
    const response = await doFetch(url, { credentials: "omit", signal: controller.signal });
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
  pending = request(deps).then((answer) => {
    pending = null;
    if (answer) {
      summary = answer;
      validUntil = now() + SUMMARY_MAX_AGE_MS;
      for (const listener of listeners) listener();
    } else validUntil = now() + SUMMARY_RETRY_MS; // keeps the last good answer, if any
    return summary;
  });
  return pending;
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
