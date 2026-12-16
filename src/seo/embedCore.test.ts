// The pure parts of the share-link Pages Functions (functions/_lib): crawler detection, env parsing, the JSON fetch with
// a deadline, the <head> edits and both ways of applying them (string, HTMLRewriter handlers on fake elements).
import { describe, expect, it } from "vitest";
import {
  API_TIMEOUT_MS,
  DEFAULT_API_ORIGIN,
  apiOriginFrom,
  applyEditsToString,
  cleanText,
  crawlerFor,
  fetchJson,
  headEdits,
  isHttpUrl,
  jsonScript,
  rewrittenHeaders,
  scriptSafeJson,
  timeoutFrom,
} from "../../functions/_lib/embedCore";
import type { Fetcher, PageHead } from "../../functions/_lib/embedCore";
import { rewriterHandlers } from "../../functions/_lib/htmlRewrite";
import type { RewriterElement } from "../../functions/_lib/htmlRewrite";

const DISCORD_UA = "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)";
const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const SITE = "https://skyshards.com";

describe("crawler detection", () => {
  it("matches link-preview crawlers only, and tells Discord apart", () => {
    expect(crawlerFor(DISCORD_UA)).toEqual({ discord: true });
    expect(crawlerFor("Discordbot/2.0")).toEqual({ discord: true });
    expect(crawlerFor("Twitterbot/1.0")).toEqual({ discord: false });
    expect(crawlerFor("Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)")).toEqual({ discord: false });
    expect(crawlerFor("facebookexternalhit/1.1")).toEqual({ discord: false });
    expect(crawlerFor("Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)")).toEqual({ discord: false });
    expect(crawlerFor(CHROME_UA)).toBeNull();
    expect(crawlerFor("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBeNull();
    expect(crawlerFor("")).toBeNull();
    expect(crawlerFor(null)).toBeNull();
  });
});

describe("environment", () => {
  it("clamps EMBED_TIMEOUT_MS to 500–8000 ms and falls back when unset or invalid", () => {
    expect(timeoutFrom(undefined)).toBe(API_TIMEOUT_MS);
    expect(timeoutFrom("abc")).toBe(API_TIMEOUT_MS);
    expect(timeoutFrom("", 2500)).toBe(2500);
    expect(timeoutFrom("9000")).toBe(8000);
    expect(timeoutFrom("10")).toBe(500);
    expect(timeoutFrom("2500.4")).toBe(2500);
  });

  it("takes an http(s) API_ORIGIN without trailing slashes, else the production API", () => {
    expect(apiOriginFrom(undefined)).toBe(DEFAULT_API_ORIGIN);
    expect(apiOriginFrom("")).toBe(DEFAULT_API_ORIGIN);
    expect(apiOriginFrom("http://127.0.0.1:8787/")).toBe("http://127.0.0.1:8787");
    expect(apiOriginFrom(" https://api.example.com// ")).toBe("https://api.example.com");
    expect(apiOriginFrom("ftp://x")).toBe(DEFAULT_API_ORIGIN);
    expect(apiOriginFrom("https://api.example.com/path")).toBe(DEFAULT_API_ORIGIN);
  });
});

describe("untrusted values", () => {
  it("accepts only http(s) URLs Discord takes, and non-empty text cut to size", () => {
    expect(isHttpUrl("https://api.skyshards.com/x.png")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("https://a b")).toBe(false);
    expect(isHttpUrl(`https://x/${"a".repeat(2048)}`)).toBe(false);
    expect(isHttpUrl(42)).toBe(false);
    expect(cleanText("  hi  ", 10)).toBe("hi");
    expect(cleanText("abcdef", 3)).toBe("abc");
    expect(cleanText("   ", 3)).toBeNull();
    expect(cleanText(null, 3)).toBeNull();
  });

  it("makes JSON safe inside a <script>", () => {
    const json = scriptSafeJson({ code: "</script><b>&\u2028" });
    expect(json).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(json)).toEqual({ code: "</script><b>&\u2028" });
    expect(jsonScript("ss-share", json)).toBe(`<script id="ss-share" type="application/json">${json}</script>`);
  });
});

describe("fetchJson", () => {
  const respond =
    (body: string, status = 200): Fetcher =>
    async () =>
      new Response(body, { status, headers: { "Content-Type": "application/json" } });

  it("returns the JSON of a 2xx response and sends the given User-Agent", async () => {
    let seen: RequestInit | undefined;
    const fetcher: Fetcher = async (_url, init) => {
      seen = init;
      return new Response('{"ready":true}');
    };
    expect(await fetchJson(fetcher, "https://api/x", 1000, "SkyShards-Pages (link preview)")).toEqual({ ready: true });
    expect(new Headers(seen?.headers).get("User-Agent")).toBe("SkyShards-Pages (link preview)");
    expect(seen?.signal).toBeInstanceOf(AbortSignal);
  });

  it("is null for an error status, a body that isn't JSON, a network failure or a timeout, and never throws", async () => {
    expect(await fetchJson(respond('{"x":1}', 404), "https://api/x", 1000, "ua")).toBeNull();
    expect(await fetchJson(respond("<html>"), "https://api/x", 1000, "ua")).toBeNull();
    expect(
      await fetchJson(
        async () => {
          throw new TypeError("network");
        },
        "https://api/x",
        1000,
        "ua",
      ),
    ).toBeNull();
    // Hangs until aborted, like a fetch to an API that doesn't answer.
    const hang: Fetcher = (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    const started = Date.now();
    expect(await fetchJson(hang, "https://api/x", 50, "ua")).toBeNull();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

// The parts of dist/index.html the rewrite touches, in its order (og:image:width/height before og:image, as there).
const page = `<html><head>
<title>SkyShards - Hypixel SkyBlock Fusion Calculator</title>
<meta name="description" content="site" />
<meta name="robots" content="index, follow, max-snippet:-1" />
<meta name="googlebot" content="index, follow" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="SkyShards interface" />
<meta property="og:url" content="${SITE}/" />
<meta property="og:title" content="SkyShards" />
<meta property="og:description" content="site" />
<meta property="og:image" content="${SITE}/og-image.png" />
<meta property="twitter:card" content="summary_large_image" />
<meta property="twitter:url" content="${SITE}/" />
<meta property="twitter:title" content="SkyShards" />
<meta property="twitter:description" content="site" />
<meta property="twitter:image" content="${SITE}/og-image.png" />
<link rel="canonical" href="${SITE}/" />
<script id="discord:component-embed" type="application/json">{"component":{"type":17,"components":[{"type":10,"content":"home"}]}}</script>
</head><body><div id="root"></div></body></html>`;

const meta = (html: string, attr: "name" | "property", key: string) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)" />`))?.[1];
const embedScripts = (html: string) => html.match(/<script id="discord:component-embed"[^>]*>[^<]*<\/script>/g) ?? [];
const COMPONENT = '{"component":{"type":17,"components":[{"type":10,"content":"## Tiamat ×1"}]}}';
const SS_SHARE = jsonScript("ss-share", scriptSafeJson({ code: "1abc" }));

const shareHead: PageHead = {
  title: "Tiamat ×1 | SkyShards",
  description: "Ironman · Hunting Fortune 145",
  url: `${SITE}/c/1abc`,
  image: { url: `${SITE}/shardIcons/L6.png`, width: 180, height: 191 },
  twitterCard: "summary",
  robots: "noindex",
  componentJson: COMPONENT,
  appendHtml: [SS_SHARE],
};

describe("head edits", () => {
  it("rewrites title, description, URL, image, card type, canonical and robots for everyone", () => {
    const html = applyEditsToString(page, headEdits(shareHead, null));
    expect(html).toContain("<title>Tiamat ×1 | SkyShards</title>");
    for (const key of ["og:title", "twitter:title"]) expect(meta(html, "property", key), key).toBe("Tiamat ×1 | SkyShards");
    expect(meta(html, "name", "description")).toBe("Ironman · Hunting Fortune 145");
    for (const key of ["og:description", "twitter:description"]) expect(meta(html, "property", key), key).toBe("Ironman · Hunting Fortune 145");
    for (const key of ["og:image", "twitter:image"]) expect(meta(html, "property", key), key).toBe(`${SITE}/shardIcons/L6.png`);
    expect(meta(html, "property", "og:image:width")).toBe("180");
    expect(meta(html, "property", "og:image:height")).toBe("191");
    expect(meta(html, "property", "og:image:alt")).toBe("Tiamat ×1 | SkyShards");
    expect(meta(html, "property", "twitter:card")).toBe("summary");
    for (const key of ["og:url", "twitter:url"]) expect(meta(html, "property", key), key).toBe(`${SITE}/c/1abc`);
    expect(html).toContain(`<link rel="canonical" href="${SITE}/c/1abc" />`);
    expect(html.match(/canonical/g)).toHaveLength(1);
    expect(meta(html, "name", "robots")).toBe("noindex");
    expect(html).not.toContain("googlebot");
    // People get the share inline but no Discord card (the page's own card is gone too).
    expect(embedScripts(html)).toHaveLength(0);
    expect(html).toContain(`${SS_SHARE}</head>`);
  });

  it("gives Discordbot exactly one card, the share's, and other crawlers none", () => {
    const discord = applyEditsToString(page, headEdits(shareHead, { discord: true }));
    expect(embedScripts(discord)).toEqual([`<script id="discord:component-embed" type="application/json">${COMPONENT}</script>`]);
    expect(discord).not.toContain('"content":"home"');
    // The card first, then the inline share, at the end of <head>.
    expect(discord).toContain(`${COMPONENT}</script>${SS_SHARE}</head>`);
    expect(embedScripts(applyEditsToString(page, headEdits(shareHead, { discord: false })))).toHaveLength(0);
    expect(embedScripts(applyEditsToString(page, headEdits({ ...shareHead, componentJson: null }, { discord: true })))).toHaveLength(0);
  });

  it("drops the page's image size for an image of unknown size, and keeps what the head doesn't set", () => {
    const html = applyEditsToString(page, headEdits({ title: "T", description: "D", url: `${SITE}/s/abc`, image: { url: `${SITE}/x.png`, alt: "A" } }, null));
    expect(html).not.toContain("og:image:width");
    expect(html).not.toContain("og:image:height");
    expect(meta(html, "property", "og:image:alt")).toBe("A");
    expect(meta(html, "property", "twitter:card")).toBe("summary_large_image");
    expect(meta(html, "name", "robots")).toBe("index, follow, max-snippet:-1");
    expect(html).toContain("googlebot");
    const plain = applyEditsToString(page, headEdits({ title: "T", description: "D", url: `${SITE}/s/abc` }, null));
    expect(meta(plain, "property", "og:image")).toBe(`${SITE}/og-image.png`);
    expect(meta(plain, "property", "og:image:width")).toBe("1200");
  });

  it("adds a tag the page lacks before </head>, and escapes values", () => {
    const bare = "<html><head><title>x</title></head><body></body></html>";
    const html = applyEditsToString(bare, headEdits({ ...shareHead, title: 'A "b" <c> & $1' }, null));
    expect(html).toContain("<title>A &quot;b&quot; &lt;c&gt; &amp; $1</title>");
    expect(meta(html, "property", "og:title")).toBe("A &quot;b&quot; &lt;c&gt; &amp; $1");
    expect(meta(html, "name", "robots")).toBe("noindex");
    expect(meta(html, "property", "og:image:width")).toBe("180");
    expect(html).toContain(`<link rel="canonical" href="${SITE}/c/1abc" />`);
    expect(html.indexOf("og:title")).toBeLessThan(html.indexOf("</head>"));
    expect(html.endsWith(`${SS_SHARE}</head><body></body></html>`)).toBe(true);
  });
});

describe("HTMLRewriter handlers (fake elements)", () => {
  /** A fake element recording what the handlers did to it. */
  const element = () => {
    const calls: string[] = [];
    let endTag: ((tag: { before(content: string): void }) => void) | null = null;
    const el: RewriterElement = {
      setAttribute: (name, value) => calls.push(`attr ${name}=${value}`),
      setInnerContent: (content, options) => calls.push(`inner${options?.html ? " html" : ""} ${content}`),
      remove: () => calls.push("remove"),
      onEndTag: (handler) => {
        endTag = handler;
      },
    };
    const end = () => {
      const inserted: string[] = [];
      endTag?.({ before: (content) => inserted.push(content) });
      return inserted;
    };
    return { el, calls, end };
  };
  /** Runs every handler whose selector is `selector` on a fresh fake element. */
  const visit = (handlers: ReturnType<typeof rewriterHandlers>, selector: string) => {
    const fake = element();
    for (const handler of handlers.filter((h) => h.selector === selector)) handler.element(fake.el);
    return fake;
  };

  const edits = headEdits(shareHead, { discord: true });

  it("selects the same elements the string rewrite changes", () => {
    const selectors = new Set(rewriterHandlers(edits).map((h) => h.selector));
    for (const selector of [
      "title",
      'meta[property="og:title"]',
      'meta[name="description"]',
      'meta[property="og:image:width"]',
      'meta[property="twitter:card"]',
      'meta[name="robots"]',
      'meta[name="googlebot"]',
      'link[rel="canonical"]',
      'script[id="discord:component-embed"]',
      "head",
    ]) {
      expect(selectors.has(selector), selector).toBe(true);
    }
  });

  it("sets text and attributes, removes the page's card and googlebot, appends the card and the share at </head>", () => {
    const handlers = rewriterHandlers(edits);
    expect(visit(handlers, "title").calls).toEqual(["inner Tiamat ×1 | SkyShards"]);
    expect(visit(handlers, 'meta[property="og:image:height"]').calls).toEqual(["attr content=191"]);
    expect(visit(handlers, 'link[rel="canonical"]').calls).toEqual([`attr href=${SITE}/c/1abc`]);
    expect(visit(handlers, 'meta[name="googlebot"]').calls).toEqual(["remove"]);
    expect(visit(handlers, 'script[id="discord:component-embed"]').calls).toEqual(["remove"]);
    // Every tag was found above or is visited now except the ones never visited: those are added at </head>.
    for (const selector of new Set(handlers.map((h) => h.selector))) if (selector !== "head") visit(handlers, selector);
    expect(visit(handlers, "head").end()).toEqual([`<script id="discord:component-embed" type="application/json">${COMPONENT}</script>${SS_SHARE}`]);
  });

  it("adds the tags a page lacks at </head>, in the string rewrite's order", () => {
    const handlers = rewriterHandlers(edits);
    // A page with only a <title> and a <head>: no meta, link or script element is ever visited.
    visit(handlers, "title");
    const inserted = visit(handlers, "head").end().join("");
    const bare = "<html><head><title>x</title></head></html>";
    const expected = applyEditsToString(bare, edits)
      .replace(/^[\s\S]*?<\/title>/, "")
      .replace(/<\/head>[\s\S]*$/, "");
    expect(inserted).toBe(expected);
  });

  it("starts fresh for each response", () => {
    const first = rewriterHandlers(edits);
    for (const selector of new Set(first.map((h) => h.selector))) if (selector !== "head") visit(first, selector);
    const second = rewriterHandlers(edits);
    expect(visit(second, "head").end()[0]).toContain('<meta property="og:title"');
  });
});

describe("rewritten response headers", () => {
  it("drop the static file's validators, never cache, never index, and vary on the User-Agent", () => {
    const headers = rewrittenHeaders(
      new Headers({
        "Content-Type": "text/html; charset=utf-8",
        ETag: '"abc"',
        "Last-Modified": "x",
        "Content-Length": "10",
        "Cache-Control": "public, max-age=0",
      }),
    );
    expect(headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(headers.has("ETag") || headers.has("Last-Modified") || headers.has("Content-Length")).toBe(false);
    expect(headers.get("Cache-Control")).toBe("no-store");
    expect(headers.get("X-Robots-Tag")).toBe("noindex");
    expect(headers.get("Vary")).toBe("User-Agent");
    expect(rewrittenHeaders(new Headers({ Vary: "Accept-Encoding" })).get("Vary")).toBe("Accept-Encoding, User-Agent");
    expect(rewrittenHeaders(new Headers({ Vary: "user-agent" })).get("Vary")).toBe("user-agent");
  });
});
