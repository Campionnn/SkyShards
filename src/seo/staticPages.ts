// Build-time HTML for each route and each shard page: the app shell (dist/index.html)
// with the page's own title, description and canonical URL, and (for the pages in
// pageBodies.ts and the Markdown content pages) its own <noscript> body. Pure string work;
// the file I/O is in vite.config.ts.

import { parseMarkdown } from "../content/markdown";
import { renderDocBody, renderStandalonePage } from "../content/renderHtml";
import type { ContentDoc } from "../content/types";
import { EMBED_SCRIPT_ID, componentEmbedScriptFor } from "../share/componentEmbed";
import type { Container } from "../share/componentEmbed";
import { NOT_FOUND_TITLE, SITE_ROUTES, SITE_URL } from "./routes";
import type { ShardPageMeta } from "./shardPages";

export interface StaticPage {
  /** Path inside dist/, e.g. "recipes.html". */
  file: string;
  url: string;
  html: string;
}

/** Noscript bodies by path ("/shards/ghost"), from pageBodies.ts. */
export type PageBodies = ReadonlyMap<string, string>;

/** Discord component cards by path ("/recipes"; src/seo/embeds.ts). A page without one keeps only its OG tags. */
export type PageCards = ReadonlyMap<string, Container>;

/** A shard page's link preview: its Discord card and the image its OG / Twitter tags show (the shard's icon; null keeps the site's). */
export interface ShardPageCard {
  component: Container | null;
  image: { url: string; alt: string; width?: number; height?: number } | null;
}

const EMBED_SCRIPT_PATTERN = new RegExp(`\\s*<script id="${EMBED_SCRIPT_ID}"[^>]*>[\\s\\S]*?<\\/script>`, "g");

/**
 * Puts the Discord component-embed <script> at the end of <head> (replacing any earlier one), or removes it when
 * `component` is null or breaks one of Discord's rules (Discord then shows the OG tags). From Greenhouse
 * src/wiki/staticPages.ts.
 */
export function setComponentEmbed(html: string, component: Container | null | undefined): string {
  const without = html.replace(EMBED_SCRIPT_PATTERN, "");
  const script = component ? componentEmbedScriptFor(component) : null;
  // Function replacer: the JSON may contain "$" sequences.
  return script ? without.replace(/<\/head>/, () => `  ${script}\n  </head>`) : without;
}

/** dist/index.html (the home page, and what the share Function rewrites) with the home page's card. */
export function buildHomePage(template: string, card: Container | null | undefined): string {
  return setComponentEmbed(template, card);
}

/** The app shell with a page's own title, description, canonical URL and social tags. */
function pageHtml(template: string, page: { url: string; title: string; description: string; indexed: boolean }): string {
  const { url, title, description } = page;
  let html = template.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  html = setMeta(html, "name", "description", description);
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:title", title);
  html = setMeta(html, "property", "og:description", description);
  html = setMeta(html, "property", "twitter:url", url);
  html = setMeta(html, "property", "twitter:title", title);
  html = setMeta(html, "property", "twitter:description", description);
  html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, () => `<link rel="canonical" href="${escapeAttr(url)}" />`);
  if (!page.indexed) html = html.replace(/<meta name="robots" content="[^"]*"\s*\/?>/, '<meta name="robots" content="noindex, follow" />');
  return html;
}

/** index.html's page text for crawlers: the <noscript> that holds an <h1> (not a tracking pixel's). */
const BODY_NOSCRIPT = /<noscript>(?:(?!<\/noscript>)[\s\S])*?<h1>[\s\S]*?<\/noscript>/;

/**
 * The page's own body (pageBodies.ts) in place of index.html's generic <noscript> text; added before </body> when the
 * shell has none. `body` must already be HTML-escaped.
 */
export function withNoscriptBody(html: string, body: string): string {
  const noscript = `<noscript>\n      <div style="padding: 2rem; font-family: Arial, sans-serif">${body}</div>\n    </noscript>`;
  return BODY_NOSCRIPT.test(html) ? html.replace(BODY_NOSCRIPT, () => noscript) : html.replace(/<\/body>/, () => `  ${noscript}\n  </body>`);
}

/**
 * dist/<route>.html for every route except "/" (that is index.html itself); a route in `bodies` gets its own noscript
 * body, one in `cards` its Discord card (the template's card, if any, never carries over).
 */
export function buildRoutePages(template: string, siteUrl: string = SITE_URL, bodies: PageBodies = new Map(), cards: PageCards = new Map()): StaticPage[] {
  return SITE_ROUTES.filter((route) => route.path !== "/").map((route) => {
    const url = `${siteUrl}${route.path}`;
    const html = setComponentEmbed(pageHtml(template, { ...route, url }), cards.get(route.path));
    const body = bodies.get(route.path);
    return { file: `${route.path.slice(1)}.html`, url, html: body ? withNoscriptBody(html, body) : html };
  });
}

/** The content pages written in Markdown (S7): route → source file, relative to the project root. */
export const CONTENT_PAGES: ReadonlyArray<{ path: string; source: string }> = [
  { path: "/guide", source: "src/content/guide.md" },
  { path: "/about", source: "src/content/about.md" },
  { path: "/privacy-policy", source: "src/content/privacy.md" },
];

/** The plain privacy page advertisers are linked to: written from privacy.md, it replaces /client-privacy-policy's app shell. */
export const CLIENT_PRIVACY = { path: "/client-privacy-policy", file: "client-privacy-policy.html", source: "src/content/privacy.md" } as const;

export interface ContentPages {
  /** Noscript bodies by route path (merge with pageBodies() for buildRoutePages). */
  bodies: Map<string, string>;
  /** Pages written as they are (dist/client-privacy-policy.html); each replaces the app-shell page of the same file. */
  files: StaticPage[];
}

/**
 * The content pages whose Markdown exists: each route's noscript body, and the standalone client-privacy-policy.html
 * once privacy.md exists. `read(source)` returns a file's text, or undefined while it does not exist; a file outside the
 * Markdown subset throws with its file and line (src/content/markdown.ts), which fails the build.
 */
export function contentPages(read: (source: string) => string | undefined, siteUrl: string = SITE_URL): ContentPages {
  const bodies = new Map<string, string>();
  const docs = new Map<string, ContentDoc>();
  for (const page of CONTENT_PAGES) {
    const source = read(page.source);
    if (source === undefined) continue;
    const doc = parseMarkdown(source, page.source);
    docs.set(page.source, doc);
    bodies.set(page.path, renderDocBody(doc));
  }
  const files: StaticPage[] = [];
  const privacy = docs.get(CLIENT_PRIVACY.source);
  const route = SITE_ROUTES.find((r) => r.path === CLIENT_PRIVACY.path);
  if (privacy && route) {
    // No canonical: the page is noindex, and a canonical pointing elsewhere would contradict it.
    const html = renderStandalonePage(privacy, { title: route.title, description: route.description });
    files.push({ file: CLIENT_PRIVACY.file, url: `${siteUrl}${route.path}`, html });
  }
  return { bodies, files };
}

/**
 * dist/shards/<slug>.html for every shard page (src/seo/shardPages.ts), so Cloudflare Pages serves /shards/<slug> with
 * a 200 and the shard's own title, description, canonical URL and (from `bodies`) noscript body. Other ids and spellings
 * (/shards/E33) get the 404 shell and the app replaces them with the canonical URL.
 */
export function buildShardPages(
  template: string,
  metas: readonly Pick<ShardPageMeta, "path" | "url" | "title" | "description">[],
  bodies: PageBodies = new Map(),
  cards: ReadonlyMap<string, ShardPageCard> = new Map(),
): StaticPage[] {
  return metas.map((meta) => {
    const card = cards.get(meta.path);
    const page = pageHtml(template, { ...meta, indexed: true });
    const html = setComponentEmbed(card?.image ? withShardImage(page, card.image) : page, card?.component);
    const body = bodies.get(meta.path);
    return { file: `${meta.path.slice(1)}.html`, url: meta.url, html: body ? withNoscriptBody(html, body) : html };
  });
}

/**
 * The shard's icon as the page's preview image: a small "summary" card (the site's 1200×630 screenshot would say
 * nothing about the shard), its own size when known (the icons are not all the same), else no size tags.
 */
function withShardImage(html: string, image: NonNullable<ShardPageCard["image"]>): string {
  let out = setMeta(html, "property", "og:image", image.url);
  out = setMeta(out, "property", "twitter:image", image.url);
  out = setMeta(out, "property", "og:image:alt", image.alt);
  out = setMeta(out, "property", "twitter:card", "summary");
  if (image.width && image.height) {
    out = setMeta(out, "property", "og:image:width", String(image.width));
    out = setMeta(out, "property", "og:image:height", String(image.height));
  } else {
    out = removeMeta(removeMeta(out, "property", "og:image:width"), "property", "og:image:height");
  }
  return out;
}

/**
 * dist/404.html: the app shell (it redirects unknown paths to "/"), but marked
 * noindex and without a canonical URL so a 404 is never reported as a copy of
 * the home page. No Discord card: a typo'd link shouldn't preview as the home page.
 */
export function buildNotFoundPage(template: string): string {
  // The not-found title (the app shows "Page not found" too), and no URL of the home page in its tags.
  let html = setComponentEmbed(template, null).replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(NOT_FOUND_TITLE)}</title>`);
  html = setMeta(html, "property", "og:title", NOT_FOUND_TITLE);
  html = setMeta(html, "property", "twitter:title", NOT_FOUND_TITLE);
  html = html.replace(/\s*<meta property="(?:og|twitter):url" content="[^"]*"\s*\/?>/g, "");
  html = html.replace(/\s*<link rel="canonical" href="[^"]*"\s*\/?>/, "");
  html = html.replace(/<meta name="robots" content="[^"]*"\s*\/?>/, '<meta name="robots" content="noindex" />');
  html = html.replace(/\s*<meta name="googlebot" content="[^"]*"\s*\/?>/, "");
  return html;
}

export function buildSitemap(urls: string[], lastmod: string): string {
  const entries = urls.map((url) => `  <url>\n    <loc>${url}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>\n`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}</urlset>\n`;
}

const metaPattern = (attr: "name" | "property", key: string): RegExp =>
  new RegExp(`<meta\\s+${attr}="${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s+content="[^"]*"\\s*\\/?>`);

function setMeta(html: string, attr: "name" | "property", key: string, value: string): string {
  const pattern = metaPattern(attr, key);
  const tag = `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`;
  return pattern.test(html) ? html.replace(pattern, () => tag) : html.replace(/<\/head>/, () => `  ${tag}\n  </head>`);
}

function removeMeta(html: string, attr: "name" | "property", key: string): string {
  return html.replace(new RegExp(`\\s*${metaPattern(attr, key).source}`), "");
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, "&quot;");
}
