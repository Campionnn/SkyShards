// Build-time HTML for each route and each shard page: the app shell (dist/index.html)
// with the page's own title, description and canonical URL. Pure string work; the
// file I/O is in vite.config.ts.

import { SITE_ROUTES, SITE_URL } from "./routes";
import type { ShardPageMeta } from "./shardPages";

export interface StaticPage {
  /** Path inside dist/, e.g. "recipes.html". */
  file: string;
  url: string;
  html: string;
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

/** dist/<route>.html for every route except "/" (that is index.html itself). */
export function buildRoutePages(template: string, siteUrl: string = SITE_URL): StaticPage[] {
  return SITE_ROUTES.filter((route) => route.path !== "/").map((route) => {
    const url = `${siteUrl}${route.path}`;
    return { file: `${route.path.slice(1)}.html`, url, html: pageHtml(template, { ...route, url }) };
  });
}

/**
 * dist/shards/<slug>.html for every shard page (src/seo/shardPages.ts), so Cloudflare Pages serves /shards/<slug> with
 * a 200 and the shard's own title, description and canonical URL. Other ids and spellings (/shards/E33) get the 404
 * shell and the app replaces them with the canonical URL.
 */
export function buildShardPages(template: string, metas: readonly Pick<ShardPageMeta, "path" | "url" | "title" | "description">[]): StaticPage[] {
  return metas.map((meta) => ({ file: `${meta.path.slice(1)}.html`, url: meta.url, html: pageHtml(template, { ...meta, indexed: true }) }));
}

/**
 * dist/404.html: the app shell (it redirects unknown paths to "/"), but marked
 * noindex and without a canonical URL so a 404 is never reported as a copy of
 * the home page.
 */
export function buildNotFoundPage(template: string): string {
  let html = template.replace(/\s*<link rel="canonical" href="[^"]*"\s*\/?>/, "");
  html = html.replace(/<meta name="robots" content="[^"]*"\s*\/?>/, '<meta name="robots" content="noindex" />');
  html = html.replace(/\s*<meta name="googlebot" content="[^"]*"\s*\/?>/, "");
  return html;
}

export function buildSitemap(urls: string[], lastmod: string): string {
  const entries = urls.map((url) => `  <url>\n    <loc>${url}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>\n`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}</urlset>\n`;
}

function setMeta(html: string, attr: "name" | "property", key: string, value: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<meta\\s+${attr}="${escapedKey}"\\s+content="[^"]*"\\s*\\/?>`);
  const tag = `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`;
  return pattern.test(html) ? html.replace(pattern, () => tag) : html.replace(/<\/head>/, `  ${tag}\n  </head>`);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, "&quot;");
}
