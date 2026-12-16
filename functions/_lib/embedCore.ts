// Pure parts of the share-link Pages Functions (functions/c, functions/s; docs/revamp/share-links.md §5): who is a
// link-preview crawler, the API timeout, checks on untrusted values, the JSON fetch with a deadline, and the <head>
// rewrite as a list of edits that run on HTMLRewriter (htmlRewrite.ts) or on a string (tests). No Workers APIs here, so
// vitest runs it (src/seo/embedCore.test.ts).
//
// Provenance: the generic half of SkyShards Greenhouse functions/_lib/crawlerEmbed.ts (32bf039, 2026-11-19): crawlerFor,
// timeoutFrom, the payload checks (isHttpUrl, cleanText), HeadEdit, rewritePlan (here headEdits, built from a PageHead
// instead of an API payload) and applyEditsToString. Added for share links: canonical, robots, og:image width/height set
// (not only removed), twitter:card, any HTML appended to <head> (the ss-share script), and meta tags added when the page
// has none, so a change to index.html can't silently drop a tag.

export const DEFAULT_API_ORIGIN = "https://api.skyshards.com";
/** Discord gives the whole crawl, images included, 10 s; the API gets a part of it and the page the rest. */
export const API_TIMEOUT_MS = 3000;
/** The id of Discord's component-embed <script> (the same as EMBED_SCRIPT_ID in src/share/componentEmbed.ts). */
export const COMPONENT_EMBED_SCRIPT_ID = "discord:component-embed";

/** EMBED_TIMEOUT_MS from the environment, clamped to 500–8000 ms; `fallback` when unset or invalid. */
export function timeoutFrom(raw: string | undefined | null, fallback: number = API_TIMEOUT_MS): number {
  const value = Number(raw);
  if (!raw || !Number.isFinite(value)) return fallback;
  return Math.min(8000, Math.max(500, Math.round(value)));
}

/** API_ORIGIN from the environment without trailing slashes; the production API when unset or not http(s). */
export function apiOriginFrom(raw: string | undefined | null): string {
  const value = (raw ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+$/.test(value) ? value : DEFAULT_API_ORIGIN;
}

/** Link-preview crawlers. Only Discord reads the component embed; the others read the OG / Twitter tags. */
const CRAWLER_UA =
  /discordbot|twitterbot|slackbot|facebookexternalhit|telegrambot|whatsapp|linkedinbot|embedly|redditbot|mastodon|bluesky|cardyb|iframely|skypeuripreview/i;
const DISCORD_UA = /discordbot/i;

export interface Crawler {
  /** Discordbot: the component embed as well as the OG tags. */
  discord: boolean;
}

export function crawlerFor(userAgent: string | null | undefined): Crawler | null {
  if (!userAgent || !CRAWLER_UA.test(userAgent)) return null;
  return { discord: DISCORD_UA.test(userAgent) };
}

// ------------------------------------------------------------------ untrusted values

/** An absolute http(s) URL Discord accepts (no whitespace, at most 2,048 characters). */
export const isHttpUrl = (value: unknown): value is string => typeof value === "string" && /^https?:\/\/\S+$/.test(value) && value.length <= 2048;

/** Trimmed text cut to `max` characters, or null when it isn't a non-empty string. */
export const cleanText = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** A plain object (not null, not an array), for reading API JSON field by field. */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * GET `url` as JSON within `timeoutMs`. Null for anything but a 2xx with valid JSON: an error status, a network
 * failure, a timeout or a body that isn't JSON. Never throws, so a slow or broken API can only cost the deadline.
 */
export async function fetchJson(fetcher: Fetcher, url: string, timeoutMs: number, userAgent: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, { signal: controller.signal, headers: { Accept: "application/json", "User-Agent": userAgent } });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ the <head> rewrite

export type MetaAttr = "name" | "property";

/** One change to the page's <head>. */
export type HeadEdit =
  | { op: "setTitle"; text: string }
  /** Sets the content of every matching tag, or adds one before </head> when the page has none. */
  | { op: "setMeta"; attr: MetaAttr; key: string; content: string }
  | { op: "removeMeta"; attr: MetaAttr; key: string }
  /** Sets <link rel="canonical">'s href, or adds the link before </head>. */
  | { op: "setCanonical"; href: string }
  /** Removes the page's own Discord card (the static one is about the page, not about what is shared). */
  | { op: "removeEmbedScript" }
  | { op: "appendToHead"; html: string };

export interface HeadImage {
  /** Absolute http(s) URL. */
  url: string;
  /** Pixel size when known; without it the page's og:image:width/height go (they describe the page's own image). */
  width?: number;
  height?: number;
  /** og:image:alt; the title when absent. */
  alt?: string;
}

/** What a rewritten page says about itself. */
export interface PageHead {
  /** <title>; also og:title and twitter:title unless `socialTitle` is given. */
  title: string;
  /** og:title, twitter:title when they differ from the tab's (Discord shows at most 70 bytes of a title). */
  socialTitle?: string;
  /** meta description, og:description, twitter:description; undefined keeps the page's. */
  description?: string;
  /** canonical, og:url, twitter:url. */
  url: string;
  /** og:image, twitter:image (+ size and alt); undefined keeps the page's. */
  image?: HeadImage;
  /** twitter:card; undefined keeps the page's. */
  twitterCard?: "summary" | "summary_large_image";
  /** meta robots (e.g. "noindex"); the googlebot tag goes so it can't contradict it. Undefined keeps the page's. */
  robots?: string;
  /** The serialized component embed, already validated by the caller; only Discordbot gets it. */
  componentJson?: string | null;
  /** HTML appended to <head> for every visitor, in order (the ss-share script). */
  appendHtml?: readonly string[];
}

/**
 * Everything the rewrite does to the static page's <head> (Greenhouse's rewritePlan, generalised): the title, description,
 * URL and image in the <title>, OG and Twitter tags, the canonical link and robots, the page's static card removed and
 * (Discord only) the given one appended, so there is at most one, then `appendHtml`. Fields the head doesn't set keep
 * their static values.
 */
export function headEdits(head: PageHead, crawler: Crawler | null): HeadEdit[] {
  const edits: HeadEdit[] = [];
  const meta = (attr: MetaAttr, key: string, content: string) => edits.push({ op: "setMeta", attr, key, content });
  const socialTitle = head.socialTitle ?? head.title;
  edits.push({ op: "setTitle", text: head.title });
  for (const key of ["og:title", "twitter:title"]) meta("property", key, socialTitle);
  if (head.description !== undefined) {
    meta("name", "description", head.description);
    for (const key of ["og:description", "twitter:description"]) meta("property", key, head.description);
  }
  if (head.image) {
    const { url, width, height, alt } = head.image;
    for (const key of ["og:image", "twitter:image"]) meta("property", key, url);
    meta("property", "og:image:alt", alt ?? socialTitle);
    if (width && height) {
      meta("property", "og:image:width", String(width));
      meta("property", "og:image:height", String(height));
    } else {
      for (const key of ["og:image:width", "og:image:height"]) edits.push({ op: "removeMeta", attr: "property", key });
    }
  }
  if (head.twitterCard) meta("property", "twitter:card", head.twitterCard);
  edits.push({ op: "setCanonical", href: head.url });
  for (const key of ["og:url", "twitter:url"]) meta("property", key, head.url);
  if (head.robots) {
    meta("name", "robots", head.robots);
    edits.push({ op: "removeMeta", attr: "name", key: "googlebot" });
  }
  edits.push({ op: "removeEmbedScript" });
  if (crawler?.discord && head.componentJson) edits.push({ op: "appendToHead", html: jsonScript(COMPONENT_EMBED_SCRIPT_ID, head.componentJson) });
  for (const html of head.appendHtml ?? []) edits.push({ op: "appendToHead", html });
  return edits;
}

/**
 * JSON for inside a <script>: `<`, `>`, `&` and the JS line separators become \u escapes, so the text can never close
 * the element or start a comment (the same escaping as serializeComponentEmbed).
 */
export function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** `<script id="…" type="application/json">…</script>` around JSON that is already script-safe. */
export const jsonScript = (id: string, json: string): string => `<script id="${escapeAttribute(id)}" type="application/json">${json}</script>`;

export function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Tag patterns of the string rewrite; HTMLRewriter matches the same elements by selector (htmlRewrite.ts). */
const metaPattern = (attr: MetaAttr, key: string) => new RegExp(`<meta\\s+${attr}="${escapeRegExp(key)}"\\s+content="[^"]*"\\s*\\/?>`, "g");
const CANONICAL_PATTERN = /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/g;
const EMBED_SCRIPT_PATTERN = new RegExp(`<script id="${escapeRegExp(COMPONENT_EMBED_SCRIPT_ID)}"[^>]*>[\\s\\S]*?<\\/script>`, "g");

export const metaTag = (attr: MetaAttr, key: string, content: string): string => `<meta ${attr}="${key}" content="${escapeAttribute(content)}" />`;
export const canonicalTag = (href: string): string => `<link rel="canonical" href="${escapeAttribute(href)}" />`;

/** The same edits applied to an HTML string (tests, and the build's view of what the Function does). */
export function applyEditsToString(html: string, edits: readonly HeadEdit[]): string {
  // Function replacers throughout: values may contain "$" sequences.
  const beforeHeadEnd = (source: string, insert: string) => source.replace(/<\/head>/, () => `${insert}</head>`);
  const upsert = (source: string, pattern: RegExp, tag: string) => (source.match(pattern) ? source.replace(pattern, () => tag) : beforeHeadEnd(source, tag));
  let out = html;
  for (const edit of edits) {
    switch (edit.op) {
      case "setTitle":
        out = out.replace(/<title>[\s\S]*?<\/title>/g, () => `<title>${escapeAttribute(edit.text)}</title>`);
        break;
      case "setMeta":
        out = upsert(out, metaPattern(edit.attr, edit.key), metaTag(edit.attr, edit.key, edit.content));
        break;
      case "removeMeta":
        out = out.replace(metaPattern(edit.attr, edit.key), "");
        break;
      case "setCanonical":
        out = upsert(out, CANONICAL_PATTERN, canonicalTag(edit.href));
        break;
      case "removeEmbedScript":
        out = out.replace(EMBED_SCRIPT_PATTERN, "");
        break;
      case "appendToHead":
        out = beforeHeadEnd(out, edit.html);
        break;
    }
  }
  return out;
}

/**
 * The headers of a rewritten page: not the static file any more (no validators, no length), never cached (the
 * variant depends on the User-Agent and, for /s/, on the API), and never indexed (a share is one person's calculation).
 */
export function rewrittenHeaders(source: Headers): Headers {
  const headers = new Headers(source);
  for (const name of ["ETag", "Last-Modified", "Content-Length"]) headers.delete(name);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  const vary = headers.get("Vary");
  if (!vary || !/(^|,)\s*user-agent\s*(,|$)/i.test(vary)) headers.set("Vary", vary ? `${vary}, User-Agent` : "User-Agent");
  return headers;
}
