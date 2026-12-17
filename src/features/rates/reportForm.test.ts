import { describe, expect, it } from "vitest";
import { DEFAULT_FORM } from "../../context/initialForm";
import { ApiError } from "../auth/authService";
import { DRAFT_KEY } from "./RateReportHost";
import { REPORT_DRAFT_KEY } from "./reportDraft";
import {
  allDefault,
  avatarUrl,
  draftOf,
  earlierState,
  EMPTY_FIELDS,
  fromDraft,
  measurementOf,
  problemShown,
  reportProblemOf,
  statsFromImport,
  statsParamsFromForm,
  userName,
  withEdits,
} from "./reportForm";
import { measurementProblem, statsFromParams } from "./reportModel";
import { methodLabel, slowLength, waitText, whenText } from "./reportText";

const form = { ...DEFAULT_FORM, hunterFortune: 181, leviathanLevel: 10, pythonLevel: 7, noWoodenBait: true };

describe("the dialog's prefill", () => {
  it("reads the calculator form's stats as params", () => {
    const stats = statsFromParams(statsParamsFromForm(form), ["hunterFortune", "leviathanLevel", "pythonLevel", "woodenBait"]);
    expect(stats).toEqual({ hunterFortune: 181, leviathanLevel: 10, pythonLevel: 7, woodenBait: false });
  });

  it("says “imported” only while the asked fields still hold the import's values", () => {
    const meta = { username: "Ke5o", profileName: "Banana", lastImportTime: 0, fields: { hunterFortune: 181, leviathanLevel: 10 } };
    expect(statsFromImport(meta, form, ["hunterFortune", "leviathanLevel"])).toBe(true);
    expect(statsFromImport(meta, { ...form, hunterFortune: 150 }, ["hunterFortune", "leviathanLevel"])).toBe(false);
    expect(statsFromImport(meta, form, ["safariFortune"])).toBe(false);
    expect(statsFromImport(null, form, ["hunterFortune"])).toBe(false);
  });

  it("knows the calculator's defaults", () => {
    expect(allDefault({ hunterFortune: 0, newtLevel: 0, woodenBait: true })).toBe(true);
    expect(allDefault({ hunterFortune: 1, newtLevel: 0 })).toBe(false);
    expect(allDefault({ woodenBait: true })).toBe(false);
  });

  it("keeps edits for the fields a method asks, over the prefill", () => {
    expect(withEdits({ hunterFortune: 181, leviathanLevel: 10 }, { hunterFortune: 150, pythonLevel: 3 })).toEqual({ hunterFortune: 150, leviathanLevel: 10 });
  });
});

describe("the measurement as typed", () => {
  it("a session from h + min; empty time = no minutes", () => {
    expect(measurementOf({ ...EMPTY_FIELDS, shards: 900, hours: 1, minutes: null }, false)).toEqual({ kind: "session", shards: 900, minutes: 60 });
    expect(
      measurementOf({ ...EMPTY_FIELDS, shards: 900 }, false).kind === "session" &&
        Number.isNaN((measurementOf(EMPTY_FIELDS, false) as { minutes: number }).minutes),
    ).toBe(true);
    expect(measurementOf({ ...EMPTY_FIELDS, perHour: 900 }, true)).toEqual({ kind: "rate", perHour: 900 });
  });

  it("shows a problem only once its field was touched", () => {
    const onlyShards = { ...EMPTY_FIELDS, shards: 900 };
    const short = measurementProblem(measurementOf(onlyShards, false));
    expect(short).toBe("Report a session of 10 minutes or more.");
    expect(problemShown(short, false, onlyShards)).toBe(false);
    expect(problemShown(short, false, { ...onlyShards, minutes: 5 })).toBe(true);
    const noShards = measurementProblem(measurementOf({ ...EMPTY_FIELDS, hours: 1 }, false));
    expect(problemShown(noShards, false, { ...EMPTY_FIELDS, hours: 1 })).toBe(true);
    expect(problemShown(null, false, onlyShards)).toBe(false);
  });
});

describe("your earlier report", () => {
  it("replace within 15 min, cooldown until 24 h, then a new one is added", () => {
    const report = { changeableUntil: 1_000 + 900, nextReportAt: 1_000 + 86_400 };
    expect(earlierState(report, 1_100)).toBe("replace");
    expect(earlierState(report, 1_000 + 3 * 3600)).toBe("cooldown");
    expect(earlierState(report, 1_000 + 86_400)).toBe("add");
  });
});

describe("API problems in the approved words", () => {
  const problem = (error: unknown) => reportProblemOf(error, "Ghost", "3 hr ago");
  it("maps statuses and codes", () => {
    expect(problem(new ApiError(401, "Login required"))).toEqual({ kind: "expired" });
    expect(problem(new ApiError(403, "banned"))).toEqual({ kind: "banned" });
    expect(problem(new ApiError(0, "down"))).toEqual({ kind: "footer", text: "Could not reach the SkyShards server. Check your connection.", limited: false });
    expect(problem(new ApiError(429, "x", { code: "daily_limit", retryAfter: 18_000 }))).toEqual({
      kind: "footer",
      text: "You've sent 20 reports today. Try again in 5 h.",
      limited: true,
    });
    expect(problem(new ApiError(429, "x", { code: "ip_limit", retryAfter: 1_200 }))).toEqual({
      kind: "footer",
      text: "Too many reports right now. Try again in 20 min.",
      limited: true,
    });
    expect(problem(new ApiError(429, "x", { code: "shard_cooldown", retryAfter: 75_600 }))).toEqual({
      kind: "cooldown",
      text: "You reported Ghost 3 hr ago: you can change it in 21 h.",
    });
    expect(problem(new ApiError(422, "The report is not valid.", { code: "invalid", errors: ["Hunting Fortune must be 1000 or less."] }))).toEqual({
      kind: "footer",
      text: "The server didn't accept this report: Hunting Fortune must be 1000 or less.",
      limited: false,
    });
    expect(problem(new ApiError(503, "x"))).toEqual({ kind: "footer", text: "Reporting is unavailable right now.", limited: false });
    expect(problem(new Error("boom")).kind).toBe("footer");
  });
});

describe("the draft across the Discord login", () => {
  it("round-trips the fields, the edits and the tool for the same shard", () => {
    const draft = draftOf({
      shard: "SHARD_GHOST",
      method: "charm",
      rateMode: false,
      fields: { shards: 1234, hours: 1, minutes: 22, perHour: null },
      edits: { hunterFortune: 175 },
      tool: null,
      returnPath: "/shards/ghost",
      reopen: true,
    });
    expect(draft).toMatchObject({ shard: "SHARD_GHOST", method: "charm", mode: "session", shards: 1234, minutes: 22, reopen: true });
    expect(fromDraft(draft, "SHARD_GHOST", ["black_hole", "charm"])).toEqual({
      method: "charm",
      rateMode: false,
      fields: { shards: 1234, hours: 1, minutes: 22, perHour: null },
      edits: { hunterFortune: 175 },
      tool: null,
    });
    expect(fromDraft(draft, "SHARD_COD", ["trap"])).toBeNull();
    expect(fromDraft({ ...draft, method: "lasso" }, "SHARD_GHOST", ["black_hole"])?.method).toBeNull();
  });

  it("the host's cheap check reads the same storage key", () => {
    expect(DRAFT_KEY).toBe(REPORT_DRAFT_KEY);
  });
});

describe("words", () => {
  it("formats waits, ages, the slow-shard length and the fishing label", () => {
    expect(waitText(18_000)).toBe("5 h");
    expect(waitText(1_200)).toBe("20 min");
    expect(waitText(40)).toBe("40 s");
    const now = new Date(2026, 11, 16, 20, 0).getTime();
    expect(whenText(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(whenText(now - 3 * 3_600_000, now)).toBe("3 hr ago");
    expect(whenText(new Date(2026, 11, 12, 18, 40).getTime(), now)).toBe("on 12 Dec");
    expect(slowLength(0.44)).toBe("10 h");
    expect(slowLength(5)).toBe("an hour");
    expect(slowLength(0.01)).toBe("24 h");
    expect(methodLabel("fishing", undefined)).toBe("Fishing");
    expect(methodLabel("fishing", { rateMethod: "fishing", bait: { kind: "wooden", withoutFactor: 0.05 } })).toBe("Fishing with Wooden Bait");
    expect(methodLabel("black_hole", undefined)).toBe("Pocket Black Hole");
  });

  it("names Discord users like Greenhouse", () => {
    expect(userName({ username: "ke5o", global_name: "Ke5o" })).toBe("Ke5o");
    expect(userName({ username: "noname_user", global_name: null })).toBe("noname_user");
    expect(avatarUrl("190000000000000001", "abc")).toBe("https://cdn.discordapp.com/avatars/190000000000000001/abc.png?size=64");
    expect(avatarUrl("190000000000000001", null)).toMatch(/^https:\/\/cdn\.discordapp\.com\/embed\/avatars\/[0-5]\.png$/);
  });
});
