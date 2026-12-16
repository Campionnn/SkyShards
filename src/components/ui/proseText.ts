import type { Block, Inline } from "../../content/types";
import { DISCORD_PATH } from "../../seo/routes";

// Pure helpers of the content-page kit (PageHeader, Prose, the contents list): the ContentDoc model is src/content/types.ts.
// No React.

/** An h2 / h3 block of a ContentDoc. */
export type DocHeading = Extract<Block, { t: "h" }>;
/** A list block (bulleted or numbered) of a ContentDoc. */
export type DocList = Extract<Block, { t: "ul" | "ol" }>;

/** Plain text of inline content: a heading's name, the phone bar's current section. */
export const inlineText = (content: readonly Inline[]): string =>
  content.map((node) => (node.t === "text" || node.t === "code" || node.t === "kbd" ? node.v : inlineText(node.c))).join("");

/** A number and its unit never split across lines: "25 %", "0.8 s", "1 h" get a no-break space (the text is unchanged otherwise). */
export const keepUnits = (text: string): string => text.replace(/(\d) (?=(?:%|ms|s|h|m)(?![\p{L}\p{N}]))/gu, "$1\u00a0");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "2026-12-15" → "15 Dec 2026" (fixed English, the same on every machine and in the static HTML); null when it isn't a date. */
export const formatDay = (iso: string | undefined): string | null => {
  const match = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!match) return null;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : null;
};

export type LinkKind = "route" | "anchor" | "mail" | "external";

/**
 * How a doc link opens: "/…" is a router link (except /discord, a redirect to the invite that opens in a new tab like the
 * footer's), "#…" an in-page jump, "mailto:" the mail app, anything else a new tab.
 */
export const linkKind = (href: string): LinkKind => {
  if (href.startsWith("#")) return "anchor";
  if (href.startsWith("mailto:")) return "mail";
  if (href.startsWith("/") && !href.startsWith("//") && href !== DISCORD_PATH) return "route";
  return "external";
};

/** A new-tab href: /discord gets the app's base (the legacy GitHub Pages build lives under /SkyShards/). */
export const externalHref = (href: string): string => (href.startsWith("/") && !href.startsWith("//") ? `${import.meta.env.BASE_URL}${href.slice(1)}` : href);
