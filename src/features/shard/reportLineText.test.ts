import { describe, expect, it } from "vitest";
import { rateSourceText } from "../../data/ratesMetaFile";
import { REPORT_LINE, reportCountText, reportedWhen, yourReportText } from "./reportLineText";

// The approved strings (research/rate-reports/mockup/NOTES.md "Every new user-facing string", owner 2026-12-16).

/** 16 Dec 2026, 12:00 UTC: the same calendar day in every time zone from UTC−11 to UTC+11. */
const NOW = Date.UTC(2026, 11, 16, 12, 0);
const at = (msBefore: number) => (NOW - msBefore) / 1000;
const HOUR = 3_600_000;

describe("the sheet's report line", () => {
  it.each([
    [3, "3 players reported Ghost"],
    [1, "1 player reported Ghost"],
    [1250, "1,250 players reported Ghost"],
    [0, "No player reports yet"],
  ])("%i players: %s", (players, text) => {
    expect(reportCountText(players, "Ghost")).toBe(text);
  });

  it("no count while the summary loads or failed: the action alone", () => {
    expect(reportCountText(null, "Ghost")).toBeNull();
    expect([REPORT_LINE.action, REPORT_LINE.change]).toEqual(["Report your rate", "Change"]);
  });

  it("your report: minutes and hours within a day, else the date", () => {
    expect(reportedWhen(at(20_000), NOW)).toBe("1 min ago");
    expect(reportedWhen(at(12 * 60_000), NOW)).toBe("12 min ago");
    expect(reportedWhen(at(3 * HOUR), NOW)).toBe("3 hr ago");
    expect(reportedWhen(Date.UTC(2026, 11, 12, 12, 0) / 1000, NOW)).toBe("on 12 Dec");
    expect(reportedWhen(Date.UTC(2026, 8, 3, 12, 0) / 1000, NOW)).toBe("on 3 Sep");
    expect(yourReportText(900, Date.UTC(2026, 11, 12, 12, 0) / 1000, NOW)).toBe("You reported 900/hr on 12 Dec");
    expect(yourReportText(0.44, at(2 * HOUR), NOW)).toBe("You reported 0.44/hr 2 hr ago");
  });

  it("the base row's provenance (RR-01)", () => {
    expect(rateSourceText({ method: "black_hole", source: "hand", month: "2025-08" })).toBe("hand-set, Aug 2025");
    expect(rateSourceText({ method: "black_hole", source: "reports", players: 12, month: "2026-12" })).toBe("12 player reports, Dec 2026");
  });
});
