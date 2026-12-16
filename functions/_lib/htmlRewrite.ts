// embedCore's HeadEdit list on Cloudflare's streaming HTMLRewriter, for the share-link Functions. The handlers are built
// by a pure function over a minimal element interface, so the tests drive them with fake elements
// (src/seo/embedCore.test.ts); only applyEdits touches the Workers global.

import { COMPONENT_EMBED_SCRIPT_ID, canonicalTag, metaTag } from "./embedCore";
import type { HeadEdit } from "./embedCore";

// Minimal Workers types, as in Greenhouse functions/_middleware.ts (the project doesn't depend on
// @cloudflare/workers-types).
export interface RewriterEndTag {
  before(content: string, options?: { html?: boolean }): void;
}
export interface RewriterElement {
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string, options?: { html?: boolean }): void;
  remove(): void;
  onEndTag(handler: (tag: RewriterEndTag) => void): void;
}
interface HTMLRewriterInstance {
  on(selector: string, handlers: { element(element: RewriterElement): void }): HTMLRewriterInstance;
  transform(response: Response): Response;
}
declare const HTMLRewriter: { new (): HTMLRewriterInstance };

export interface RewriterHandler {
  selector: string;
  element(element: RewriterElement): void;
}

const metaSelector = (attr: string, key: string) => `meta[${attr}="${key}"]`;

/**
 * The element handlers for `edits`, in the order the string rewrite (applyEditsToString) applies them. A tag a
 * setMeta / setCanonical finds nowhere is added at </head>, together with the appended HTML and in edit order, which is
 * where the string rewrite puts it too. Fresh state per call: build them once per response.
 */
export function rewriterHandlers(edits: readonly HeadEdit[]): RewriterHandler[] {
  const handlers: RewriterHandler[] = [];
  // Per edit: whether its element was seen (setMeta / setCanonical), so the </head> handler knows what to add.
  const found = edits.map(() => false);
  edits.forEach((edit, index) => {
    switch (edit.op) {
      case "setTitle":
        // Text, not HTML: the rewriter escapes it.
        handlers.push({ selector: "title", element: (el) => el.setInnerContent(edit.text) });
        break;
      case "setMeta":
        handlers.push({
          selector: metaSelector(edit.attr, edit.key),
          element: (el) => {
            found[index] = true;
            el.setAttribute("content", edit.content);
          },
        });
        break;
      case "removeMeta":
        handlers.push({ selector: metaSelector(edit.attr, edit.key), element: (el) => el.remove() });
        break;
      case "setCanonical":
        handlers.push({
          selector: 'link[rel="canonical"]',
          element: (el) => {
            found[index] = true;
            el.setAttribute("href", edit.href);
          },
        });
        break;
      case "removeEmbedScript":
        handlers.push({ selector: `script[id="${COMPONENT_EMBED_SCRIPT_ID}"]`, element: (el) => el.remove() });
        break;
      case "appendToHead":
        break;
    }
  });
  handlers.push({
    selector: "head",
    element: (head) =>
      head.onEndTag((end) => {
        const insert = edits
          .map((edit, index) => {
            if (edit.op === "appendToHead") return edit.html;
            if (edit.op === "setMeta" && !found[index]) return metaTag(edit.attr, edit.key, edit.content);
            if (edit.op === "setCanonical" && !found[index]) return canonicalTag(edit.href);
            return "";
          })
          .join("");
        if (insert) end.before(insert, { html: true });
      }),
  });
  return handlers;
}

/** `response` (an HTML page) streamed through HTMLRewriter with `edits`. Workers runtime only. */
export function applyEdits(response: Response, edits: readonly HeadEdit[]): Response {
  let rewriter = new HTMLRewriter();
  for (const handler of rewriterHandlers(edits)) rewriter = rewriter.on(handler.selector, { element: handler.element });
  return rewriter.transform(response);
}
