import type { ToastContextValue } from "../../components/ui/toastContext";
import { TOAST_ACTION_MIN_MS } from "../../components/ui/toastContext";
import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { ApiError } from "../auth/authService";
import { removeMyReport, upsertMyReport } from "./myReports";
import { deleteReport, type Report } from "./ratesClient";
import { reportProblemOf } from "./reportForm";
import { DONE, ERRORS } from "./reportText";

/*
 * Deleting your report (D16 RR-09): an Undo toast instead of a confirm. The API has no undelete, so the DELETE is sent
 * when the toast's Undo time is over; until then the report is only hidden (myReports), and Undo brings it back. A
 * failed DELETE brings it back too, with an error toast and Try again. Module-level, so closing the dialog doesn't cancel
 * it. (A tab closed within those seconds keeps the report: deleting again is harmless.)
 *
 * Two rules from the verifier (research/rate-reports/verify/REPORT.md):
 * - A new report for the same shard × method within the Undo time cancels the pending DELETE (`cancelPendingDelete`):
 *   within 15 min the API replaces the report in place (same id), so the late DELETE would remove the new one.
 * - Deleting doesn't reset the 24 h cooldown (contract §3): `deletedReportFor` remembers this page load's deletions, so
 *   the dialog keeps that method locked with the cooldown sentence.
 */

export const DELETE_DELAY_MS = TOAST_ACTION_MIN_MS;

type Toasts = Pick<ToastContextValue, "toast" | "dismiss">;

interface Pending {
  report: Report;
  timer: ReturnType<typeof setTimeout>;
  toastId: string;
}

const pending = new Map<string, Pending>();
/** Reports deleted in this page load, by "shard|method" (the latest): their cooldown still holds. */
const deleted = new Map<string, Report>();

const keyOf = (shard: string, method: AcquisitionMethod) => `${shard}|${method}`;
const toastIdOf = (report: Report) => `rate-report-delete-${report.id}`;

/** Your report of this shard × method deleted in this page load (pending or sent), or null. */
export const deletedReportFor = (shard: string, method: AcquisitionMethod): Report | null => deleted.get(keyOf(shard, method)) ?? null;

const send = async (report: Report, shardName: string, toasts: Toasts): Promise<void> => {
  try {
    await deleteReport(report.id);
  } catch (error) {
    // Already gone (deleted elsewhere): nothing to bring back.
    if (error instanceof ApiError && error.status === 404) return;
    deleted.delete(keyOf(report.shard, report.method));
    upsertMyReport(report);
    const problem = reportProblemOf(error, shardName, null);
    toasts.toast({
      id: toastIdOf(report),
      title: ERRORS.deleteFailed(shardName),
      description: problem.kind === "footer" ? problem.text : undefined,
      variant: "error",
      action: { label: ERRORS.tryAgain, onClick: () => deleteWithUndo(report, shardName, toasts, 0) },
    });
  }
};

/** Stop a pending DELETE and show the report again (Undo, or a new report for the same shard × method). */
const restore = (id: string): Report | null => {
  const entry = pending.get(id);
  if (!entry) return null;
  clearTimeout(entry.timer);
  pending.delete(id);
  deleted.delete(keyOf(entry.report.shard, entry.report.method));
  upsertMyReport(entry.report);
  return entry.report;
};

/** Hide the report now and delete it after the Undo time (`delayMs`: 0 = at once, the failure toast's Try again). */
export const deleteWithUndo = (report: Report, shardName: string, toasts: Toasts, delayMs = DELETE_DELAY_MS): void => {
  removeMyReport(report.id);
  deleted.set(keyOf(report.shard, report.method), report);
  const previous = pending.get(report.id);
  if (previous) {
    clearTimeout(previous.timer);
    pending.delete(report.id);
  }
  if (delayMs <= 0) {
    void send(report, shardName, toasts);
    return;
  }
  const toastId = toastIdOf(report);
  pending.set(report.id, {
    report,
    toastId,
    timer: setTimeout(() => {
      pending.delete(report.id);
      void send(report, shardName, toasts);
    }, delayMs),
  });
  toasts.toast({
    id: toastId,
    title: DONE.deleted(shardName),
    variant: "info",
    duration: delayMs,
    action: { label: DONE.undo, onClick: () => void restore(report.id) },
  });
};

/**
 * A new report for this shard × method is about to be sent: cancel a pending DELETE of yours for it (the API would
 * replace that report in place and the late DELETE would remove the new one) and close its Undo toast. The old report
 * shows again until the new one's answer replaces it.
 */
export const cancelPendingDelete = (shard: string, method: AcquisitionMethod, dismiss: Toasts["dismiss"]): void => {
  for (const [id, entry] of [...pending]) {
    if (entry.report.shard !== shard || entry.report.method !== method) continue;
    restore(id);
    dismiss(entry.toastId);
  }
};
