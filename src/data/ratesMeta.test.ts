import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatRatesMeta } from "../features/rates/reviewFormat";
import { loadDefaultRates, loadFusionJson, PUBLIC_DIR } from "../test/fixtures";
import { monthLabel, parseRatesMeta, rateSourceText } from "./ratesMeta";
import { SHARD_SOURCES } from "./shardSources";

describe("public/rates-meta.json matches rates.json", () => {
  const text = readFileSync(PUBLIC_DIR + "rates-meta.json", "utf8");
  const raw = JSON.parse(text) as Record<string, unknown>;
  const meta = parseRatesMeta(raw);
  const fusion = loadFusionJson();
  const rates = loadDefaultRates();
  /** Internal ids with a rates.json rate > 0 and a SHARD_SOURCES entry: the ids that need a meta entry. */
  const rated = Object.entries(fusion.shards)
    .filter(([id, shard]) => (rates[id] ?? 0) > 0 && SHARD_SOURCES[shard.internal_id])
    .map(([, shard]) => shard.internal_id)
    .sort();

  it("has an entry for every rated shard and nothing else", () => {
    const missing = rated.filter((internalId) => !meta[internalId]);
    expect(
      missing,
      "rates.json rates without a public/rates-meta.json entry: add {method, source, month} for each " +
        '(a hand-set rate: "source": "hand" and this month; `scripts/rate-review.ts --apply` writes reported ones)',
    ).toEqual([]);
    const orphans = Object.keys(raw).filter((internalId) => !rated.includes(internalId));
    expect(orphans, "public/rates-meta.json entries for shards without a rates.json rate > 0 or a SHARD_SOURCES entry: remove them").toEqual([]);
  });

  it("every entry is well-formed, names the shard's rateMethod and isn't dated in the future", () => {
    expect(
      Object.keys(raw).filter((internalId) => !meta[internalId]),
      "malformed entries (see RateMetaEntry in data/ratesMetaFile.ts)",
    ).toEqual([]);
    const wrongMethod = Object.entries(meta)
      .filter(([internalId, entry]) => SHARD_SOURCES[internalId] && entry.method !== SHARD_SOURCES[internalId].rateMethod)
      .map(([internalId, entry]) => `${internalId}: ${entry.method} ≠ ${SHARD_SOURCES[internalId].rateMethod}`);
    expect(wrongMethod, "a reclassified rateMethod (shardSources.ts) must update its rates-meta.json method too").toEqual([]);
    const thisMonth = new Date().toISOString().slice(0, 7);
    expect(Object.entries(meta).filter(([, entry]) => entry.month > thisMonth)).toEqual([]);
  });

  it("is written in the review script's format (sorted, 2-space, trailing newline)", () => {
    expect(text).toBe(formatRatesMeta(meta));
  });
});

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
