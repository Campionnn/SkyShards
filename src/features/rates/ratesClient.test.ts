import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RateShard } from "../../services/rateModel";
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { loadAuthToken, saveAuthToken } from "../../utilities";
import {
  buildReportBody,
  parseRatesSummary,
  parseReport,
  playersFor,
  reportCountFor,
  SUMMARY_MAX_AGE_MS,
  SUMMARY_RETRY_MS,
  type RatesSummary,
} from "./ratesClient";
import { reportMultiplier, type ReportStats } from "./reportModel";

const BODY = {
  updated: 1765940000,
  shards: {
    SHARD_GHOST: { players: 3, month: "2026-12", methods: { black_hole: { players: 2, month: "2026-12" }, charm: { players: 1, month: "2026-11" } } },
    SHARD_COD: { players: 1, month: "2026-10", methods: { trap: { players: 1, month: "2026-10" } } },
  },
};

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** A fresh module (empty cache) per test. */
const fresh = async () => {
  vi.resetModules();
  return import("./ratesClient");
};

describe("the summary body (contract §3)", () => {
  it("parses players and months per shard and method", () => {
    const summary = parseRatesSummary(BODY)!;
    expect(summary.updated).toBe(1765940000);
    expect(summary.shards.SHARD_GHOST).toEqual({
      players: 3,
      month: "2026-12",
      methods: { black_hole: { players: 2, month: "2026-12" }, charm: { players: 1, month: "2026-11" } },
    });
  });

  it("leaves malformed entries out and refuses a body that isn't a summary", () => {
    const summary = parseRatesSummary({
      shards: {
        SHARD_A: { players: 2, month: "2026-13", methods: { lasso: { players: -1 }, net: { players: 2, month: "2026-01" }, trap: "x" } },
        SHARD_B: { players: 1.5 },
        SHARD_C: "3",
        SHARD_D: { players: 4 },
      },
    })!;
    expect(summary).toEqual({
      updated: null,
      shards: { SHARD_A: { players: 2, month: null, methods: { net: { players: 2, month: "2026-01" } } }, SHARD_D: { players: 4, month: null, methods: {} } },
    });
    expect(parseRatesSummary(null)).toBeNull();
    expect(parseRatesSummary({ updated: 1 })).toBeNull();
    expect(parseRatesSummary([BODY])).toBeNull();
  });
});

describe("playersFor / reportCountFor", () => {
  const summary = parseRatesSummary(BODY) as RatesSummary;
  it("counts a shard's players, or one method's; 0 when nobody reported or there's no summary", () => {
    expect(playersFor(summary, "SHARD_GHOST")).toBe(3);
    expect(playersFor(summary, "SHARD_GHOST", "black_hole")).toBe(2);
    expect(playersFor(summary, "SHARD_GHOST", "lasso")).toBe(0);
    expect(playersFor(summary, "SHARD_NEWT")).toBe(0);
    expect(playersFor(null, "SHARD_GHOST")).toBe(0);
    expect(reportCountFor(summary, "SHARD_COD")?.month).toBe("2026-10");
    expect(reportCountFor(summary, "SHARD_NEWT")).toBeNull();
    expect(reportCountFor(null, "SHARD_COD")).toBeNull();
  });
});

describe("loadRatesSummary", () => {
  let clock = 1_000_000;
  const now = () => clock;
  beforeEach(() => {
    clock = 1_000_000;
  });

  it("GETs the public summary once for every caller, unauthenticated, and notifies subscribers", async () => {
    const { loadRatesSummary, ratesSummarySnapshot, subscribeRatesSummary } = await fresh();
    const fetch = vi.fn().mockResolvedValue(ok(BODY));
    const listener = vi.fn();
    const unsubscribe = subscribeRatesSummary(listener);
    expect(ratesSummarySnapshot()).toBeNull();

    const [a, b] = await Promise.all([loadRatesSummary({ fetch, now }), loadRatesSummary({ fetch, now })]);
    expect(a).toBe(b);
    expect(a?.shards.SHARD_GHOST.players).toBe(3);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SKYSHARDS_API_BASE.replace(/\/+$/, "")}/skyshards/rates/summary`);
    expect(init.credentials).toBe("omit");
    expect(init.headers).toBeUndefined();
    expect(ratesSummarySnapshot()).toBe(a);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("reuses the answer for 300 s (max-age), then fetches again", async () => {
    const { loadRatesSummary } = await fresh();
    const fetch = vi.fn().mockImplementation(async () => ok(BODY));
    await loadRatesSummary({ fetch, now });
    clock += SUMMARY_MAX_AGE_MS - 1;
    await loadRatesSummary({ fetch, now });
    expect(fetch).toHaveBeenCalledTimes(1);
    clock += 1;
    await loadRatesSummary({ fetch, now });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("a failure answers null, isn't retried for a minute, and keeps an earlier good answer", async () => {
    const { loadRatesSummary } = await fresh();
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("oops", { status: 503 }));
    expect(await loadRatesSummary({ fetch, now })).toBeNull();
    clock += SUMMARY_RETRY_MS - 1;
    expect(await loadRatesSummary({ fetch, now })).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    clock += 1;
    expect(await loadRatesSummary({ fetch, now })).toBeNull(); // the 503
    expect(fetch).toHaveBeenCalledTimes(2);

    fetch.mockResolvedValueOnce(ok(BODY)).mockResolvedValueOnce(ok({ nope: true }));
    clock += SUMMARY_RETRY_MS;
    const good = await loadRatesSummary({ fetch, now });
    expect(good?.shards.SHARD_COD.players).toBe(1);
    clock += SUMMARY_MAX_AGE_MS;
    expect(await loadRatesSummary({ fetch, now })).toBe(good); // a body that isn't a summary: the last good one stays
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("gives up after the budget when the API doesn't answer", async () => {
    const { loadRatesSummary } = await fresh();
    const fetch = vi.fn().mockImplementation(() => new Promise<Response>(() => {}));
    expect(await loadRatesSummary({ fetch, now, timeoutMs: 10 })).toBeNull();
  });

  it("uses the api option as the origin", async () => {
    const { loadRatesSummary } = await fresh();
    const fetch = vi.fn().mockResolvedValue(ok(BODY));
    await loadRatesSummary({ fetch, now, api: "https://api.example.com/" });
    expect(fetch.mock.calls[0][0]).toBe("https://api.example.com/skyshards/rates/summary");
  });
});

// ─── Your reports ───

/** In-memory `localStorage` (the vitest environment is `node`). */
class FakeStorage {
  private items = new Map<string, string>();
  getItem = (key: string): string | null => this.items.get(key) ?? null;
  setItem = (key: string, value: string): void => void this.items.set(key, String(value));
  removeItem = (key: string): void => void this.items.delete(key);
  clear = (): void => this.items.clear();
}

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
const GHOST: RateShard = { id: "E33", internal_id: "SHARD_GHOST", rarity: "epic" };
const KOI: RateShard = { id: "R59", internal_id: "SHARD_INFERNO_KOI", rarity: "rare" };
const MAX_GHOST: ReportStats = { hunterFortune: 181, leviathanLevel: 10, pythonLevel: 10, kingCobraLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 };
const REPORT = {
  id: "r_8f3k2m",
  shard: "SHARD_GHOST",
  method: "black_hole",
  shards: 150,
  minutes: 10,
  perHour: 900,
  base: 172.7,
  multiplier: 5.211,
  stats: MAX_GHOST,
  gear: null,
  createdAt: 1765940000,
  changeableUntil: 1765940900,
  nextReportAt: 1766026400,
};
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

describe("the Report object (contract §3)", () => {
  it("parses a report; fields that don't fit fall back, without the essentials it's no report", () => {
    expect(parseReport(REPORT)).toEqual({ ...REPORT, method: "black_hole" });
    expect(
      parseReport({
        ...REPORT,
        shards: null,
        minutes: "10",
        base: "x",
        multiplier: 0,
        stats: { hunterFortune: 181, nope: 1, woodenBait: "yes" },
        gear: { tool: " Lasso " },
        changeableUntil: undefined,
        nextReportAt: null,
      }),
    ).toEqual({
      ...REPORT,
      shards: null,
      minutes: null,
      base: null,
      multiplier: null,
      stats: { hunterFortune: 181 },
      gear: { tool: " Lasso " },
      changeableUntil: REPORT.createdAt + 15 * 60,
      nextReportAt: REPORT.createdAt + 24 * 60 * 60,
    });
    for (const bad of [null, "r", { ...REPORT, id: "" }, { ...REPORT, perHour: 0 }, { ...REPORT, createdAt: "today" }, { ...REPORT, method: 3 }])
      expect(parseReport(bad)).toBeNull();
  });
});

describe("buildReportBody", () => {
  it("a session sends shards + minutes; a known rate sends perHour; M defaults to the dialog's", () => {
    const body = buildReportBody({ shard: GHOST, method: "black_hole", measurement: { kind: "session", shards: 150, minutes: 10 }, stats: MAX_GHOST });
    expect(body).toEqual({
      shard: "SHARD_GHOST",
      method: "black_hole",
      shards: 150,
      minutes: 10,
      stats: MAX_GHOST,
      gear: null,
      multiplier: reportMultiplier(GHOST, "black_hole", MAX_GHOST),
    });
    expect(body).not.toHaveProperty("perHour");
    expect(body).not.toHaveProperty("build");
    const rate = buildReportBody({
      shard: GHOST,
      method: "black_hole",
      measurement: { kind: "rate", perHour: 900 },
      stats: MAX_GHOST,
      multiplier: 5.2,
      build: "40a6d1",
    });
    expect(rate).toMatchObject({ perHour: 900, multiplier: 5.2, build: "40a6d1" });
    expect(rate).not.toHaveProperty("shards");
  });

  it("sends only the stats the method asks, Wooden Bait for a fished bait shard, and gear only when given", () => {
    const charm = buildReportBody({
      shard: GHOST,
      method: "charm",
      measurement: { kind: "rate", perHour: 300 },
      stats: { ...MAX_GHOST, safariFortune: 34 },
      tool: "  ",
    });
    expect(charm.stats).toEqual({ hunterFortune: 181, leviathanLevel: 10 });
    expect(charm.gear).toBeNull();
    const koi = buildReportBody({
      shard: KOI,
      method: "fishing",
      measurement: { kind: "rate", perHour: 60 },
      stats: { hunterFortune: 100, lizardKingLevel: 5, woodenBait: false },
      tool: " Tier 3 rod ",
    });
    expect(koi.stats).toEqual({ hunterFortune: 100, lizardKingLevel: 5, woodenBait: false });
    expect(koi.gear).toEqual({ tool: "Tier 3 rod" });
    expect(koi.multiplier).toBeCloseTo(reportMultiplier(KOI, "fishing", koi.stats), 12);
  });
});

describe("your reports (logged in through apiFetch)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  /** Answers the summary GET with BODY, everything else with `answer`. */
  const route = (answer: (url: string, init: RequestInit) => Response) =>
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) =>
      String(url).endsWith("/skyshards/rates/summary") ? json(200, BODY) : answer(String(url), init),
    );
  const summaryCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/skyshards/rates/summary"));

  beforeEach(() => {
    vi.stubGlobal("localStorage", new FakeStorage());
    saveAuthToken(TOKEN);
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetchMyReports: GET …/mine?shard= with the Bearer token; bad entries are left out", async () => {
    const client = await fresh();
    route(() => json(200, { reports: [REPORT, { id: "broken" }] }));
    const reports = await client.fetchMyReports("SHARD_GHOST");
    expect(reports.map((r) => r.id)).toEqual(["r_8f3k2m"]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SKYSHARDS_API_BASE}/skyshards/rates/reports/mine?shard=SHARD_GHOST`);
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
    route(() => json(200, { nope: [] }));
    // A fresh module graph has its own ApiError class: match the shape.
    await expect(client.fetchMyReports()).rejects.toMatchObject({ name: "ApiError", status: 200 });
  });

  it("a 401 drops the token and throws", async () => {
    const client = await fresh();
    route(() => json(401, { detail: "Login required" }));
    await expect(client.fetchMyReports()).rejects.toMatchObject({ status: 401 });
    expect(loadAuthToken()).toBeNull();
  });

  it("sendReport: POSTs the JSON body, answers {report, replaced, flagged} and refetches the summary past the HTTP cache", async () => {
    const client = await fresh();
    route(() => json(201, { report: REPORT, replaced: true, flagged: false }));
    const listener = vi.fn();
    client.subscribeRatesSummary(listener);
    const body = client.buildReportBody({ shard: GHOST, method: "black_hole", measurement: { kind: "session", shards: 150, minutes: 10 }, stats: MAX_GHOST });
    expect(await client.sendReport(body)).toEqual({ report: { ...REPORT, method: "black_hole" }, replaced: true, flagged: false });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SKYSHARDS_API_BASE}/skyshards/rates/reports`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(body);
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    expect((summaryCalls()[0][1] as RequestInit).cache).toBe("no-cache");
    expect(client.ratesSummarySnapshot()?.shards.SHARD_GHOST.players).toBe(3);
  });

  it("sendReport: a refusal throws the API's code and retryAfter, and leaves the summary alone", async () => {
    const client = await fresh();
    route(() => json(429, { detail: { code: "shard_cooldown", message: "Already reported.", retryAfter: 75600 } }));
    const body = client.buildReportBody({ shard: GHOST, method: "black_hole", measurement: { kind: "rate", perHour: 900 }, stats: MAX_GHOST });
    await expect(client.sendReport(body)).rejects.toMatchObject({ status: 429, code: "shard_cooldown", retryAfter: 75600 });
    route(() => json(422, { detail: { code: "invalid", message: "The report is not valid.", errors: ["`stats.pythonLevel` is missing."] } }));
    await expect(client.sendReport(body)).rejects.toMatchObject({ status: 422, code: "invalid", errors: ["`stats.pythonLevel` is missing."] });
    expect(summaryCalls()).toHaveLength(0);
  });

  it("deleteReport: DELETEs the id and refetches the summary; a 404 throws not_found", async () => {
    const client = await fresh();
    route(() => new Response(null, { status: 204 }));
    await client.deleteReport("r_8f3k2m");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SKYSHARDS_API_BASE}/skyshards/rates/reports/r_8f3k2m`);
    expect(init.method).toBe("DELETE");
    await vi.waitFor(() => expect(summaryCalls()).toHaveLength(1));
    route(() => json(404, { detail: { code: "not_found", message: "No such report." } }));
    await expect(client.deleteReport("r/../x")).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect(String(fetchMock.mock.calls.at(-1)![0])).toBe(`${SKYSHARDS_API_BASE}/skyshards/rates/reports/r%2F..%2Fx`);
  });

  it("a refresh drops the answer of a summary request that started before it", async () => {
    const client = await fresh();
    let answerOld: (response: Response) => void = () => {};
    const old = { ...BODY, shards: { SHARD_GHOST: { players: 1, month: "2026-12", methods: {} } } };
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answerOld = resolve))).mockImplementation(async () => json(200, BODY));
    const stale = client.loadRatesSummary();
    const fresher = await client.refreshRatesSummary();
    answerOld(json(200, old));
    await stale;
    expect(fresher?.shards.SHARD_GHOST.players).toBe(3);
    expect(client.ratesSummarySnapshot()?.shards.SHARD_GHOST.players).toBe(3);
  });
});
