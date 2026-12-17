import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useRateReportRequest } from "./reportHost";

// The dialog, the report model, the API client and the shard data load when first asked for: the layout is on every page,
// the dialog only when someone reports (or comes back from the Discord login with a draft). Kept tiny on purpose (the
// entry chunk carries this file, reportHost.ts and one sessionStorage read); the draft logic loads with the reopen.
const RateReportDialog = lazy(() => import("./RateReportDialog").then((m) => ({ default: m.RateReportDialog })));

/**
 * reportDraft.ts's REPORT_DRAFT_KEY, repeated on purpose: importing it would put the whole draft module in the entry chunk
 * (a module lives in one chunk). RateReportHost.test.ts checks they match.
 */
export const DRAFT_KEY = "skyshards-rate-report-draft";

/** A draft waits to reopen (reportDraft `reopen`, saved with JSON.stringify): the cheap check on every route. */
const reopenPending = (): boolean => {
  try {
    return (sessionStorage.getItem(DRAFT_KEY) ?? "").includes('"reopen":true');
  } catch {
    return false;
  }
};

/**
 * The one "Report your rate" dialog (D16), mounted once in the layout: the shard sheet's line asks through
 * `openRateReport` (reportHost.ts). After a Discord login, on any route but /auth/callback (on load and on every route
 * change: the callback page navigates back without a reload), the dialog opens again with the draft; a refused login's
 * code comes along in the route state (`{ rateReportAuthError }`, the callback's "Go back"), so the dialog says why.
 */
export const RateReportHost = () => {
  const request = useRateReportRequest();
  const { pathname, state } = useLocation();
  const [refused, setRefused] = useState<{ id: number; code: string } | null>(null);

  useEffect(() => {
    if (pathname === "/auth/callback" || !reopenPending()) return;
    const code = (state as { rateReportAuthError?: unknown } | null)?.rateReportAuthError;
    void import("./reportReopen").then(({ reopenFromDraft }) => {
      const id = reopenFromDraft();
      setRefused(id !== null && typeof code === "string" ? { id, code } : null);
    });
  }, [pathname, state]);

  if (!request) return null;
  return (
    <Suspense fallback={null}>
      <RateReportDialog request={request} authError={refused?.id === request.id ? refused.code : null} />
    </Suspense>
  );
};
