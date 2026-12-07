import { afterEach, describe, expect, it, vi } from "vitest";
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import {
  answeredProfile,
  fetchHuntingStats,
  HuntingImportError,
  isValidUsername,
  normalizeResponse,
  profileLabel,
  profilesInPickerOrder,
  retryAfterSeconds,
  statusMessage,
} from "./huntingImport";

describe("normalizeResponse", () => {
  it("survives an empty or junk answer", () => {
    const r = normalizeResponse({}, "Ke5o");
    expect(r).toEqual({ username: "Ke5o", uuid: "", profileId: "", profiles: [], stats: {}, shardSources: {}, breakdown: {}, missing: [], manual: [] });
    expect(r).not.toHaveProperty("shards");
    expect(r).not.toHaveProperty("attributes");
    const junk = normalizeResponse({ username: 5, profiles: "x", stats: [1, 2], missing: "nope", breakdown: [], manual: {} }, "fallback");
    expect(junk.username).toBe("fallback");
    expect(junk.stats).toEqual({});
    expect(junk.profiles).toEqual([]);
  });

  it("keeps null (not readable) and missing (older server) apart for shards and attributes", () => {
    const off = normalizeResponse({ shards: null, attributes: null });
    expect(off.shards).toBeNull();
    expect(off.attributes).toBeNull();
    const absent = normalizeResponse({ shards: "weird", attributes: [1] });
    expect("shards" in absent).toBe(false);
    expect("attributes" in absent).toBe(false);
    const empty = normalizeResponse({ shards: {}, attributes: {} });
    expect(empty.shards).toEqual({});
    expect(empty.attributes).toEqual({});
  });

  it("keeps whole positive counts only", () => {
    const r = normalizeResponse({
      shards: { SHARD_NEWT: 12, SHARD_FLORA: 2.9, SHARD_BAD: -1, SHARD_ZERO: 0, SHARD_TEXT: "3", SHARD_NAN: Number.NaN, "": 4 },
      attributes: { decent_karma: 96, good_karma: 0.5, hunters_grasp: 232 },
    });
    expect(r.shards).toEqual({ SHARD_NEWT: 12, SHARD_FLORA: 2 });
    expect(r.attributes).toEqual({ decent_karma: 96, hunters_grasp: 232 });
  });

  it("cleans profiles: needs an id, defaults a name, drops duplicates", () => {
    const r = normalizeResponse({
      profileId: "p2",
      profiles: [
        { profileId: "p1", cuteName: "Banana", gameMode: null, selected: false, members: 2 },
        { profileId: "p2", cuteName: "", gameMode: "ironman", selected: true, members: 0 },
        { profileId: "p1", cuteName: "Dup" },
        { cuteName: "No id" },
        null,
        "junk",
      ],
    });
    expect(r.profiles).toEqual([
      { profileId: "p1", cuteName: "Banana", gameMode: null, selected: false, members: 2 },
      { profileId: "p2", cuteName: "p2", gameMode: "ironman", selected: true },
    ]);
    expect(answeredProfile(r)?.profileId).toBe("p2");
  });

  it("cleans breakdown, sources and missing lines", () => {
    const r = normalizeResponse({
      breakdown: { huntingFortune: { "Hunting Level 42": 42, Bad: "x" }, safariFortune: "nope", empty: {} },
      shardSources: { SHARD_NEWT: { huntingBox: 10, inventory: 2, junk: null } },
      missing: ["Skills API is off: Hunting level", 3, ""],
      stats: { huntingFortune: 147, unknownFutureKey: { a: 1 } },
    });
    expect(r.breakdown).toEqual({ huntingFortune: { "Hunting Level 42": 42 } });
    expect(r.shardSources).toEqual({ SHARD_NEWT: { huntingBox: 10, inventory: 2 } });
    expect(r.missing).toEqual(["Skills API is off: Hunting level"]);
    // Stats stay raw: the registry validates each key it knows and ignores the rest.
    expect(r.stats).toEqual({ huntingFortune: 147, unknownFutureKey: { a: 1 } });
  });

  it("cleans the manual list", () => {
    const r = normalizeResponse({
      manual: [
        {
          id: "centuryCake",
          label: "Starborn Century Cake",
          group: "temporary",
          input: "select",
          options: [
            { value: 0, label: "Off", add: {} },
            { value: 1, label: "On", add: { huntingFortune: 1 } },
          ],
          default: 1,
        },
        { id: "broken", label: "x", group: "temporary", input: "select", options: [], default: 0 },
      ],
    });
    expect(r.manual.map((s) => s.id)).toEqual(["centuryCake"]);
  });
});

describe("profiles", () => {
  it("labels profiles like Greenhouse", () => {
    expect(profileLabel({ cuteName: "Banana", gameMode: null })).toBe("Banana");
    expect(profileLabel({ cuteName: "Grapes", gameMode: "ironman" })).toBe("Grapes (Ironman)");
    expect(profileLabel({ cuteName: "Raspberry", gameMode: "island" })).toBe("Raspberry (Stranded)");
    expect(profileLabel({ cuteName: "Kiwi", gameMode: "bingo" })).toBe("Kiwi (Bingo)");
    expect(profileLabel({ cuteName: "Lime", gameMode: "future_mode" })).toBe("Lime (future_mode)");
  });

  it("lists the active profile first, the rest in the server's order", () => {
    const profiles = [
      { profileId: "a", cuteName: "Apple", gameMode: null, selected: false },
      { profileId: "b", cuteName: "Banana", gameMode: null, selected: false },
      { profileId: "c", cuteName: "Cherry", gameMode: null, selected: true },
    ];
    expect(profilesInPickerOrder(profiles).map((p) => p.profileId)).toEqual(["c", "a", "b"]);
  });
});

describe("errors", () => {
  it("reads Retry-After as seconds or a date, else the body's retryAfter", () => {
    expect(retryAfterSeconds("42", undefined)).toBe(42);
    expect(retryAfterSeconds(" 7 ", 99)).toBe(7);
    expect(retryAfterSeconds("0", undefined)).toBe(1);
    const now = Date.parse("2026-12-07T10:00:00Z");
    expect(retryAfterSeconds("Mon, 07 Dec 2026 10:00:30 GMT", undefined, now)).toBe(30);
    expect(retryAfterSeconds(null, 42)).toBe(42);
    expect(retryAfterSeconds("", 12.2)).toBe(13);
    expect(retryAfterSeconds("soon", "42")).toBeNull();
    expect(retryAfterSeconds(null, undefined)).toBeNull();
  });

  it("words every status like Greenhouse", () => {
    expect(statusMessage(404, "Nobody", "Player 'Nobody' not found")).toBe('Player "Nobody" not found.');
    expect(statusMessage(404, "Ke5o", "'Ke5o' has no SkyBlock profiles")).toBe("Ke5o has no SkyBlock profiles.");
    expect(statusMessage(404, "Ke5o", "Profile not found")).toContain("profile wasn't found");
    expect(statusMessage(429, "Ke5o", null, 42)).toBe("Too many imports right now. Try again in 42 s.");
    expect(statusMessage(429, "Ke5o", null)).toBe("Too many imports right now. Wait a minute and try again.");
    expect(statusMessage(502, "Ke5o", "boom")).toBe("Hypixel did not answer. Try again in a moment.");
    expect(statusMessage(503, "Ke5o", null)).toBe("Importing is unavailable right now.");
    expect(statusMessage(500, "Ke5o", null)).toBe("Import failed (HTTP 500).");
    expect(statusMessage(418, "Ke5o", "I'm a teapot")).toBe("I'm a teapot");
    expect(statusMessage(0, "Ke5o", null)).toContain("Could not reach");
  });
});

describe("fetchHuntingStats", () => {
  afterEach(() => vi.unstubAllGlobals());

  const respond = (body: unknown, init: ResponseInit = {}) =>
    vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(body), { status: 200, ...init }));

  it("validates the username without fetching", async () => {
    expect(isValidUsername("Ke5o")).toBe(true);
    expect(isValidUsername(" a_b_1 ")).toBe(true);
    expect(isValidUsername("")).toBe(false);
    expect(isValidUsername("bad name")).toBe(false);
    expect(isValidUsername("x".repeat(26))).toBe(false);
    const fetchMock = respond({});
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchHuntingStats("../etc")).rejects.toMatchObject({ status: 400, message: "Enter a Minecraft username: letters, digits and _." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("calls the hunting-stats endpoint, with ?profile= when given, and normalises the answer", async () => {
    const fetchMock = respond({
      username: "Ke5o",
      uuid: "u",
      profileId: "p2",
      profiles: [{ profileId: "p2", cuteName: "Raspberry", gameMode: null, selected: true }, { bad: 1 }],
      stats: { huntingFortune: 147 },
      shards: null,
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await fetchHuntingStats(" Ke5o ");
    expect(fetchMock.mock.calls[0][0]).toBe(`${SKYSHARDS_API_BASE}/skyshards/hunting-stats/Ke5o`);
    expect(r.profiles).toEqual([{ profileId: "p2", cuteName: "Raspberry", gameMode: null, selected: true }]);
    expect(r.shards).toBeNull();
    expect(r.missing).toEqual([]);
    await fetchHuntingStats("Ke5o", "7da0c475-1e9c-4a8f-9a3c-3b5e2f1d0a11");
    expect(fetchMock.mock.calls[1][0]).toBe(`${SKYSHARDS_API_BASE}/skyshards/hunting-stats/Ke5o?profile=7da0c475-1e9c-4a8f-9a3c-3b5e2f1d0a11`);
  });

  it("turns HTTP errors into readable messages", async () => {
    vi.stubGlobal("fetch", respond({ detail: "Player 'Nobody' not found" }, { status: 404 }));
    await expect(fetchHuntingStats("Nobody")).rejects.toMatchObject({ status: 404, message: 'Player "Nobody" not found.' });
    vi.stubGlobal("fetch", respond({ detail: "'Nobody' has no SkyBlock profiles" }, { status: 404 }));
    await expect(fetchHuntingStats("Nobody")).rejects.toMatchObject({ message: "Nobody has no SkyBlock profiles." });
    vi.stubGlobal("fetch", respond({ detail: "x" }, { status: 502 }));
    await expect(fetchHuntingStats("a")).rejects.toMatchObject({ status: 502, message: expect.stringContaining("Hypixel") });
    vi.stubGlobal("fetch", respond({ detail: "x" }, { status: 503 }));
    await expect(fetchHuntingStats("a")).rejects.toMatchObject({ status: 503, message: expect.stringContaining("unavailable") });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>oops</html>", { status: 500 })),
    );
    await expect(fetchHuntingStats("a")).rejects.toMatchObject({ status: 500, message: "Import failed (HTTP 500)." });
  });

  it("reads the wait of a 429 from Retry-After, else from the body", async () => {
    vi.stubGlobal("fetch", respond({ detail: "Too many hunting imports", retryAfter: 99 }, { status: 429, headers: { "Retry-After": "42" } }));
    await expect(fetchHuntingStats("busy_player")).rejects.toMatchObject({
      status: 429,
      retryAfter: 42,
      message: "Too many imports right now. Try again in 42 s.",
    });
    // Cross-origin the header may not be readable: the body carries the same seconds.
    vi.stubGlobal("fetch", respond({ detail: "Too many hunting imports", retryAfter: 42 }, { status: 429 }));
    await expect(fetchHuntingStats("busy_player")).rejects.toMatchObject({ retryAfter: 42, message: "Too many imports right now. Try again in 42 s." });
    // Hypixel's own 429 passed through: no seconds.
    vi.stubGlobal("fetch", respond({ detail: "Rate limited by Hypixel API. Please try again later." }, { status: 429 }));
    await expect(fetchHuntingStats("a")).rejects.toMatchObject({ retryAfter: null, message: expect.stringContaining("Wait a minute") });
  });

  it("reports an unreachable server and an unreadable answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const error = await fetchHuntingStats("a").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HuntingImportError);
    expect(error).toMatchObject({ status: 0, message: expect.stringContaining("Could not reach") });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not json", { status: 200 })),
    );
    await expect(fetchHuntingStats("a")).rejects.toMatchObject({ status: 502, message: expect.stringContaining("unreadable") });
    vi.stubGlobal("fetch", respond([1, 2, 3]));
    await expect(fetchHuntingStats("a")).rejects.toMatchObject({ status: 502 });
  });

  it("lets an abort through as an AbortError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation was aborted.", "AbortError");
      }),
    );
    const error = await fetchHuntingStats("a").catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(HuntingImportError);
    expect((error as Error).name).toBe("AbortError");

    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        controller.abort();
        return new Response(JSON.stringify({ username: "Ke5o" }));
      }),
    );
    await expect(fetchHuntingStats("a", undefined, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
