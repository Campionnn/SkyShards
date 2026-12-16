// What the share-link Function (functions/_middleware.ts) does with one request, without the Workers runtime:
// docs/revamp/share-links.md §5. Every GET on /c/<code> or /s/<id> gets the app shell with the share's own head (title,
// description, OG / Twitter, canonical = the share URL, noindex, the inline `ss-share` script); Discordbot also gets the
// Discord card. The card is built here from the decoded inputs (D12): decodeShare + ShareMeta (dist/share-meta.json) +
// shareCard + shareEmbed, the same module the app and the renderer use. The API is asked only by crawlers (is the
// card image rendered yet?) and for /s/<id> (the stored code). Anything that fails falls back to less: no image, the
// generic "Shared calculation" head, never an error page.
//
// Pure apart from the injected `ShareDeps`, so vitest drives every case (src/seo/sharePage.test.ts).

import { shareCard } from "../../src/share/card";
import { decodeShare } from "../../src/share/codec";
import { serializeComponentEmbed, utf8Bytes, validateComponentEmbed, EMBED_MAX_BYTES } from "../../src/share/componentEmbed";
import { shareEmbed } from "../../src/share/embed";
import type { ShareImages, ShareMeta } from "../../src/share/types";
import { apiOriginFrom, cleanText, isHttpUrl, isRecord, jsonScript, scriptSafeJson, timeoutFrom } from "./embedCore";
import type { Crawler, PageHead } from "./embedCore";

/** /s/<id>: 10 base62 characters (the API's ids). */
export const SHARE_ID_PATTERN = /^[0-9A-Za-z]{10}$/;
/** /c/<code>: a format character and base64url, no padding; the codec bounds the length (SHARE_MAX_CODE_LENGTH). */
export const SHARE_CODE_PATTERN = /^[0-9A-Za-z_-]+$/;
/** The render version the API's `ready` answers with (`?v=` on the image URLs, so a new render is a new URL). */
const RENDER_VERSION_PATTERN = /^[0-9A-Za-z_.-]{1,64}$/;

/** The head every share page that can't say more gets (a stored link the API can't find, a code that doesn't decode). */
export const GENERIC_SHARE_TITLE = "Shared calculation | SkyShards";
/** The inline script the app reads instead of asking the API again (src/features/share). */
export const SS_SHARE_SCRIPT_ID = "ss-share";

/** API budgets (ms). Discord gives the whole crawl, images included, 10 s. */
export const READY_TIMEOUT_MS = 2500;
export const STORED_TIMEOUT_CRAWLER_MS = 3000;
export const STORED_TIMEOUT_HUMAN_MS = 1500;
/** A stored share never changes: the edge keeps its JSON for a day. */
export const STORED_CACHE_SECONDS = 86_400;

export type ShareRequest =
  | { kind: "code"; code: string; shareUrl: string; siteUrl: string }
  | { kind: "id"; id: string; shareUrl: string; siteUrl: string }
  /** Under /c/ or /s/ but not a code or an id: the generic head. */
  | { kind: "invalid"; shareUrl: string; siteUrl: string };

/**
 * The share a URL names, or null outside /c/ and /s/. The share URL drops the query and hash (tracking parameters):
 * it is the canonical URL. The site URL is the request's origin, so a preview deploy or `wrangler pages dev` links to
 * itself.
 */
export function shareRequestFor(input: string | URL): ShareRequest | null {
  const url = typeof input === "string" ? new URL(input) : input;
  const match = url.pathname.match(/^\/([cs])(?:\/(.*))?$/);
  if (!match) return null;
  const siteUrl = url.origin;
  let value = (match[2] ?? "").replace(/\/+$/, "");
  try {
    value = decodeURIComponent(value);
  } catch {
    value = "";
  }
  if (match[1] === "c" && SHARE_CODE_PATTERN.test(value)) return { kind: "code", code: value, shareUrl: `${siteUrl}/c/${value}`, siteUrl };
  if (match[1] === "s" && SHARE_ID_PATTERN.test(value)) return { kind: "id", id: value, shareUrl: `${siteUrl}/s/${value}`, siteUrl };
  return { kind: "invalid", shareUrl: `${siteUrl}${url.pathname}`, siteUrl };
}

/** The API paths of a share (docs/revamp/share-links.md §6). */
export const shareApi = {
  stored: (origin: string, id: string) => `${origin}/skyshards/share/${id}.json`,
  ready: (origin: string, share: { code: string } | { id: string }) =>
    "id" in share ? `${origin}/skyshards/share/${share.id}/ready` : `${origin}/skyshards/share/c/${share.code}/ready`,
  card: (origin: string, share: { code: string } | { id: string }, v: string) =>
    "id" in share
      ? `${origin}/skyshards/share/${share.id}.png?v=${encodeURIComponent(v)}`
      : `${origin}/skyshards/share/c/${share.code}.png?v=${encodeURIComponent(v)}`,
  og: (origin: string, share: { code: string } | { id: string }, v: string) =>
    "id" in share
      ? `${origin}/skyshards/share/${share.id}/og.png?v=${encodeURIComponent(v)}`
      : `${origin}/skyshards/share/c/${share.code}/og.png?v=${encodeURIComponent(v)}`,
};

/** `GET /skyshards/share/{id}.json`, checked: the stored code, or null. */
export function parseStoredShare(raw: unknown, id: string): { code: string } | null {
  if (!isRecord(raw)) return null;
  if (raw.id !== undefined && raw.id !== id) return null;
  const code = cleanText(raw.code, 40_000);
  return code && SHARE_CODE_PATTERN.test(code) ? { code } : null;
}

/** `GET …/ready`, checked: the render version when the images exist, else null. */
export function parseReady(raw: unknown): string | null {
  if (!isRecord(raw) || raw.ready !== true) return null;
  const v = typeof raw.v === "number" && Number.isFinite(raw.v) ? String(raw.v) : raw.v;
  return typeof v === "string" && RENDER_VERSION_PATTERN.test(v) ? v : null;
}

const RARITIES = new Set(["common", "uncommon", "rare", "epic", "legendary"]);

/** dist/share-meta.json, checked enough that a broken file can't throw later: rows that don't fit are dropped. */
export function parseShareMeta(raw: unknown): ShareMeta | null {
  if (!isRecord(raw) || typeof raw.dataVersion !== "string" || !isRecord(raw.shards)) return null;
  const shards: ShareMeta["shards"] = {};
  for (const [id, row] of Object.entries(raw.shards)) {
    if (!Array.isArray(row) || row.length < 4 || !row.slice(0, 4).every((cell) => typeof cell === "string") || !RARITIES.has(row[2])) continue;
    shards[id] = [row[0], row[1], row[2], row[3]];
  }
  return { dataVersion: raw.dataVersion, shards };
}

/** The optional Function environment (wrangler.toml-free: Pages project variables, or `--binding` locally). */
export interface ShareEnv {
  /** Default https://api.skyshards.com; e.g. http://127.0.0.1:8000 for `wrangler pages dev`. */
  API_ORIGIN?: string;
  /** The crawlers' API budget in ms (500–8000); default 2,500 for `ready`, 3,000 for a stored share. */
  EMBED_TIMEOUT_MS?: string;
}

/** What the head builder needs from the outside world (the Function passes fetch / the edge cache / ASSETS). */
export interface ShareDeps {
  /** GET `url` as JSON within `timeoutMs`; null on any failure. `cacheSeconds`: through the edge cache for that long. */
  getJson(url: string, timeoutMs: number, cacheSeconds?: number): Promise<unknown>;
  /** dist/share-meta.json as JSON, or null. */
  loadMeta(): Promise<unknown>;
}

/** The inline share for the app: `{ code }` for /c/, `{ code, id }` for a stored link (src/features/share reads it). */
export const ssShareScript = (share: { code: string; id?: string }): string =>
  jsonScript(SS_SHARE_SCRIPT_ID, scriptSafeJson(share.id ? { code: share.code, id: share.id } : { code: share.code }));

/**
 * The head of a share page that can't say more (a code that doesn't decode, a stored link the API doesn't answer for,
 * missing share-meta.json): the static page, titled "Shared calculation", canonical = the share URL, never indexed,
 * without the home page's card. `code` (a stored link's) goes inline so the app needn't ask the API again.
 */
export function genericShareHead(request: ShareRequest, code?: string): PageHead {
  const id = request.kind === "id" ? request.id : undefined;
  return { title: GENERIC_SHARE_TITLE, url: request.shareUrl, robots: "noindex", appendHtml: code ? [ssShareScript({ code, id })] : [] };
}

/** The component's JSON when Discord accepts it (rules + 3,000 bytes), else null (Discord then reads the OG tags). */
function acceptedComponentJson(component: unknown): string | null {
  try {
    const json = serializeComponentEmbed(component as Parameters<typeof serializeComponentEmbed>[0]);
    return utf8Bytes(json) <= EMBED_MAX_BYTES && validateComponentEmbed({ component }, json).length === 0 ? json : null;
  } catch {
    return null;
  }
}

/**
 * The head for one share request (docs/revamp/share-links.md §5):
 *   - /c/<code>: decoded here; crawlers ask the API whether the card image is rendered (`ready`, 2.5 s) — yes: the
 *     gallery image and a 1200×630 `summary_large_image`; no: the first target's icon as thumbnail and `summary`.
 *     People cost no API call.
 *   - /s/<id>: the stored code from the API (edge-cached for a day; 3 s for crawlers, 1.5 s for people), then as /c/,
 *     with the crawlers' `ready` asked in parallel.
 * Never throws for bad input; anything missing degrades to less image, then to genericShareHead.
 */
export async function shareHead(request: ShareRequest, crawler: Crawler | null, env: ShareEnv, deps: ShareDeps): Promise<PageHead> {
  if (request.kind === "invalid") return genericShareHead(request);
  const origin = apiOriginFrom(env.API_ORIGIN);
  const share = request.kind === "id" ? { id: request.id } : { code: request.code };
  // A /c/ code is decoded before anything is fetched: a junk code costs no API call.
  const early = request.kind === "code" ? decodeShare(request.code) : null;
  if (early && !early.ok) return genericShareHead(request);
  const metaPromise = deps.loadMeta().catch(() => null);
  const readyPromise = crawler ? deps.getJson(shareApi.ready(origin, share), timeoutFrom(env.EMBED_TIMEOUT_MS, READY_TIMEOUT_MS)).catch(() => null) : null;

  let code: string;
  if (request.kind === "id") {
    const crawlerBudget = timeoutFrom(env.EMBED_TIMEOUT_MS, STORED_TIMEOUT_CRAWLER_MS);
    const timeout = crawler ? crawlerBudget : Math.min(STORED_TIMEOUT_HUMAN_MS, crawlerBudget);
    const stored = parseStoredShare(await deps.getJson(shareApi.stored(origin, request.id), timeout, STORED_CACHE_SECONDS).catch(() => null), request.id);
    if (!stored) return genericShareHead(request);
    code = stored.code;
  } else {
    code = request.code;
  }
  const id = request.kind === "id" ? request.id : undefined;
  // A stored link's code goes inline even when this build can't read it (the app explains "newer" codes itself).
  const generic = () => genericShareHead(request, request.kind === "id" ? code : undefined);

  const decoded = early ?? decodeShare(code);
  if (!decoded.ok) return generic();
  const meta = parseShareMeta(await metaPromise);
  if (!meta) return generic();

  const card = shareCard(decoded.input, meta, { site: request.siteUrl, api: origin, path: request.kind === "id" ? `/s/${request.id}` : `/c/${code}` });
  const version = readyPromise ? parseReady(await readyPromise) : null;
  const images: ShareImages | null = version ? { card: shareApi.card(origin, share, version), og: shareApi.og(origin, share, version) } : null;
  const { component, og } = shareEmbed(card, images);
  // The icon's size isn't known here (they differ): an icon image goes without width/height tags.
  const image = isHttpUrl(og.image)
    ? { image: { url: og.image, width: og.imageWidth, height: og.imageHeight, alt: card.title }, twitterCard: og.twitterCard }
    : {};
  return {
    title: `${card.title} | SkyShards`,
    socialTitle: og.title,
    description: og.description,
    url: request.shareUrl,
    ...image,
    robots: "noindex",
    componentJson: acceptedComponentJson(component),
    appendHtml: [ssShareScript({ code, id })],
  };
}
