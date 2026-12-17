import { beforeEach, describe, expect, it, vi } from "vitest";
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { parseRatesSummary, playersFor, reportCountFor, SUMMARY_MAX_AGE_MS, SUMMARY_RETRY_MS, type RatesSummary } from "./ratesClient";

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
