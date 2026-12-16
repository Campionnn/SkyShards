// The content pages' document model (S7, PLAN P7b): Guide, About and Privacy are Markdown files in src/content/,
// compiled at build (and by the dev server) into a ContentDoc. The same doc renders three ways:
//   - in the app, with the kit (PageHeader, Prose, the contents list; internal links are router links);
//   - as the route's <noscript> body in its static HTML (src/seo/staticPages.ts), so the text is indexable;
//   - as the standalone dist/client-privacy-policy.html (privacy.md only), the page advertisers are linked to.
// Pure types (no DOM, no React): vite.config.ts and the tests import the modules that use them.

/** Inline text. */
export type Inline =
  | { t: "text"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "code"; v: string }
  /** A key or key combination: `<kbd>Ctrl</kbd>`. */
  | { t: "kbd"; v: string }
  /**
   * `[text](href)`: "/…" and "#…" are internal (router links / in-page anchors), "mailto:" and "https://" external
   * (a new tab, with "(opens in a new tab)" for screen readers).
   */
  | { t: "link"; href: string; c: Inline[] };

/** One list item: a paragraph's inlines, optionally followed by one nested list. */
export interface ListItem {
  c: Inline[];
  sub?: Extract<Block, { t: "ul" | "ol" }>;
}

export type Block =
  /** `## Text {#id}` (level 2) and `### Text {#id}` (level 3); the id is the slug of the text unless given. */
  | { t: "h"; level: 2 | 3; id: string; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ul"; items: ListItem[] }
  | { t: "ol"; items: ListItem[] }
  /** `> …` lines: an aside (left-bordered block), holding paragraphs and lists. */
  | { t: "note"; c: Block[] };

/** One entry of the page's contents (every h2, and the h3s under it). */
export interface TocEntry {
  id: string;
  level: 2 | 3;
  /** Plain text of the heading. */
  text: string;
}

export interface ContentDoc {
  /** The `# Title` line: the page's one h1. */
  title: string;
  /** Optional `<!-- updated: 2026-12-15 -->` comment: shown as the page's meta line ("Updated 15 Dec 2026"). */
  updated?: string;
  blocks: Block[];
  toc: TocEntry[];
}
