import { useEffect, useSyncExternalStore } from "react";
import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { authSnapshot, subscribeAuth } from "../auth/authService";
import { fetchMyReports, type Report } from "./ratesClient";

/*
 * The logged-in player's latest reports (D16, contract §3 GET /skyshards/rates/reports/mine): one per shard × method,
 * for the sheet line ("You reported 900/hr on 12 Dec · Change") and the report dialog (your earlier report, the 15 min –
 * 24 h cooldown). Asked once per login per page load, for every shard at once (no `?shard=`), shared by every caller;
 * updated in place after a send or a delete (no refetch); forgotten on logout or when another account logs in. A failed
 * ask is retried by the next `ensureMyReports()` (the dialog opening). No React in the store; `useMyReport` reads it.
 */

export type MyReportsStatus = "idle" | "loading" | "ready" | "failed";

export interface MyReportsState {
  status: MyReportsStatus;
  /** The user these reports belong to (null: logged out). */
  userId: string | null;
  reports: readonly Report[];
}

export interface MyReportsDeps {
  /** Default: ratesClient's fetchMyReports() (all shards). */
  fetch?: () => Promise<Report[]>;
  /** Default: the auth store's user id. */
  userId?: () => string | null;
}

const IDLE: MyReportsState = { status: "idle", userId: null, reports: [] };

let state: MyReportsState = IDLE;
/** Moved on by every user change: an answer for an older login is dropped. */
let generation = 0;
let authUnsubscribe: (() => void) | null = null;
const listeners = new Set<() => void>();

const emit = (next: MyReportsState): void => {
  state = next;
  for (const listener of [...listeners]) listener();
};

const currentUserId = (): string | null => authSnapshot().user?.id ?? null;

/**
 * The auth store changed: a logout (or a banned / failed /auth/me) forgets the reports; another account starts over.
 * Exported for tests; the store calls it on every auth change once someone reads the reports.
 */
export const syncMyReportsUser = (userId: string | null): void => {
  if (userId === state.userId) return;
  generation += 1;
  emit(userId === null ? IDLE : { status: "idle", userId, reports: [] });
};

const listenToAuth = (): void => {
  if (authUnsubscribe) return;
  authUnsubscribe = subscribeAuth(() => syncMyReportsUser(currentUserId()));
};

/** Ask GET /mine once for the logged-in user (again after a failure). Never throws; no-op when logged out. */
export const ensureMyReports = (deps: MyReportsDeps = {}): Promise<void> => {
  listenToAuth();
  const userId = (deps.userId ?? currentUserId)();
  syncMyReportsUser(userId);
  if (userId === null || state.status === "loading" || state.status === "ready") return Promise.resolve();
  const asked = generation;
  emit({ status: "loading", userId, reports: state.reports });
  return (deps.fetch ?? (() => fetchMyReports()))()
    .then((reports) => {
      if (asked === generation) emit({ status: "ready", userId, reports });
    })
    .catch(() => {
      if (asked === generation) emit({ status: "failed", userId, reports: state.reports });
    });
};

/** The latest of `reports` for the shard (and method). */
export const latestReport = (reports: readonly Report[], internalId: string, method?: AcquisitionMethod): Report | null => {
  let best: Report | null = null;
  for (const report of reports) {
    if (report.shard !== internalId || (method !== undefined && report.method !== method)) continue;
    if (!best || report.createdAt > best.createdAt) best = report;
  }
  return best;
};

/** Your latest report for the shard (any method, or `method` only); null when none, logged out or not loaded. */
export const myReportFor = (internalId: string, method?: AcquisitionMethod): Report | null => latestReport(state.reports, internalId, method);

/** A report the API just accepted (or one a failed delete brings back): it replaces yours for the same shard × method. */
export const upsertMyReport = (report: Report): void => {
  const reports = state.reports.filter((r) => r.id !== report.id && !(r.shard === report.shard && r.method === report.method));
  emit({ ...state, reports: [...reports, report] });
};

/** A report you deleted. */
export const removeMyReport = (id: string): void => {
  if (!state.reports.some((r) => r.id === id)) return;
  emit({ ...state, reports: state.reports.filter((r) => r.id !== id) });
};

export const myReportsSnapshot = (): MyReportsState => state;

export const subscribeMyReports = (listener: () => void): (() => void) => {
  listenToAuth();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Tests: back to logged out, nothing asked. */
export const resetMyReportsForTests = (): void => {
  authUnsubscribe?.();
  authUnsubscribe = null;
  generation += 1;
  state = IDLE;
  listeners.clear();
};

/**
 * Your latest report for a shard (the sheet line), asked once per login per page load. `loggedIn` = useAuth().user !== null
 * (the caller has the auth view already); logged out it is always null.
 */
export const useMyReport = (internalId: string | null, loggedIn: boolean, method?: AcquisitionMethod): Report | null => {
  const snapshot = useSyncExternalStore(subscribeMyReports, myReportsSnapshot, () => IDLE);
  useEffect(() => {
    if (loggedIn) void ensureMyReports();
  }, [loggedIn]);
  return internalId && loggedIn ? latestReport(snapshot.reports, internalId, method) : null;
};
