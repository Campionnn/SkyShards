// Cloudflare Pages Function for the share links (docs/revamp/share-links.md §5). public/_routes.json invokes it on /c/* and
// /s/* only, so every other path is served as a static file and costs no Function request.
//
//   GET /c/<code>  → index.html with the share's head (title, description, OG / Twitter, canonical, noindex, ss-share);
//                    Discordbot also gets the share's Discord card; crawlers ask the API whether the image is rendered
//   GET /s/<id>    → the same, with the code from GET {API_ORIGIN}/skyshards/share/<id>.json (edge-cached for a day)
//   HEAD           → the GET's headers; other methods go to the static asset
//
// The head is planned in functions/_lib/sharePage.ts (pure, tested) and applied with HTMLRewriter (_lib/htmlRewrite.ts).
// Fail open: if the Function is skipped (quota), _redirects' "/c/* / 200" serves the plain app shell; if the asset fetch
// itself fails, the request goes on to it the same way (context.next()); if anything else here fails, the static page goes
// out as it is. Headers of a rewritten page: X-Robots-Tag noindex, no-store, Vary: User-Agent.
//
// Env (optional): API_ORIGIN (default https://api.skyshards.com), EMBED_TIMEOUT_MS (crawlers' API budget, 500–8000).

import { crawlerFor, fetchJson, headEdits, rewrittenHeaders } from "./_lib/embedCore";
import type { Fetcher } from "./_lib/embedCore";
import { applyEdits } from "./_lib/htmlRewrite";
import { genericShareHead, shareHead, shareRequestFor } from "./_lib/sharePage";
import type { ShareDeps, ShareEnv } from "./_lib/sharePage";

interface Env extends ShareEnv {
  ASSETS: { fetch(input: Request | string | URL): Promise<Response> };
}

interface PagesContext {
  request: Request;
  env: Env;
  next(input?: Request | string, init?: RequestInit): Promise<Response>;
  waitUntil(promise: Promise<unknown>): void;
}

/** The API gives `ready` with exactly this User-Agent its own per-IP render bucket (SkyShards-API skyshards_share/config.py PAGES_USER_AGENT): keep them equal. */
const API_USER_AGENT = "SkyShards-Pages (share links)";
const META_PATH = "/share-meta.json";

/** The isolate's copy of share-meta.json: it only changes with a deploy, which starts new isolates. A failure isn't kept. */
let metaMemo: Promise<unknown> | null = null;

function loadMeta(env: Env, requestUrl: string): Promise<unknown> {
  if (!metaMemo) {
    const load = env.ASSETS.fetch(new URL(META_PATH, requestUrl))
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    metaMemo = load;
    void load.then((meta) => {
      if (meta === null && metaMemo === load) metaMemo = null;
    });
  }
  return metaMemo;
}

/**
 * fetch through the zone's edge cache (Workers' caches.default): a hit answers at once, an OK miss is stored for
 * `seconds`. Errors are never cached. The cache is a no-op where it doesn't exist (a *.pages.dev preview).
 */
function cachedFetcher(seconds: number, waitUntil: (promise: Promise<unknown>) => void): Fetcher {
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  return async (url, init) => {
    const hit = cache ? await cache.match(url).catch(() => undefined) : undefined;
    if (hit) return hit;
    const response = await fetch(url, init);
    if (cache && response.ok) {
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", `public, max-age=${seconds}`);
      waitUntil(cache.put(url, new Response(response.clone().body, { status: response.status, headers })).catch(() => undefined));
    }
    return response;
  };
}

function shareDeps(context: PagesContext): ShareDeps {
  return {
    getJson: (url, timeoutMs, cacheSeconds) =>
      fetchJson(cacheSeconds ? cachedFetcher(cacheSeconds, (p) => context.waitUntil(p)) : (input, init) => fetch(input, init), url, timeoutMs, API_USER_AGENT),
    loadMeta: () => loadMeta(context.env, context.request.url),
  };
}

export const onRequest = async (context: PagesContext): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return context.next();
  const share = (() => {
    try {
      return shareRequestFor(request.url);
    } catch {
      return null;
    }
  })();
  if (!share) return context.next();
  // "/" from the asset server is index.html with a 200 for certain (the share path itself would go through _redirects). A
  // fetch that fails (throws or rejects) is null: the request goes on as if the Function weren't there (_redirects serves
  // the shell), never a 500.
  const shell = async (): Promise<Response | null> => {
    try {
      return await env.ASSETS.fetch(new URL("/", request.url));
    } catch {
      return null;
    }
  };
  // HEAD: the GET's headers (noindex above all), without planning a head nobody reads.
  if (request.method === "HEAD") {
    const page = await shell();
    if (!page) return context.next();
    return page.status === 200 ? new Response(null, { status: 200, headers: rewrittenHeaders(page.headers) }) : page;
  }
  const crawler = crawlerFor(request.headers.get("User-Agent"));

  // The page and the head in parallel.
  const pagePromise = shell();
  const headPromise = shareHead(share, crawler, env, shareDeps(context)).catch(() => genericShareHead(share));

  const page = await pagePromise;
  if (!page) return context.next();
  try {
    const type = page.headers.get("Content-Type") ?? "";
    if (page.status !== 200 || !type.includes("text/html")) return page;
    const rewritten = applyEdits(page, headEdits(await headPromise, crawler));
    return new Response(rewritten.body, { status: 200, headers: rewrittenHeaders(rewritten.headers) });
  } catch {
    return page;
  }
};
