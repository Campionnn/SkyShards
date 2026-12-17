import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { monthLabel, parseRatesMeta, rateSourceText } from "./ratesMeta";

describe("rates-meta.json entries", () => {
  it("keeps good entries and leaves malformed ones out", () => {
    const meta = parseRatesMeta({
      SHARD_GHOST: { method: "black_hole", source: "reports", players: 12, month: "2026-12", spread: [150, 196] },
      SHARD_NEWT: { method: "lasso", source: "hand", month: "2025-08", players: 0, spread: [1] },
      SHARD_BAD_SOURCE: { method: "lasso", source: "guess", month: "2025-08" },
      SHARD_BAD_MONTH: { method: "lasso", source: "hand", month: "2025-13" },
      SHARD_NO_METHOD: { source: "hand", month: "2025-08" },
      SHARD_NOT_AN_OBJECT: "hand",
    });
    expect(meta).toEqual({
      SHARD_GHOST: { method: "black_hole", source: "reports", players: 12, month: "2026-12", spread: [150, 196] },
      SHARD_NEWT: { method: "lasso", source: "hand", month: "2025-08" },
    });
    expect(parseRatesMeta(null)).toEqual({});
    expect(parseRatesMeta([1, 2])).toEqual({});
  });

  it.each([
    [{ method: "black_hole", source: "reports", players: 12, month: "2026-12" }, "12 player reports, Dec 2026"],
    [{ method: "black_hole", source: "reports", players: 1, month: "2026-12" }, "1 player report, Dec 2026"],
    [{ method: "lasso", source: "hand", month: "2025-08" }, "hand-set, Aug 2025"],
  ] as const)("%o reads %s", (entry, text) => {
    expect(rateSourceText(entry)).toBe(text);
  });

  it("labels months in UTC", () => {
    expect(monthLabel("2026-01")).toBe("Jan 2026");
  });
});

describe("loadRatesMeta", () => {
  // A fresh module (empty cache) per test.
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches once from BASE_URL and caches; a failed load can be retried", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(new Response(JSON.stringify({ SHARD_GHOST: { method: "black_hole", source: "hand", month: "2025-08" }, bad: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const { loadRatesMeta, ratesMetaSnapshot, subscribeRatesMeta } = await import("./ratesMeta");
    const listener = vi.fn();
    subscribeRatesMeta(listener);

    await expect(loadRatesMeta()).rejects.toThrow("offline");
    expect(ratesMetaSnapshot()).toBeNull();
    const meta = await loadRatesMeta();
    expect(meta).toEqual({ SHARD_GHOST: { method: "black_hole", source: "hand", month: "2025-08" } });
    expect(await loadRatesMeta()).toBe(meta);
    expect(ratesMetaSnapshot()).toBe(meta);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(`${import.meta.env.BASE_URL}rates-meta.json`);
  });

  it("an HTTP error rejects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 404 })));
    const { loadRatesMeta } = await import("./ratesMeta");
    await expect(loadRatesMeta()).rejects.toThrow(/HTTP 404/);
  });
});
