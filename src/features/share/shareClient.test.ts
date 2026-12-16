import { describe, expect, it } from "vitest";
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { encodeShare, needsStoredLink, shareCodeUrl } from "../../share/codec";
import { SHARE_REGISTRY } from "../../share/registry.generated";
import type { ShareInput } from "../../share/types";
import { isShareCode, isShareId, loadStoredShare, makeShareLink, prepareShareImage, SHARE_API_MAX_CODE } from "./shareClient";

const API = "https://api.test";
const SITE = "https://skyshards.com";
const SHARED_AT = Math.floor(Date.UTC(2026, 11, 16, 10, 12) / 60_000);

const base: ShareInput = {
  v: 1,
  kind: "calc",
  targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
  profile: "ironman",
  instantBuyPrices: false,
  settings: { hunterFortune: 145, tiamatLevel: 2, kuudraTier: "t5" },
  pins: [],
  dataVersion: "40a6d1",
  sharedAt: SHARED_AT,
};

/** A repeatable pseudo-random sequence (counts deflate can't fold away). */
const random = (seed: number) => () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;

/** A "collector": every shard owned (≤ 20,000 each), every attribute, a custom rate for each: well past 1,900 characters. */
const longInput = (): ShareInput => {
  const next = random(12_345);
  const owned: Record<string, number> = {};
  const attributes: Record<string, number> = {};
  const customRates: Record<string, number> = {};
  for (const id of SHARE_REGISTRY) {
    owned[id] = 1 + Math.floor(next() * 20_000);
    attributes[id] = 1 + Math.floor(next() * 60);
    customRates[id] = Math.round(next() * 100_000) / 100;
  }
  return { ...base, customRates, inventory: { owned, disabled: SHARE_REGISTRY.slice(0, 4), attributes } };
};

const SHORT = encodeShare(base);
const LONG = encodeShare(longInput());
const ID = "k3Xq9TfA2b";

interface Call {
  url: string;
  init: RequestInit;
}

/** A fetch that answers `respond(call)` and records every call. */
const fakeFetch = (respond: (call: Call) => Response | Promise<Response>) => {
  const calls: Call[] = [];
  const fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  }) as typeof globalThis.fetch;
  return { fetch, calls };
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/** Never answers (unless aborted: then rejects like a real fetch). */
const hangingFetch = () => {
  const calls: Call[] = [];
  const fetch = ((input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
  }) as typeof globalThis.fetch;
  return { fetch, calls };
};

describe("fixtures", () => {
  it("has one link that fits a /c/ URL and one that doesn't", () => {
    expect(needsStoredLink(SHORT)).toBe(false);
    expect(needsStoredLink(LONG)).toBe(true);
    expect(LONG.length).toBeLessThan(SHARE_API_MAX_CODE);
  });
});

describe("makeShareLink", () => {
  it("answers a /c/ link at once, with no request, when it fits 1,900 characters", async () => {
    const { fetch, calls } = fakeFetch(() => json(500, {}));
    expect(await makeShareLink(SHORT, { fetch, api: API })).toEqual({ ok: true, kind: "c", url: shareCodeUrl(SHORT) });
    expect(await makeShareLink(SHORT, { fetch, api: API, site: "http://localhost:5181/" })).toEqual({
      ok: true,
      kind: "c",
      url: `http://localhost:5181/c/${SHORT}`,
    });
    expect(calls).toEqual([]);
  });

  it("refuses junk without a request", async () => {
    const { fetch, calls } = fakeFetch(() => json(500, {}));
    for (const junk of ["", "1abc def", "1abc/def", "1+=="])
      expect(await makeShareLink(junk, { fetch, api: API })).toEqual({ ok: false, error: { kind: "invalid", reason: "malformed" } });
    expect(await makeShareLink(`1${"A".repeat(SHARE_API_MAX_CODE)}`, { fetch, api: API })).toEqual({
      ok: false,
      error: { kind: "invalid", reason: "too-long" },
    });
    expect(calls).toEqual([]);
  });

  it("stores a long link: POST {code} as text/plain JSON (no CORS preflight) → the /s/ link", async () => {
    const { fetch, calls } = fakeFetch(() => json(201, { id: ID, url: `https://skyshards.com/s/${ID}`, stored: true, deleteToken: "tok_123" }));
    expect(await makeShareLink(LONG, { fetch, api: `${API}/` })).toEqual({ ok: true, kind: "s", url: `${SITE}/s/${ID}`, id: ID, deleteToken: "tok_123" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${API}/skyshards/share`);
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers).toEqual({ "Content-Type": "text/plain;charset=UTF-8" });
    expect(calls[0].init.credentials).toBe("omit");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ code: LONG });
  });

  it("builds the /s/ link on the page's site and keeps a dedupe answer's null token", async () => {
    const { fetch } = fakeFetch(() => json(200, { id: ID, url: `https://skyshards.com/s/${ID}`, stored: true, deleteToken: null }));
    expect(await makeShareLink(LONG, { fetch, api: API, site: "http://localhost:5181" })).toEqual({
      ok: true,
      kind: "s",
      url: `http://localhost:5181/s/${ID}`,
      id: ID,
      deleteToken: null,
    });
  });

  it("takes the API's canonical /c/ link when it answers stored: false", async () => {
    const { fetch } = fakeFetch(() => json(200, { url: `https://skyshards.com/c/${SHORT}`, stored: false }));
    expect(await makeShareLink(LONG, { fetch, api: API })).toEqual({ ok: true, kind: "c", url: shareCodeUrl(SHORT) });
  });

  it("uses SKYSHARDS_API_BASE by default", async () => {
    const { fetch, calls } = fakeFetch(() => json(201, { id: ID, stored: true, deleteToken: "t" }));
    await makeShareLink(LONG, { fetch });
    expect(calls[0].url).toBe(`${SKYSHARDS_API_BASE.replace(/\/+$/, "")}/skyshards/share`);
  });

  it.each([
    ["429 with retryAfter in the body", json(429, { detail: "slow down", retryAfter: 42 }), { kind: "rate-limited", retryAfter: 42 }],
    ["429 with a fractional retryAfter", json(429, { retryAfter: 1.2 }), { kind: "rate-limited", retryAfter: 2 }],
    ["429 with only the header", json(429, { detail: "slow down" }, { "Retry-After": "17" }), { kind: "rate-limited", retryAfter: 17 }],
    ["429 with neither", json(429, {}), { kind: "rate-limited", retryAfter: 60 }],
    ["429 with junk", json(429, { retryAfter: "soon" }), { kind: "rate-limited", retryAfter: 60 }],
    ["503 with retryAfter (renderer busy, the daily breaker)", json(503, { detail: "busy", retryAfter: 10 }), { kind: "unavailable", retryAfter: 10 }],
    ["503 without", json(503, { detail: "busy" }), { kind: "unavailable" }],
    ["500", json(500, { detail: "render failed" }), { kind: "unavailable" }],
    ["502 from nginx (not JSON)", new Response("<html>Bad Gateway</html>", { status: 502 }), { kind: "unavailable" }],
    ["400 with the renderer's word", json(400, { detail: "bad code", reason: "newer" }), { kind: "invalid", reason: "newer" }],
    ["400 with syntax", json(400, { detail: "bad code", reason: "syntax" }), { kind: "invalid", reason: "syntax" }],
    ["400 with free text", json(400, { detail: "bad", reason: "<b>no</b> way" }), { kind: "invalid", reason: "invalid" }],
    ["400 without a reason", json(400, { detail: "bad" }), { kind: "invalid", reason: "invalid" }],
    ["413", json(413, { detail: "too big" }), { kind: "invalid", reason: "too-long" }],
    ["201 with a bad id", json(201, { id: "short", stored: true, deleteToken: "t" }), { kind: "unavailable" }],
    ["201 without stored", json(201, { id: ID }), { kind: "unavailable" }],
    ["200 stored: false with a junk url", json(200, { url: "javascript:alert(1)", stored: false }), { kind: "unavailable" }],
    ["200 with an array", json(200, [ID]), { kind: "unavailable" }],
    ["200 with an empty body", new Response("", { status: 200 }), { kind: "unavailable" }],
  ])("answers a typed error for %s", async (_, response, error) => {
    const { fetch } = fakeFetch(() => response);
    expect(await makeShareLink(LONG, { fetch, api: API })).toEqual({ ok: false, error });
  });

  it("answers unavailable on a network error", async () => {
    const { fetch } = fakeFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await makeShareLink(LONG, { fetch, api: API })).toEqual({ ok: false, error: { kind: "unavailable" } });
  });

  it("answers unavailable when the budget runs out, and aborts the request", async () => {
    const { fetch, calls } = hangingFetch();
    const started = Date.now();
    expect(await makeShareLink(LONG, { fetch, api: API, timeoutMs: 30 })).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(calls[0].init.signal?.aborted).toBe(true);
  });

  it("still settles when a fetch ignores its signal", async () => {
    const fetch = (() => new Promise<Response>(() => {})) as typeof globalThis.fetch;
    expect(await makeShareLink(LONG, { fetch, api: API, timeoutMs: 30 })).toEqual({ ok: false, error: { kind: "unavailable" } });
  });

  it("stops when the caller aborts (the popover closed)", async () => {
    const { fetch, calls } = hangingFetch();
    const controller = new AbortController();
    const pending = makeShareLink(LONG, { fetch, api: API, signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(calls[0].init.signal?.aborted).toBe(true);
    // Already aborted: no request at all.
    const before = calls.length;
    expect(await makeShareLink(LONG, { fetch, api: API, signal: controller.signal })).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(calls).toHaveLength(before);
  });
});

describe("prepareShareImage", () => {
  it("asks the API to draw a code's or an id's images", async () => {
    const { fetch, calls } = fakeFetch(() => json(202, { status: "started" }));
    await expect(prepareShareImage({ code: SHORT }, { fetch, api: API })).resolves.toBeUndefined();
    await prepareShareImage({ id: ID }, { fetch, api: API });
    expect(calls.map((c) => [c.url, c.init.method, JSON.parse(String(c.init.body))])).toEqual([
      [`${API}/skyshards/share/prepare`, "POST", { code: SHORT }],
      [`${API}/skyshards/share/prepare`, "POST", { id: ID }],
    ]);
    expect(calls[0].init.headers).toEqual({ "Content-Type": "text/plain;charset=UTF-8" });
  });

  it("asks nothing for a long code (its POST already renders), a bad id or junk", async () => {
    const { fetch, calls } = fakeFetch(() => json(202, {}));
    await prepareShareImage({ code: LONG }, { fetch, api: API });
    await prepareShareImage({ id: "nope" }, { fetch, api: API });
    await prepareShareImage({ code: "1 2" }, { fetch, api: API });
    expect(calls).toEqual([]);
  });

  it("never rejects: errors, rate limits and hangs all resolve", async () => {
    await expect(prepareShareImage({ code: SHORT }, { fetch: fakeFetch(() => Promise.reject(new Error("offline"))).fetch, api: API })).resolves.toBeUndefined();
    await expect(prepareShareImage({ code: SHORT }, { fetch: fakeFetch(() => json(429, { retryAfter: 9 })).fetch, api: API })).resolves.toBeUndefined();
    await expect(prepareShareImage({ code: SHORT }, { fetch: hangingFetch().fetch, api: API, timeoutMs: 20 })).resolves.toBeUndefined();
    const throwing = (() => {
      throw new Error("sync throw");
    }) as typeof globalThis.fetch;
    await expect(prepareShareImage({ id: ID }, { fetch: throwing, api: API })).resolves.toBeUndefined();
  });
});

describe("loadStoredShare", () => {
  it("reads a stored link's code", async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { id: ID, code: LONG, createdAt: "2026-12-16T16:49:29Z", render: "abcd1234" }));
    expect(await loadStoredShare(ID, { fetch, api: API })).toEqual({ ok: true, id: ID, code: LONG, createdAt: "2026-12-16T16:49:29Z" });
    expect(calls.map((c) => [c.url, c.init.method])).toEqual([[`${API}/skyshards/share/${ID}.json`, "GET"]]);
  });

  it("is not-found for an id that can't be one, without a request", async () => {
    const { fetch, calls } = fakeFetch(() => json(200, {}));
    for (const id of ["", "k3Xq9TfA2", "k3Xq9TfA2bb", "k3Xq9-fA2b", "../../x.json"])
      expect(await loadStoredShare(id, { fetch, api: API })).toEqual({ ok: false, kind: "not-found" });
    expect(calls).toEqual([]);
  });

  it.each([
    ["404", json(404, { detail: "not found" }), "not-found"],
    ["410", json(410, {}), "not-found"],
    ["500", json(500, {}), "unavailable"],
    ["503", json(503, { retryAfter: 300 }), "unavailable"],
    ["another id", json(200, { id: "zzzzzzzzzz", code: SHORT }), "unavailable"],
    ["no code", json(200, { id: ID }), "unavailable"],
    ["a junk code", json(200, { id: ID, code: "<script>" }), "unavailable"],
    ["not JSON", new Response("oops", { status: 200 }), "unavailable"],
  ] as const)("answers %s as %s", async (_, response, kind) => {
    expect(await loadStoredShare(ID, { fetch: fakeFetch(() => response).fetch, api: API })).toEqual({ ok: false, kind });
  });

  it("is unavailable on a network error or after its budget", async () => {
    expect(await loadStoredShare(ID, { fetch: fakeFetch(() => Promise.reject(new Error("offline"))).fetch, api: API })).toEqual({
      ok: false,
      kind: "unavailable",
    });
    expect(await loadStoredShare(ID, { fetch: hangingFetch().fetch, api: API, timeoutMs: 20 })).toEqual({ ok: false, kind: "unavailable" });
  });

  it("takes an answer without an id or a date", async () => {
    expect(await loadStoredShare(ID, { fetch: fakeFetch(() => json(200, { code: SHORT })).fetch, api: API })).toEqual({
      ok: true,
      id: ID,
      code: SHORT,
      createdAt: null,
    });
  });
});

describe("shapes", () => {
  it("tells codes and ids apart by their pattern", () => {
    expect(isShareCode(SHORT)).toBe(true);
    expect(isShareCode("1a=b")).toBe(false);
    expect(isShareCode(42)).toBe(false);
    expect(isShareId(ID)).toBe(true);
    expect(isShareId(`${ID}x`)).toBe(false);
  });
});
