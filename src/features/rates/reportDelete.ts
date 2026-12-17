import type { ToastContextValue } from "../../components/ui/toastContext";
import { TOAST_ACTION_MIN_MS } from "../../components/ui/toastContext";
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
 */

export const DELETE_DELAY_MS = TOAST_ACTION_MIN_MS;

type Toast = ToastContextValue["toast"];

const timers = new Map<string, ReturnType<typeof setTimeout>>();

const send = async (report: Report, shardName: string, toast: Toast): Promise<void> => {
  try {
    await deleteReport(report.id);
  } catch (error) {
    // Already gone (deleted elsewhere): nothing to bring back.
    if (error instanceof ApiError && error.status === 404) return;
    upsertMyReport(report);
    const problem = reportProblemOf(error, shardName, null);
    toast({
      id: `rate-report-delete-${report.id}`,
      title: ERRORS.deleteFailed(shardName),
      description: problem.kind === "footer" ? problem.text : undefined,
      variant: "error",
      action: { label: ERRORS.tryAgain, onClick: () => deleteWithUndo(report, shardName, toast, 0) },
    });
  }
};

/** Hide the report now and delete it after the Undo time (`delayMs`: 0 = at once, the failure toast's Try again). */
export const deleteWithUndo = (report: Report, shardName: string, toast: Toast, delayMs = DELETE_DELAY_MS): void => {
  removeMyReport(report.id);
  const previous = timers.get(report.id);
  if (previous !== undefined) clearTimeout(previous);
  if (delayMs <= 0) {
    timers.delete(report.id);
    void send(report, shardName, toast);
    return;
  }
  timers.set(
    report.id,
    setTimeout(() => {
      timers.delete(report.id);
      void send(report, shardName, toast);
    }, delayMs),
  );
  toast({
    id: `rate-report-delete-${report.id}`,
    title: DONE.deleted(shardName),
    variant: "info",
    duration: delayMs,
    action: {
      label: DONE.undo,
      onClick: () => {
        const timer = timers.get(report.id);
        if (timer === undefined) return; // already sent
        clearTimeout(timer);
        timers.delete(report.id);
        upsertMyReport(report);
      },
    },
  });
};
