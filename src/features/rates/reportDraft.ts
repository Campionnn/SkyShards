import type { ReportStats } from "./reportModel";

/*
 * The "Report your rate" dialog's unsent fields, kept in sessionStorage so the Discord login (a full-page redirect that
 * comes back to the same tab) doesn't wipe them; `reopen`, set just before the redirect, makes the app open the dialog
 * again on return (Greenhouse's submitDraft.ts pattern, research/rate-reports/contract.md §4). Lives outside the lazy
 * dialog module, and imports nothing at runtime (types only), so the app shell can ask `hasPendingReportReopen()` on
 * every load for free.
 */

export const REPORT_DRAFT_KEY = "skyshards-rate-report-draft";

export interface ReportDraft {
  /** Internal id (`SHARD_GHOST`). */
  shard: string;
  /** The chosen method (the dialog checks it is still one of the shard's report methods). */
  method: string;
  /** "N shards in H h M min" or "per hour". */
  mode: "session" | "rate";
  /** The fields as typed; null = empty. */
  shards: number | null;
  hours: number | null;
  minutes: number | null;
  perHour: number | null;
  /** Stats changed in the dialog (the rest come from the calculator settings). */
  stats: ReportStats;
  /** Optional gear. */
  tool: string | null;
  /** Open the dialog again on the next load (set right before the login redirect). */
  reopen: boolean;
  /** Where the dialog was opened: the login comes back here (authService's loginUrl applies the full safe-path rule). */
  returnPath: string;
}

/** sessionStorage, or null where there is none or it is blocked. */
const storage = (): Storage | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const amount = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);

const statsOf = (value: unknown): ReportStats => {
  const stats: Record<string, number | boolean> = {};
  if (!isRecord(value)) return stats;
  for (const [key, stat] of Object.entries(value)) {
    if (key === "woodenBait") {
      if (typeof stat === "boolean") stats[key] = stat;
    } else if (/^[a-zA-Z]{1,32}$/.test(key) && typeof stat === "number" && Number.isFinite(stat)) stats[key] = stat;
  }
  return stats as ReportStats;
};

/** A stored draft, or null (none, bad JSON, or no shard / method to report). Other fields that don't fit fall back. */
export const parseReportDraft = (raw: string | null): ReportDraft | null => {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.shard !== "string" || !value.shard || typeof value.method !== "string" || !value.method) return null;
  const returnPath = typeof value.returnPath === "string" && value.returnPath.startsWith("/") && !value.returnPath.startsWith("//") ? value.returnPath : "/";
  return {
    shard: value.shard,
    method: value.method,
    mode: value.mode === "rate" ? "rate" : "session",
    shards: amount(value.shards),
    hours: amount(value.hours),
    minutes: amount(value.minutes),
    perHour: amount(value.perHour),
    stats: statsOf(value.stats),
    tool: typeof value.tool === "string" && value.tool.trim() ? value.tool : null,
    reopen: value.reopen === true,
    returnPath,
  };
};

const read = (): string | null => {
  try {
    return storage()?.getItem(REPORT_DRAFT_KEY) ?? null;
  } catch {
    return null;
  }
};

export const loadReportDraft = (): ReportDraft | null => parseReportDraft(read());

export const saveReportDraft = (draft: ReportDraft): void => {
  try {
    storage()?.setItem(REPORT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage full or blocked: losing the draft is acceptable.
  }
};

export const clearReportDraft = (): void => {
  try {
    storage()?.removeItem(REPORT_DRAFT_KEY);
  } catch {
    // Nothing to clear.
  }
};

/** True once if the dialog should reopen after a login redirect (clears the flag, keeps the draft). */
export const consumeReportReopen = (): boolean => {
  const draft = loadReportDraft();
  if (!draft?.reopen) return false;
  saveReportDraft({ ...draft, reopen: false });
  return true;
};

/** Whether a login redirect left the dialog to reopen, without clearing it: the app shell's cheap check on load. */
export const hasPendingReportReopen = (): boolean => loadReportDraft()?.reopen === true;
