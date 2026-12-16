// The share-link Function's plan (functions/_lib/sharePage.ts): which share a URL names, what the API answers are worth,
// and the head every case gets — crawler or person, image ready or not, /c/ valid or not, /s/ found, missing or slow —
// applied to the real home page the Function rewrites.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { applyEditsToString, fetchJson, headEdits } from "../../functions/_lib/embedCore";
import type { Fetcher, PageHead } from "../../functions/_lib/embedCore";
import {
  GENERIC_SHARE_TITLE,
  READY_TIMEOUT_MS,
  STORED_CACHE_SECONDS,
  STORED_TIMEOUT_CRAWLER_MS,
  STORED_TIMEOUT_HUMAN_MS,
  parseReady,
  parseShareMeta,
  parseStoredShare,
  shareApi,
  shareHead,
  shareRequestFor,
} from "../../functions/_lib/sharePage";
import type { ShareDeps, ShareEnv, ShareRequest } from "../../functions/_lib/sharePage";
import { encodeShare } from "../share/codec";
import { validateComponentEmbed } from "../share/componentEmbed";
import { buildShareMeta } from "../share/meta";
import { SHARE_REGISTRY } from "../share/registry.generated";
import type { ShareInput } from "../share/types";
import type { FusionJson } from "../types/types";
import { routeCards } from "./embeds";
import { buildHomePage } from "./staticPages";

const SITE = "https://skyshards.com";
const API = "https://api.skyshards.com";
const DISCORD = { discord: true };
const root = resolve(__dirname, "../..");
const fusion = JSON.parse(readFileSync(resolve(root, "public/fusion-data.json"), "utf-8")) as FusionJson;
const meta = buildShareMeta(fusion, __SHARE_DATA_VERSION__);
/** What the Function rewrites: dist/index.html, with the home page's own card. */
const homePage = buildHomePage(readFileSync(resolve(root, "index.html"), "utf-8"), routeCards("325 shards · 1 fusion recipe").get("/"));

const input: ShareInput = {
  v: 1,
  kind: "calc",
  targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
  profile: "ironman",
  instantBuyPrices: false,
  settings: { hunterFortune: 145 },
  pins: [],
  dataVersion: __SHARE_DATA_VERSION__,
  sharedAt: Math.floor(Date.UTC(2026, 11, 16) / 60_000),
};
const code = encodeShare(input);
/** Two targets: the Discord card shows the rendered picture (a gallery) only from two targets on (FIX1, review P1-3). */
const pair = encodeShare({ ...input, targets: [...input.targets, { internalId: "SHARD_PYTHON", quantity: 64 }] });
const ID = "Ab3dE5gH9k";

const request = (path: string): ShareRequest => shareRequestFor(`${SITE}${path}`)!;

interface Call {
  url: string;
  timeoutMs: number;
  cacheSeconds?: number;
}

/** Fake deps: `answers` by URL (a function is called, so it can hang or throw); records every API call. */
const fakeDeps = (answers: Record<string, unknown> = {}, shareMeta: unknown = meta) => {
  const calls: Call[] = [];
  const deps: ShareDeps = {
    getJson: async (url, timeoutMs, cacheSeconds) => {
      calls.push(cacheSeconds === undefined ? { url, timeoutMs } : { url, timeoutMs, cacheSeconds });
      const answer = answers[url];
      return typeof answer === "function" ? (answer as () => unknown)() : (answer ?? null);
    },
    loadMeta: async () => shareMeta,
  };
  return { deps, calls };
};

const metaOf = (html: string, attr: "name" | "property", key: string) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)" />`))?.[1];
const cards = (html: string) => [...html.matchAll(/<script id="discord:component-embed" type="application\/json">([^<]*)<\/script>/g)].map((m) => m[1]);
const ssShare = (html: string) => {
  const found = [...html.matchAll(/<script id="ss-share" type="application\/json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]) as unknown);
  return found.length === 1 ? found[0] : found;
};
const rewrite = (head: PageHead, crawler: { discord: boolean } | null) => applyEditsToString(homePage, headEdits(head, crawler));

describe("share requests", () => {
  it("reads /c/<code> and /s/<id>, canonical without query or trailing slash, the site from the request", () => {
    expect(shareRequestFor(`${SITE}/c/${code}?utm_source=x#y`)).toEqual({ kind: "code", code, shareUrl: `${SITE}/c/${code}`, siteUrl: SITE });
    expect(shareRequestFor(`${SITE}/c/${code}/`)).toMatchObject({ kind: "code", code });
    expect(shareRequestFor(`${SITE}/s/${ID}`)).toEqual({ kind: "id", id: ID, shareUrl: `${SITE}/s/${ID}`, siteUrl: SITE });
    expect(shareRequestFor(`http://127.0.0.1:8788/s/${ID}`)).toMatchObject({ siteUrl: "http://127.0.0.1:8788", shareUrl: `http://127.0.0.1:8788/s/${ID}` });
  });

  it("anything else under /c/ or /s/ is invalid; other paths are not shares", () => {
    for (const path of ["/c/", "/c", "/c/a b", "/c/x/y", "/c/%E0%A4%A", "/s/short", "/s/Ab3dE5gH9k1", "/s/Ab3dE5gH9!"]) {
      expect(shareRequestFor(`${SITE}${path}`)?.kind, path).toBe("invalid");
    }
    for (const path of ["/", "/recipes", "/shards/tiamat", "/cc/x", "/sx"]) expect(shareRequestFor(`${SITE}${path}`), path).toBeNull();
  });

  it("knows the API's share paths", () => {
    expect(shareApi.stored(API, ID)).toBe(`${API}/skyshards/share/${ID}.json`);
    expect(shareApi.ready(API, { code: "1abc" })).toBe(`${API}/skyshards/share/c/1abc/ready`);
    expect(shareApi.ready(API, { id: ID })).toBe(`${API}/skyshards/share/${ID}/ready`);
    expect(shareApi.card(API, { code: "1abc" }, "7")).toBe(`${API}/skyshards/share/c/1abc.png?v=7`);
    expect(shareApi.og(API, { id: ID }, "7")).toBe(`${API}/skyshards/share/${ID}/og.png?v=7`);
  });
});

describe("API answers, checked", () => {
  it("a stored share: its code, when the id matches", () => {
    expect(parseStoredShare({ id: ID, code: "1abc", createdAt: 1, render: 2 }, ID)).toEqual({ code: "1abc" });
    expect(parseStoredShare({ code: "1abc" }, ID)).toEqual({ code: "1abc" });
    expect(parseStoredShare({ id: "other12345", code: "1abc" }, ID)).toBeNull();
    expect(parseStoredShare({ id: ID, code: "<script>" }, ID)).toBeNull();
    expect(parseStoredShare(null, ID)).toBeNull();
    expect(parseStoredShare([], ID)).toBeNull();
  });

  it("ready: the render version only when ready", () => {
    expect(parseReady({ ready: true, v: "a1" })).toBe("a1");
    expect(parseReady({ ready: true, v: 3 })).toBe("3");
    expect(parseReady({ ready: false, v: "a1" })).toBeNull();
    expect(parseReady({ ready: true })).toBeNull();
    expect(parseReady({ ready: true, v: "a b" })).toBeNull();
    expect(parseReady("ready")).toBeNull();
  });

  it("share-meta.json: rows that don't fit are dropped, a broken file is null", () => {
    // Extra fields (the renderer's `registry`) are dropped: the Function decodes with the registry it was bundled with,
    // which is the same deploy's as share-meta.json's.
    expect(parseShareMeta(meta)).toEqual({ dataVersion: meta.dataVersion, shards: meta.shards });
    expect(parseShareMeta({ ...meta, registry: ["SHARD_X"] })).toEqual({ dataVersion: meta.dataVersion, shards: meta.shards });
    expect(parseShareMeta({ dataVersion: "abc123", shards: { A: ["C1", "A", "common", "a"], B: ["C2", "B", "mythic", "b"], C: "x" } })).toEqual({
      dataVersion: "abc123",
      shards: { A: ["C1", "A", "common", "a"] },
    });
    expect(parseShareMeta({ shards: {} })).toBeNull();
    expect(parseShareMeta(null)).toBeNull();
  });
});

describe("/c/<code>", () => {
  it("people: the share's head from the inputs, no API call, the icon, the code inline, no Discord card", async () => {
    const { deps, calls } = fakeDeps();
    const head = await shareHead(request(`/c/${code}`), null, {}, deps);
    expect(calls).toEqual([]);
    expect(head).toMatchObject({
      title: "1x Tiamat | SkyShards",
      socialTitle: "1x Tiamat | SkyShards",
      url: `${SITE}/c/${code}`,
      robots: "noindex",
      image: { url: `${SITE}/shardIcons/L6.png`, alt: "1x Tiamat" },
      twitterCard: "summary",
    });
    expect(head.description).toContain("Ironman");
    const html = rewrite(head, null);
    expect(html).toContain("<title>1x Tiamat | SkyShards</title>");
    expect(metaOf(html, "property", "og:url")).toBe(`${SITE}/c/${code}`);
    expect(html).toContain(`<link rel="canonical" href="${SITE}/c/${code}" />`);
    expect(metaOf(html, "name", "robots")).toBe("noindex");
    expect(html).not.toContain("googlebot");
    expect(metaOf(html, "property", "og:image")).toBe(`${SITE}/shardIcons/L6.png`);
    // The site screenshot's 1200×630 doesn't describe the icon.
    expect(html).not.toContain("og:image:width");
    expect(metaOf(html, "property", "twitter:card")).toBe("summary");
    expect(cards(html)).toEqual([]);
    expect(ssShare(html)).toEqual({ code });
  });

  it("Discordbot, image not ready (or the API down): exactly one card — the share's, with the icon thumbnail", async () => {
    const { deps, calls } = fakeDeps({ [shareApi.ready(API, { code })]: { ready: false } });
    const head = await shareHead(request(`/c/${code}`), DISCORD, {}, deps);
    expect(calls).toEqual([{ url: shareApi.ready(API, { code }), timeoutMs: READY_TIMEOUT_MS }]);
    const html = rewrite(head, DISCORD);
    const found = cards(html);
    expect(found).toHaveLength(1);
    expect(validateComponentEmbed(JSON.parse(found[0]), found[0])).toEqual([]);
    expect(found[0]).toContain("Tiamat");
    expect(found[0]).toContain(`${SITE}/shardIcons/L6.png`);
    expect(found[0]).not.toContain('"type":12');
    expect(found[0]).not.toContain("325 shards");
    expect(metaOf(html, "property", "twitter:card")).toBe("summary");
    // The API down looks the same.
    const down = await shareHead(request(`/c/${code}`), DISCORD, {}, fakeDeps({ [shareApi.ready(API, { code })]: () => Promise.reject(new Error("x")) }).deps);
    expect(down).toEqual(head);
  });

  it("crawlers, image ready: the 1200×630 OG image (summary_large_image); the gallery card from two targets on", async () => {
    const env: ShareEnv = { API_ORIGIN: "http://127.0.0.1:9999/", EMBED_TIMEOUT_MS: "1200" };
    const local = "http://127.0.0.1:9999";
    const { deps, calls } = fakeDeps({
      [shareApi.ready(local, { code })]: { ready: true, v: "r7" },
      [shareApi.ready(local, { code: pair })]: { ready: true, v: "r7" },
    });
    const head = await shareHead(request(`/c/${code}`), DISCORD, env, deps);
    expect(calls).toEqual([{ url: shareApi.ready(local, { code }), timeoutMs: 1200 }]);
    expect(head.image).toEqual({ url: shareApi.og(local, { code }, "r7"), width: 1200, height: 630, alt: "1x Tiamat" });
    expect(head.twitterCard).toBe("summary_large_image");
    const html = rewrite(head, DISCORD);
    // One target: the card is the icon and the text (the picture would repeat them); the OG image stays.
    expect(cards(html)[0]).not.toContain(`"type":12`);
    expect(cards(html)[0]).not.toContain(shareApi.card(local, { code }, "r7"));
    expect([metaOf(html, "property", "og:image:width"), metaOf(html, "property", "og:image:height")]).toEqual(["1200", "630"]);
    // Two targets: the gallery card.
    const two = cards(rewrite(await shareHead(request(`/c/${pair}`), DISCORD, env, deps), DISCORD))[0];
    expect(validateComponentEmbed(JSON.parse(two), two)).toEqual([]);
    expect(two).toContain(`"type":12`);
    expect(two).toContain(shareApi.card(local, { code: pair }, "r7"));
    // Other crawlers: the same OG, no Discord card.
    const twitter = rewrite(await shareHead(request(`/c/${code}`), { discord: false }, env, deps), { discord: false });
    expect(metaOf(twitter, "property", "og:image")).toBe(shareApi.og(local, { code }, "r7"));
    expect(cards(twitter)).toEqual([]);
  });

  it("a code that doesn't decode (or an invalid path): the plain page, titled 'Shared calculation', noindex, no card", async () => {
    for (const path of ["/c/9zzzz", "/c/1", `/c/${code.slice(0, -4)}`, "/c/", "/c/a/b"]) {
      const { deps, calls } = fakeDeps();
      const head = await shareHead(request(path), DISCORD, {}, deps);
      expect(head, path).toEqual({ title: GENERIC_SHARE_TITLE, url: request(path).shareUrl, robots: "noindex", appendHtml: [] });
      const html = rewrite(head, DISCORD);
      expect(html, path).toContain(`<title>${GENERIC_SHARE_TITLE}</title>`);
      expect(cards(html), path).toEqual([]);
      expect(metaOf(html, "name", "robots"), path).toBe("noindex");
      // The page's own description and image stay; a code that doesn't decode costs no API call, even for crawlers.
      expect(metaOf(html, "property", "og:image"), path).toBe(`${SITE}/og-image.png`);
      expect(calls, path).toEqual([]);
    }
  });

  it("share-meta.json missing: the generic head (fail open)", async () => {
    const head = await shareHead(request(`/c/${code}`), null, {}, fakeDeps({}, null).deps);
    expect(head.title).toBe(GENERIC_SHARE_TITLE);
  });

  it("a shard this build doesn't know is counted, never named, and the card stays valid", async () => {
    const other = encodeShare({ ...input, targets: [{ internalId: "SHARD_TIAMAT", quantity: 2 }, ...input.targets] });
    const trimmed = { ...meta, shards: Object.fromEntries(Object.entries(meta.shards).filter(([id]) => id !== "SHARD_TIAMAT")) };
    const head = await shareHead(request(`/c/${other}`), DISCORD, {}, fakeDeps({}, trimmed).deps);
    const found = cards(rewrite(head, DISCORD));
    expect(found).toHaveLength(1);
    expect(validateComponentEmbed(JSON.parse(found[0]), found[0])).toEqual([]);
    expect(head.title).not.toContain("Tiamat");
  });

  it("a newer link's shards (past this deploy's registry) count in the title's '+N more', never vanish", async () => {
    const newer = [...SHARE_REGISTRY, "SHARD_FROM_THE_FUTURE"];
    const future = encodeShare({ ...input, targets: [...input.targets, { internalId: "SHARD_FROM_THE_FUTURE", quantity: 3 }] }, newer);
    const head = await shareHead(request(`/c/${future}`), DISCORD, {}, fakeDeps().deps);
    expect(head.title).toBe("2 shards: 1x Tiamat +1 more | SkyShards");
    const found = cards(rewrite(head, DISCORD));
    expect(found).toHaveLength(1);
    expect(validateComponentEmbed(JSON.parse(found[0]), found[0])).toEqual([]);
    expect(found[0]).toContain("+1 more");
  });
});

describe("/s/<id>", () => {
  const stored = { id: ID, code, createdAt: 1, render: 1 };

  it("people: the stored code (edge-cached for a day, 1.5 s), the card links /s/<id>, code and id inline", async () => {
    const { deps, calls } = fakeDeps({ [shareApi.stored(API, ID)]: stored });
    const head = await shareHead(request(`/s/${ID}`), null, {}, deps);
    expect(calls).toEqual([{ url: shareApi.stored(API, ID), timeoutMs: STORED_TIMEOUT_HUMAN_MS, cacheSeconds: STORED_CACHE_SECONDS }]);
    expect(head).toMatchObject({ title: "1x Tiamat | SkyShards", url: `${SITE}/s/${ID}`, robots: "noindex" });
    const html = rewrite(head, null);
    expect(ssShare(html)).toEqual({ code, id: ID });
    expect(html).toContain(`<link rel="canonical" href="${SITE}/s/${ID}" />`);
  });

  it("crawlers: 3 s for the stored code and `ready` asked in parallel; ready → the id's images", async () => {
    // A two-target share, so the card shows the id's gallery picture (one target has none since FIX1).
    const { deps, calls } = fakeDeps({ [shareApi.stored(API, ID)]: { ...stored, code: pair }, [shareApi.ready(API, { id: ID })]: { ready: true, v: "9" } });
    const head = await shareHead(request(`/s/${ID}`), DISCORD, {}, deps);
    expect(calls).toEqual([
      { url: shareApi.ready(API, { id: ID }), timeoutMs: READY_TIMEOUT_MS },
      { url: shareApi.stored(API, ID), timeoutMs: STORED_TIMEOUT_CRAWLER_MS, cacheSeconds: STORED_CACHE_SECONDS },
    ]);
    expect(head.image?.url).toBe(shareApi.og(API, { id: ID }, "9"));
    const found = cards(rewrite(head, DISCORD));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(shareApi.card(API, { id: ID }, "9"));
    expect(found[0]).toContain(`${SITE}/s/${ID}`);
  });

  it("missing (404 → null), or a payload that isn't a share: 'Shared calculation', noindex, no card, nothing inline", async () => {
    for (const answer of [null, { id: ID }, { id: "zzzzzzzzzz", code }, "nope"]) {
      const head = await shareHead(request(`/s/${ID}`), DISCORD, {}, fakeDeps({ [shareApi.stored(API, ID)]: answer }).deps);
      expect(head).toEqual({ title: GENERIC_SHARE_TITLE, url: `${SITE}/s/${ID}`, robots: "noindex", appendHtml: [] });
      const html = rewrite(head, DISCORD);
      expect(cards(html)).toEqual([]);
      expect(ssShare(html)).toEqual([]);
    }
  });

  it("a stored code this build can't read: the generic head, but the code inline for the app to explain", async () => {
    const head = await shareHead(request(`/s/${ID}`), null, {}, fakeDeps({ [shareApi.stored(API, ID)]: { id: ID, code: "9future" } }).deps);
    expect(head.title).toBe(GENERIC_SHARE_TITLE);
    expect(ssShare(rewrite(head, null))).toEqual({ code: "9future", id: ID });
  });

  it("an API that doesn't answer: people wait at most their budget, then get the generic head", async () => {
    const hang: Fetcher = (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    const deps: ShareDeps = { getJson: (url, timeoutMs) => fetchJson(hang, url, timeoutMs, "test"), loadMeta: async () => meta };
    const started = Date.now();
    // EMBED_TIMEOUT_MS lowers the crawlers' budget, and people's with it.
    const head = await shareHead(request(`/s/${ID}`), null, { EMBED_TIMEOUT_MS: "500" }, deps);
    expect(Date.now() - started).toBeLessThan(STORED_TIMEOUT_HUMAN_MS);
    expect(head.title).toBe(GENERIC_SHARE_TITLE);
  });
});
