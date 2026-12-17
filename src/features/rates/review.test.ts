import { describe, expect, it } from "vitest";
import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { loadDefaultRates, loadFusionJson } from "../../test/fixtures";
import { reportMultiplier, type ReportStats } from "./reportModel";
import { buildReview, holdsStats, ipGroups, logMadOutliers, MAX_STATS, quantile, roundRate, type AdminReport, type RateCutoff, type ReviewRow } from "./review";

/*
 * A small synthetic admin dump (contract §3 "AdminReport") against the real fusion data, with today's bases pinned
 * here so a rates.json edit doesn't move these numbers. research/rate-reports/fixtures/admin-dump.json is the
 * bigger dry-run dump for scripts/rate-review.ts (local only: research/ isn't committed).
 */

const fusion = loadFusionJson();
const idOf = (internalId: string): string => Object.entries(fusion.shards).find(([, s]) => s.internal_id === internalId)![0];
const RATES = { ...loadDefaultRates(), [idOf("SHARD_GHOST")]: 850, [idOf("SHARD_INFERNO_KOI")]: 72, [idOf("SHARD_FLITTER")]: 312 };

const NOW = new Date("2026-12-16T12:00:00Z");
const DAY = 86_400;
const ago = (days: number): number => NOW.getTime() / 1000 - days * DAY;

/** Ghost by black hole at Max Stats: M ≈ 5.21. */
const GHOST_MAX: ReportStats = { hunterFortune: 181, leviathanLevel: 10, pythonLevel: 10, kingCobraLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 };
const shardOf = (internalId: string) => ({ id: idOf(internalId), internal_id: internalId, rarity: fusion.shards[idOf(internalId)].rarity });

let next = 0;
interface Options {
  user?: string;
  ip?: string | null;
  days?: number;
  hidden?: boolean;
  deleted?: boolean;
  banned?: boolean;
  muted?: boolean;
  clientFactor?: number;
}
const report = (shard: string, method: string, perHour: number, stats: ReportStats, o: Options = {}): AdminReport => {
  const m = reportMultiplier(shardOf(shard), method as AcquisitionMethod, stats);
  const user = o.user ?? `u${++next}`;
  const createdAt = ago(o.days ?? 3) + next; // distinct times, in creation order
  return {
    id: `r${++next}`,
    shard,
    method,
    shards: null,
    minutes: null,
    perHour,
    base: perHour / m,
    multiplier: m * (o.clientFactor ?? 1),
    clientMultiplier: m * (o.clientFactor ?? 1),
    stats,
    gear: null,
    createdAt,
    user: { id: user, username: user, global_name: null, banned: o.banned ?? false, muted: o.muted ?? false },
    ipHash: o.ip === undefined ? "ip1" : o.ip,
    hidden: o.hidden ?? false,
    deletedAt: o.deleted ? createdAt + 60 : null,
    flagged: false,
    flags: [],
    build: "2026-12-16",
    countsFor: true,
  };
};

/** Five Ghost players at Max Stats around 900/hr from three IP groups. */
const ghostFive = (ips: (string | null)[] = ["ip1", "ip1", "ip2", "ip2", "ip3"], perHour = [860, 880, 900, 920, 940]): AdminReport[] =>
  perHour.map((rate, i) => report("SHARD_GHOST", "black_hole", rate, GHOST_MAX, { ip: ips[i] }));

const review = (reports: AdminReport[], extra: { cutoffs?: RateCutoff[]; rates?: Record<string, number>; since?: number } = {}) =>
  buildReview({ reports, shards: fusion.shards, rates: extra.rates ?? RATES, today: NOW, cutoffs: extra.cutoffs, since: extra.since });
const rowOf = (rows: ReviewRow[], shard: string, method: string): ReviewRow => rows.find((r) => r.internalId === shard && r.method === method)!;

describe("the Ghost example (design §2: 900/hr at Max Stats is a base of ≈ 173/hr)", () => {
  it("proposes ≈ 173 for 850 and marks that today's base holds stats", () => {
    const row = rowOf(review(ghostFive()).rows, "SHARD_GHOST", "black_hole");
    expect(row.maxStatsMultiplier).toBeCloseTo(1.65 * (1 + (191 * 1.13) / 100), 10);
    expect(row.median).toBeCloseTo(900 / row.maxStatsMultiplier, 6);
    expect(row.status).toBe("proposed");
    expect(row.proposed).toBe(173);
    expect(row.change).toBeCloseTo(172.7 / 850 - 1, 3);
    expect(row.todayOverMedian).toBeCloseTo(4.92, 2); // within 25 % of the Max Stats M (5.21)
    expect(row.holdsStats).toBe(true);
    expect([row.players, row.ipGroups, row.used, row.flagged, row.mismatches]).toEqual([5, 3, 5, 0, 0]);
    expect(row.p25).toBeCloseTo(880 / row.maxStatsMultiplier, 6);
    expect(row.p75).toBeCloseTo(920 / row.maxStatsMultiplier, 6);
    expect(row.newest).toBe("2026-12");
  });
});

describe("threshold: ≥ 5 players from ≥ 3 IP groups", () => {
  it("4 players: no proposal, the figures stay as information", () => {
    const row = rowOf(review(ghostFive().slice(0, 4)).rows, "SHARD_GHOST", "black_hole");
    expect(row.status).toBe("fewPlayers");
    expect(row.proposed).toBeNull();
    expect(row.median).toBeGreaterThan(0);
  });

  it("2 IP groups: no proposal; a purged hash counts as its own group", () => {
    expect(rowOf(review(ghostFive(["ip1", "ip1", "ip2", "ip2", "ip1"])).rows, "SHARD_GHOST", "black_hole").status).toBe("fewIpGroups");
    expect(rowOf(review(ghostFive(["ip1", "ip1", "ip1", "ip1", null])).rows, "SHARD_GHOST", "black_hole").status).toBe("fewIpGroups");
    expect(rowOf(review(ghostFive(["ip1", "ip1", "ip1", null, null])).rows, "SHARD_GHOST", "black_hole").status).toBe("proposed");
    expect(ipGroups([{ ipHash: null }, { ipHash: null }, { ipHash: "a" }, { ipHash: "a" }])).toBe(3);
  });
});

describe("eligibility (contract §3)", () => {
  it("drops hidden, deleted, banned and muted reports", () => {
    const extra = [
      report("SHARD_GHOST", "black_hole", 4000, GHOST_MAX, { hidden: true }),
      report("SHARD_GHOST", "black_hole", 4000, GHOST_MAX, { deleted: true }),
      report("SHARD_GHOST", "black_hole", 4000, GHOST_MAX, { banned: true }),
      report("SHARD_GHOST", "black_hole", 4000, GHOST_MAX, { muted: true }),
    ];
    const result = review([...ghostFive(), ...extra]);
    expect(result.ignored.map((i) => i.reason).sort()).toEqual(["banned", "deleted", "hidden", "muted"]);
    const row = rowOf(result.rows, "SHARD_GHOST", "black_hole");
    expect(row.players).toBe(5);
    expect(row.ignored).toEqual({ banned: 1, deleted: 1, hidden: 1, muted: 1 });
    expect(result.totals).toMatchObject({ reports: 9, counted: 5, players: 5, ignored: 4, proposed: 1 });
  });

  it("one vote per player: the latest counts; a hidden latest lets the one before count", () => {
    const reports = ghostFive();
    const older = report("SHARD_GHOST", "black_hole", 3000, GHOST_MAX, { user: reports[0].user.id, days: 20 });
    let result = review([older, ...reports]);
    expect(result.ignored).toEqual([expect.objectContaining({ id: older.id, reason: "superseded" })]);
    expect(rowOf(result.rows, "SHARD_GHOST", "black_hole").players).toBe(5);

    const hiddenLatest = report("SHARD_GHOST", "black_hole", 9000, GHOST_MAX, { user: reports[1].user.id, days: 1, hidden: true });
    result = review([...reports, hiddenLatest]);
    expect(rowOf(result.rows, "SHARD_GHOST", "black_hole").reports.map((r) => r.id)).toContain(reports[1].id);
  });

  it("drops reports older than 365 days, before --since and before a balance cutoff (the shard's own or a global one)", () => {
    const old = report("SHARD_GHOST", "black_hole", 900, GHOST_MAX, { days: 366 });
    const recent = report("SHARD_GHOST", "black_hole", 900, GHOST_MAX, { days: 200 });
    expect(review([old, recent]).ignored.map((i) => i.reason)).toEqual(["tooOld"]);

    const cutoff = (shard: string | null): RateCutoff[] => [{ shard, since: ago(100), note: "balance change" }];
    expect(review([recent], { cutoffs: cutoff("SHARD_GHOST") }).ignored.map((i) => i.reason)).toEqual(["beforeCutoff"]);
    expect(review([recent], { cutoffs: cutoff(null) }).ignored.map((i) => i.reason)).toEqual(["beforeCutoff"]);
    expect(review([recent], { cutoffs: cutoff("SHARD_FLITTER") }).ignored).toEqual([]);
    expect(review([recent], { since: ago(150) }).ignored.map((i) => i.reason)).toEqual(["beforeSince"]);
  });

  it("a bait shard's fishing report sets the base only with Wooden Bait; its trap reports need none", () => {
    const koi = { hunterFortune: 100, lizardKingLevel: 5 }; // rare: Lizard King's karma
    const reports = [
      report("SHARD_INFERNO_KOI", "fishing", 5, { ...koi, woodenBait: false }),
      report("SHARD_INFERNO_KOI", "fishing", 120, { ...koi, woodenBait: true }),
      report("SHARD_INFERNO_KOI", "trap", 60, koi),
    ];
    const result = review(reports);
    expect(result.ignored).toEqual([expect.objectContaining({ id: reports[0].id, reason: "noBait" })]);
    expect(rowOf(result.rows, "SHARD_INFERNO_KOI", "fishing").players).toBe(1);
    expect(rowOf(result.rows, "SHARD_INFERNO_KOI", "trap")).toMatchObject({ players: 1, status: "otherMethod" });
  });

  it("ignores unknown shards and methods the shard takes no reports for", () => {
    const result = review([
      report("SHARD_GHOST", "lasso", 100, { hunterFortune: 0 }),
      { ...report("SHARD_GHOST", "black_hole", 900, GHOST_MAX), shard: "SHARD_NOPE" },
    ]);
    expect(result.ignored.map((i) => i.reason)).toEqual(["notReportable", "unknownShard"]);
    expect(result.rows).toEqual([]);
  });
});

describe("outliers", () => {
  it("log-MAD: a report far from the others is flagged, listed and left out of the median", () => {
    const reports = [...ghostFive(), report("SHARD_GHOST", "black_hole", 2700, GHOST_MAX, { ip: "ip4" })];
    const row = rowOf(review(reports).rows, "SHARD_GHOST", "black_hole");
    expect(row.players).toBe(6);
    expect(row.flagged).toBe(1);
    expect(row.reports.find((r) => r.flag)).toMatchObject({ id: reports[5].id, flag: "logMad" });
    expect(row.median).toBeCloseTo(900 / row.maxStatsMultiplier, 6);
    expect(row.status).toBe("proposed");
  });

  it("needs 5 players; a MAD of 0 flags nothing", () => {
    expect([...logMadOutliers([10, 11, 12, 100])]).toEqual([]);
    expect([...logMadOutliers([10, 11, 12, 13, 100])]).toEqual([4]);
    expect([...logMadOutliers([10, 10, 10, 10, 100])]).toEqual([]);
  });

  it("below 5 players only the 20× rule flags", () => {
    const row = rowOf(
      review([report("SHARD_GHOST", "black_hole", 900, GHOST_MAX), report("SHARD_GHOST", "black_hole", 150, GHOST_MAX)]).rows,
      "SHARD_GHOST",
      "black_hole",
    );
    expect(row.reports.map((r) => r.flag)).toEqual(["far", null]); // lowest base first: 150 ÷ 5.21 < 850 ÷ 20
    expect(row.used).toBe(1);
  });

  it("a flagged report can cost the proposal its fifth player", () => {
    const reports = ghostFive(["ip1", "ip2", "ip3", "ip4", "ip5"], [900, 900, 905, 910, 4000]);
    expect(rowOf(review(reports).rows, "SHARD_GHOST", "black_hole")).toMatchObject({ players: 5, used: 4, status: "fewPlayers" });
  });
});

describe("the ±15 % threshold", () => {
  const ghost = idOf("SHARD_GHOST");
  it("proposes from a 15 % change, not below", () => {
    // median base ≈ 172.7
    expect(rowOf(review(ghostFive(), { rates: { ...RATES, [ghost]: 203 } }).rows, "SHARD_GHOST", "black_hole")).toMatchObject({
      status: "smallChange",
      proposed: null,
    });
    expect(rowOf(review(ghostFive(), { rates: { ...RATES, [ghost]: 204 } }).rows, "SHARD_GHOST", "black_hole")).toMatchObject({
      status: "proposed",
      proposed: 173,
    });
    expect(rowOf(review(ghostFive(), { rates: { ...RATES, [ghost]: 151 } }).rows, "SHARD_GHOST", "black_hole")).toMatchObject({ status: "smallChange" });
    expect(rowOf(review(ghostFive(), { rates: { ...RATES, [ghost]: 150 } }).rows, "SHARD_GHOST", "black_hole")).toMatchObject({ status: "proposed" });
  });
});

describe("re-normalising", () => {
  it("recomputes M from the stored stats and marks a client M more than 1 % off", () => {
    const reports = ghostFive();
    reports[0] = report("SHARD_GHOST", "black_hole", 860, GHOST_MAX, { clientFactor: 1.02 });
    reports[1] = report("SHARD_GHOST", "black_hole", 880, GHOST_MAX, { clientFactor: 1.005 });
    const row = rowOf(review(reports).rows, "SHARD_GHOST", "black_hole");
    expect(row.mismatches).toBe(1);
    const mismatched = row.reports.find((r) => r.id === reports[0].id)!;
    expect(mismatched.mismatch).toBe(true);
    // The base uses today's M, not the client's.
    expect(mismatched.base).toBeCloseTo(860 / row.maxStatsMultiplier, 6);
  });

  it("other methods get the same figures as information: Ghost by Charm has no Python and no King Cobra", () => {
    const charm = [1, 2, 3, 4, 5].map((i) => report("SHARD_GHOST", "charm", 280 + i, { hunterFortune: 181, leviathanLevel: 10 }, { ip: `ip${i}` }));
    const row = rowOf(review(charm).rows, "SHARD_GHOST", "charm");
    expect(row).toMatchObject({ status: "otherMethod", proposed: null, players: 5, rateMethod: "black_hole" });
    expect(row.maxStatsMultiplier).toBeCloseTo(2.91, 10);
    expect(row.median).toBeCloseTo(283 / 2.91, 6);
  });
});

describe("ordering and helpers", () => {
  it("lists proposed rows first, then by |Δ|", () => {
    const flitter = [1, 2].map((i) => report("SHARD_FLITTER", "safari", 3000, { safariFortune: 34 }, { ip: `f${i}` }));
    const charm = [report("SHARD_GHOST", "charm", 300, { hunterFortune: 181, leviathanLevel: 10 })];
    const rows = review([...charm, ...flitter, ...ghostFive()]).rows.map((r) => `${r.name}/${r.method}/${r.status}`);
    expect(rows).toEqual(["Ghost/black_hole/proposed", "Flitter/safari/fewPlayers", "Ghost/charm/otherMethod"]);
  });

  it("rounds like rates.json: whole numbers from 100, else 3 significant figures", () => {
    expect([172.7, 1049.6, 48.63, 5.437, 0.416667, 0.0080645].map(roundRate)).toEqual([173, 1050, 48.6, 5.44, 0.417, 0.00806]);
  });

  it("quantiles interpolate; holds-stats needs today ÷ base near the Max Stats M or above 2", () => {
    expect(quantile([1, 2, 3, 4], 0.25)).toBeCloseTo(1.75, 10);
    expect(quantile([5], 0.75)).toBe(5);
    expect(holdsStats(4.9, 5.21)).toBe(true);
    expect(holdsStats(2.5, 1.34)).toBe(true);
    expect(holdsStats(1.2, 5.21)).toBe(false);
    expect(holdsStats(null, 5.21)).toBe(false);
    expect(MAX_STATS).toMatchObject({ hunterFortune: 181, safariFortune: 34, woodenBait: true });
  });
});
