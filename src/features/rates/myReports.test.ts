import { afterEach, describe, expect, it, vi } from "vitest";
import type { Report } from "./ratesClient";
import {
  ensureMyReports,
  latestReport,
  myReportFor,
  myReportsSnapshot,
  removeMyReport,
  resetMyReportsForTests,
  subscribeMyReports,
  syncMyReportsUser,
  upsertMyReport,
} from "./myReports";

const report = (id: string, shard: string, method: Report["method"], createdAt: number, perHour = 900): Report => ({
  id,
  shard,
  method,
  shards: null,
  minutes: null,
  perHour,
  base: null,
  multiplier: null,
  stats: {},
  gear: null,
  createdAt,
  changeableUntil: createdAt + 900,
  nextReportAt: createdAt + 86_400,
});

const GHOST_BH = report("r1", "SHARD_GHOST", "black_hole", 1_000);
const GHOST_CHARM = report("r2", "SHARD_GHOST", "charm", 2_000, 300);
const COD_TRAP = report("r3", "SHARD_COD", "trap", 1_500, 600);

afterEach(() => resetMyReportsForTests());

describe("your reports (GET /mine, once per login)", () => {
  it("asks once for the logged-in user and shares the answer", async () => {
    const fetch = vi.fn(async () => [GHOST_BH, GHOST_CHARM, COD_TRAP]);
    const deps = { fetch, userId: () => "u1" };
    await Promise.all([ensureMyReports(deps), ensureMyReports(deps)]);
    await ensureMyReports(deps);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(myReportsSnapshot()).toMatchObject({ status: "ready", userId: "u1" });
    expect(myReportFor("SHARD_COD")?.id).toBe("r3");
  });

  it("does nothing logged out", async () => {
    const fetch = vi.fn(async () => [GHOST_BH]);
    await ensureMyReports({ fetch, userId: () => null });
    expect(fetch).not.toHaveBeenCalled();
    expect(myReportsSnapshot().status).toBe("idle");
    expect(myReportFor("SHARD_GHOST")).toBeNull();
  });

  it("forgets them on logout and starts over for another account", async () => {
    const fetch = vi.fn(async () => [GHOST_BH]);
    await ensureMyReports({ fetch, userId: () => "u1" });
    syncMyReportsUser(null);
    expect(myReportsSnapshot()).toEqual({ status: "idle", userId: null, reports: [] });
    await ensureMyReports({ fetch: async () => [COD_TRAP], userId: () => "u2" });
    expect(myReportFor("SHARD_GHOST")).toBeNull();
    expect(myReportFor("SHARD_COD")?.id).toBe("r3");
  });

  it("drops an answer that arrives after a logout", async () => {
    let answer: (reports: Report[]) => void = () => undefined;
    const pending = ensureMyReports({ fetch: () => new Promise<Report[]>((resolve) => (answer = resolve)), userId: () => "u1" });
    syncMyReportsUser(null);
    answer([GHOST_BH]);
    await pending;
    expect(myReportsSnapshot().status).toBe("idle");
    expect(myReportFor("SHARD_GHOST")).toBeNull();
  });

  it("retries after a failure", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([GHOST_BH]);
    await ensureMyReports({ fetch, userId: () => "u1" });
    expect(myReportsSnapshot().status).toBe("failed");
    await ensureMyReports({ fetch, userId: () => "u1" });
    expect(myReportsSnapshot().status).toBe("ready");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("myReportFor and in-place updates", () => {
  it("picks the latest report of the shard, or of one method", () => {
    expect(latestReport([GHOST_BH, GHOST_CHARM, COD_TRAP], "SHARD_GHOST")?.id).toBe("r2");
    expect(latestReport([GHOST_BH, GHOST_CHARM, COD_TRAP], "SHARD_GHOST", "black_hole")?.id).toBe("r1");
    expect(latestReport([GHOST_BH], "SHARD_GHOST", "lasso")).toBeNull();
    expect(latestReport([], "SHARD_GHOST")).toBeNull();
  });

  it("a sent report replaces yours for the same shard × method; a delete removes it; listeners hear both", async () => {
    await ensureMyReports({ fetch: async () => [GHOST_BH, COD_TRAP], userId: () => "u1" });
    const listener = vi.fn();
    const unsubscribe = subscribeMyReports(listener);
    upsertMyReport(report("r9", "SHARD_GHOST", "black_hole", 5_000, 950));
    expect(
      myReportsSnapshot()
        .reports.map((r) => r.id)
        .sort(),
    ).toEqual(["r3", "r9"]);
    expect(myReportFor("SHARD_GHOST", "black_hole")?.perHour).toBe(950);
    removeMyReport("r9");
    expect(myReportFor("SHARD_GHOST")).toBeNull();
    removeMyReport("missing");
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
