import { useMemo } from "react";
import { LinkButton } from "../../components/ui/Card";
import { useAuth } from "../auth/useAuth";
import { useMyReport } from "../rates/myReports";
import { openRateReport } from "../rates/reportHost";
import { reportMethods } from "../rates/reportModel";
import { REPORT_LINE, reportCountText, yourReportText } from "./reportLineText";
import { useNow } from "./sheetHooks";
import { useReportedPlayers } from "./useRateReports";

// "Report my rate" in the sheet (D16 RR-02 / RR-03, approved mockup research/rate-reports/mockup): "3 players reported
// Ghost · Report your rate" under the StatsLine (Ironman) or under "How to get it" (Normal); logged in with a report
// "… · You reported 900/hr on 12 Dec · Change". Meta type like the StatsLine; the action is a real button that opens the
// app-wide dialog (features/rates/reportHost). Only on shards that take reports; never in the peek (SheetBody only).

export interface ReportLineShard {
  internal_id: string;
  name: string;
  /** rates.json's base rate (not the custom rate): a shard without one takes no reports. */
  rate: number;
}

/**
 * Where the line sits. Under the Ironman StatsLine its 44 px touch target needs `pointer-coarse:mt-7` to stay off
 * "change in Calculator" just above (mockup audit P1-4); under the Normal lore list a smaller gap does.
 */
const PLACEMENT = {
  rate: "mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-meta text-fg-meta pointer-coarse:mt-7",
  overview: "mt-1.5 flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-meta text-fg-meta pointer-coarse:mt-3",
} as const;

/** A separator and the item after it, kept on one line. */
const GROUP = "inline-flex items-baseline gap-x-1.5 whitespace-nowrap";

const Dot = () => (
  <span aria-hidden className="text-fg-meta">
    ·
  </span>
);

const Line = ({ shard, placement }: { shard: ReportLineShard; placement: keyof typeof PLACEMENT }) => {
  const players = useReportedPlayers(shard.internal_id);
  const loggedIn = useAuth().user !== null;
  const yours = useMyReport(shard.internal_id, loggedIn);
  const now = useNow(60_000); // "5 min ago" moves on by the minute
  const count = reportCountText(players, shard.name);
  // Each "·" travels with what follows it (one nowrap group), so a wrap never leaves a separator at a line's end.
  return (
    <p data-report-line className={PLACEMENT[placement]}>
      {count && <span>{count}</span>}
      {yours ? (
        <>
          <span className={GROUP}>
            {count && <Dot />}
            <span className="tabular-nums">{yourReportText(yours.perHour, yours.createdAt, now)}</span>
          </span>
          <span className={GROUP}>
            <Dot />
            <LinkButton
              onClick={() => openRateReport({ shard: shard.internal_id, method: yours.method })}
              className="text-meta text-fg-muted"
              aria-haspopup="dialog"
              aria-label={`Change your ${shard.name} report`}
            >
              {REPORT_LINE.change}
            </LinkButton>
          </span>
        </>
      ) : (
        <span className={GROUP}>
          {count && <Dot />}
          <LinkButton onClick={() => openRateReport({ shard: shard.internal_id })} className="text-meta text-fg-muted" aria-haspopup="dialog">
            {REPORT_LINE.action}
          </LinkButton>
        </span>
      )}
    </p>
  );
};

/** The line, or nothing for a shard that takes no reports (shop, Kuudra, fusion only…). */
export const ReportLine = ({ shard, placement }: { shard: ReportLineShard; placement: keyof typeof PLACEMENT }) => {
  const reportable = useMemo(() => reportMethods(shard.internal_id, shard.rate).length > 0, [shard.internal_id, shard.rate]);
  return reportable ? <Line shard={shard} placement={placement} /> : null;
};
