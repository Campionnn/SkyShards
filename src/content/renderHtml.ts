// Static HTML of a content page (S7, PLAN P7b), for readers without JavaScript and for crawlers:
//   - renderDocBody: the route's <noscript> body in its built HTML (src/seo/staticPages.ts), so /guide, /about and
//     /privacy-policy are indexable with their real text;
//   - renderStandalonePage: dist/client-privacy-policy.html, the plain page advertisers are linked to (no app, no JS,
//     noindex + nofollow), on the site's palette.
// Both write only h1/h2/h3 (with their ids), p, ul/ol/li, strong, em, code, kbd, a and blockquote (the notes), every
// text and attribute escaped. Pure: vite.config.ts and the tests import it.

import { DISCORD_PATH } from "../seo/routes";
import type { Block, ContentDoc, Inline, ListItem } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const escapeText = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value: string): string => escapeText(value).replace(/"/g, "&quot;");

/** "2026-12-15" → "15 Dec 2026", the content pages' "Updated" line (fixed English months, the same on every machine). */
export function formatUpdated(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** A link that leaves the site: http(s), mailto, and the Discord short link (/discord answers with a 301 to the invite). */
export function isExternalHref(href: string): boolean {
  return /^(?:https?:|mailto:)/.test(href) || href === DISCORD_PATH;
}

function inlineHtml(nodes: readonly Inline[]): string {
  return nodes
    .map((node) => {
      switch (node.t) {
        case "text":
          return escapeText(node.v);
        case "strong":
          return `<strong>${inlineHtml(node.c)}</strong>`;
        case "em":
          return `<em>${inlineHtml(node.c)}</em>`;
        case "code":
          return `<code>${escapeText(node.v)}</code>`;
        case "kbd":
          return `<kbd>${escapeText(node.v)}</kbd>`;
        case "link": {
          // A mailto link opens the mail app, not a tab.
          const newTab = isExternalHref(node.href) && !node.href.startsWith("mailto:") ? ' target="_blank" rel="noopener noreferrer"' : "";
          return `<a href="${escapeAttr(node.href)}"${newTab}>${inlineHtml(node.c)}</a>`;
        }
      }
    })
    .join("");
}

const itemHtml = (item: ListItem): string => `<li>${inlineHtml(item.c)}${item.sub ? blockHtml(item.sub) : ""}</li>`;

function blockHtml(block: Block): string {
  switch (block.t) {
    case "h":
      return `<h${block.level} id="${escapeAttr(block.id)}">${inlineHtml(block.c)}</h${block.level}>`;
    case "p":
      return `<p>${inlineHtml(block.c)}</p>`;
    case "ul":
    case "ol":
      return `<${block.t}>${block.items.map(itemHtml).join("")}</${block.t}>`;
    case "note":
      return `<blockquote>${block.c.map(blockHtml).join("")}</blockquote>`;
  }
}

/** The page as HTML: the h1, the "Updated" line, then one block per line. */
export function renderDocBody(doc: ContentDoc): string {
  const head = [`<h1>${escapeText(doc.title)}</h1>`, ...(doc.updated ? [`<p>Updated ${escapeText(formatUpdated(doc.updated))}</p>`] : [])];
  return [...head, ...doc.blocks.map(blockHtml)].join("\n");
}

export interface StandalonePageMeta {
  title: string;
  description: string;
  canonical?: string;
}

/** Slate-950 page, slate-300 text, slate-100 headings, purple-300 links; the Prose role's 15/28 in a 760 px column. */
const STANDALONE_CSS = `
      :root { color-scheme: dark; }
      body { margin: 0; background: #020617; color: #cbd5e1; font: 15px/1.75 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
      main { max-width: 760px; margin: 0 auto; padding: 48px 20px 64px; overflow-wrap: break-word; }
      h1, h2, h3 { color: #f1f5f9; line-height: 1.3; }
      h1 { font-size: 30px; margin: 0 0 8px; }
      h2 { font-size: 20px; margin: 40px 0 8px; }
      h3 { font-size: 16px; margin: 28px 0 4px; }
      p, ul, ol, blockquote { margin: 0 0 16px; }
      ul, ol { padding-left: 24px; }
      li { margin: 4px 0; }
      li > ul, li > ol { margin: 4px 0 0; }
      strong { color: #f1f5f9; font-weight: 600; }
      a { color: #d8b4fe; text-decoration: underline; text-underline-offset: 2px; }
      a:hover { color: #e9d5ff; }
      code, kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; background: #0f172a; border: 1px solid #1e293b; border-radius: 4px; padding: 1px 5px; }
      blockquote { border-left: 3px solid #a855f7; padding: 2px 0 2px 16px; }
      blockquote > :last-child { margin-bottom: 0; }`;

/** A complete HTML document of the page, without the app: noindex + nofollow (dist/client-privacy-policy.html). */
export function renderStandalonePage(doc: ContentDoc, meta: StandalonePageMeta): string {
  const canonical = meta.canonical ? `\n    <link rel="canonical" href="${escapeAttr(meta.canonical)}" />` : "";
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeText(meta.title)}</title>
    <meta name="description" content="${escapeAttr(meta.description)}" />
    <meta name="robots" content="noindex, nofollow" />${canonical}
    <style>${STANDALONE_CSS}
    </style>
  </head>
  <body>
    <main>
${renderDocBody(doc)}
    </main>
  </body>
</html>
`;
}
