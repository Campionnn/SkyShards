import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { consumeReportReopen, loadReportDraft } from "./reportDraft";
import { getRateReportRequest, openRateReport } from "./reportHost";

/**
 * Back from the Discord login with a draft to reopen (reportDraft `reopen`): clear the flag, open the dialog on the
 * draft's shard and method with its fields, and return the request's id (null when there was nothing to reopen). Loaded
 * lazily by RateReportHost, so the entry chunk carries only the host's cheap sessionStorage check.
 */
export const reopenFromDraft = (): number | null => {
  const draft = loadReportDraft();
  if (!draft || !consumeReportReopen()) return null;
  openRateReport({ shard: draft.shard, method: draft.method as AcquisitionMethod, fromDraft: true });
  return getRateReportRequest()?.id ?? null;
};
