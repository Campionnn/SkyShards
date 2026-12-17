import { fmtRate, plural } from "./sheetFormat";

// The words of the sheet's "Report my rate" line (D16 RR-02 / RR-03; approved mockup research/rate-reports/mockup/NOTES.md
// "Every new user-facing string"): "3 players reported Ghost · Report your rate", "No player reports yet · Report your
// rate", "3 players reported Ghost · You reported 900/hr on 12 Dec · Change". Pure.

export const REPORT_LINE = {
  none: "No player reports yet",
  action: "Report your rate",
  change: "Change",
} as const;

/** "3 players reported Ghost" / "1 player reported Ghost" / "No player reports yet"; null while the count isn't known (loading, failed). */
export const reportCountText = (players: number | null, shardName: string): string | null =>
  players === null ? null : players > 0 ? `${plural(players, "player")} reported ${shardName}` : REPORT_LINE.none;

// Not Intl: en-GB writes September "Sept" in recent ICU versions.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** When you reported (`createdAt` in Unix seconds, `now` in ms): "5 min ago" / "3 hr ago" within a day, else "on 12 Dec" (your local date). */
export const reportedWhen = (createdAt: number, now: number): string => {
  const minutes = Math.max(0, Math.round((now - createdAt * 1000) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} hr ago`;
  const date = new Date(createdAt * 1000);
  return `on ${date.getDate()} ${MONTHS[date.getMonth()]}`;
};

/** "You reported 900/hr on 12 Dec". */
export const yourReportText = (perHour: number, createdAt: number, now: number): string =>
  `You reported ${fmtRate(perHour)}/hr ${reportedWhen(createdAt, now)}`;
