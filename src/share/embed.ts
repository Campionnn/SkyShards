// SkyShards' Discord cards (docs/revamp/share-links.md §1, §3): a share's card (shareEmbed, built by the Pages Function from
// the decoded inputs), a tool page's card (routeEmbed) and a shard page's card (shardEmbed, both at build time). Layout is
// Greenhouse's CONTRACT: `## Title` + a `-#` data line in a Section with a thumbnail, one fact per line, separators, at
// most three link buttons with the primary first, SkyShards purple, every name escaped, ≤ 3,000 bytes. Each builder tries
// richer variants first and returns the first that validateComponentEmbed accepts.
//
// Pure: the Function (Workers), the build (vite.config.ts) and the renderer import it.

import {
  buttons,
  container,
  escapeMarkdown,
  gallery,
  linkButton,
  mdLink,
  section,
  separator,
  text,
  thumbnail,
  truncatedList,
  utf8Bytes,
  validateComponentEmbed,
} from "./componentEmbed";
import type { Container, ContainerChild } from "./componentEmbed";
import { CARD_TITLE_MAX_BYTES, quantityText, targetText } from "./card";
import type { CardModel, EmbedOg, RouteEmbedInput, ShardEmbedFacts, ShareEmbed, ShareImages } from "./types";

export const DEFAULT_SITE_URL = "https://skyshards.com";
/** The brand mark, for cards without a shard icon. */
export const BRAND_ICON_PATH = "/favicon/favicon.png";
/** The site's own Open Graph image (index.html). */
export const SITE_OG_IMAGE_PATH = "/og-image.png";
/** Open Graph descriptions past this many bytes get cut by Discord. */
export const OG_DESCRIPTION_MAX_BYTES = 350;
/** The rendered OG card (image.ts): 1200×630. */
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** The first variant that Discord accepts, else the last (the leanest). */
const firstValid = (variants: (() => Container)[]): Container => {
  let last: Container | null = null;
  for (const build of variants) {
    last = build();
    if (validateComponentEmbed({ component: last }).length === 0) return last;
  }
  return last!;
};

/** `text` cut to `max` UTF-8 bytes at a word boundary, with "…". */
const fitBytes = (value: string, max: number): string => {
  if (utf8Bytes(value) <= max) return value;
  let cut = value;
  while (cut.length > 0 && utf8Bytes(`${cut}…`) > max) cut = cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length - 1);
  return `${cut.replace(/[\s,·:;]+$/, "")}…`;
};

const capitalize = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

// ─── A share ──────────────────────────────────────────────────────────────────────────────────────

interface ShareDetail {
  /** The title links to the share (a /c/ URL can be ~1,900 characters: then only the button carries it). */
  titleLink: boolean;
  /** Targets listed before "+ N more" (0 = no list). */
  list: number;
  gallery: boolean;
}

const SHARE_DETAIL_LEVELS: ShareDetail[] = [
  { titleLink: true, list: 12, gallery: true },
  { titleLink: true, list: 6, gallery: true },
  { titleLink: false, list: 12, gallery: true },
  { titleLink: false, list: 4, gallery: true },
  { titleLink: false, list: 0, gallery: true },
  // A long /c/ code is in the image URLs too: without the gallery, the list comes back.
  { titleLink: false, list: 12, gallery: false },
  { titleLink: false, list: 4, gallery: false },
  { titleLink: false, list: 0, gallery: false },
];

/** "Fastest way to make it, recalculated when opened" (Ironman counts time, Normal coins at live Bazaar prices). */
const shareLine = (card: CardModel): string => {
  const what = card.targets.length + card.unknownTargets > 1 ? "them all" : "it";
  return card.profile === "normal" ? `Cheapest way to make ${what}, at live Bazaar prices` : `Fastest way to make ${what}, recalculated when opened`;
};

const iconUrl = (card: CardModel): string => `${card.siteUrl}${card.targets[0]?.iconPath ?? BRAND_ICON_PATH}`;

/** The targets as "**1x** Tiamat, **64x** Python + 3 more" (unknown shards counted in the tail). */
const targetList = (card: CardModel, max: number): string => {
  const items = card.targets.map((target) => `**${quantityText(target.quantity)}** ${escapeMarkdown(target.name)}`);
  const unknown = card.unknownTargets;
  if (unknown === 0) return truncatedList(items, max);
  const shown = items.slice(0, max);
  return `${shown.join(", ")} + ${(items.length - shown.length + unknown).toLocaleString("en-US")} more`;
};

/**
 * Each thing once (review P1-3). One target: the icon and the text, no picture (it would repeat the name, icon and
 * settings), the notes and date under the line. Several, with the picture: the title and line in text, the picture
 * carries the tiles, the notes and the date. Several without it (not rendered yet, or a link too long for its URLs):
 * the icon, the list of targets and the notes in text.
 */
const shareComponent = (card: CardModel, images: ShareImages | null, detail: ShareDetail): Container => {
  const title = detail.titleLink ? `## ${mdLink(card.title, card.url)}` : `## ${escapeMarkdown(card.title)}`;
  const header = `${title}\n-# ${escapeMarkdown(card.settingsLine)}`;
  const line = escapeMarkdown(shareLine(card));
  const notes = `-# ${escapeMarkdown([...card.notes, card.sharedDate].join(" · "))}`;
  const icon = thumbnail(iconUrl(card), card.targets[0]?.name ?? "SkyShards");
  const row = buttons(card.buttons.slice(0, 3).map((button) => linkButton(button.label, button.url)));
  if (card.targets.length + card.unknownTargets <= 1) return container([section([header, `${line}\n${notes}`], icon), separator(), row]);
  if (images && detail.gallery) return container([text(`${header}\n${line}`), gallery([{ url: images.card, description: card.title }]), separator(), row]);
  const children: ContainerChild[] = [section([header, line], icon)];
  if (detail.list > 0 && card.targets.length > 0) children.push(text(targetList(card, detail.list)));
  children.push(separator(), text(notes), separator(), row);
  return container(children);
};

/** "1x Tiamat, 64x Python + 3 more" in plain text for the OG description. */
const plainTargets = (card: CardModel, max: number): string => {
  const items = card.targets.map((target) => targetText(target.name, target.quantity));
  const rest = items.length - Math.min(max, items.length) + card.unknownTargets;
  return `${items.slice(0, max).join(", ")}${rest > 0 ? ` + ${rest.toLocaleString("en-US")} more` : ""}`;
};

const shareDescription = (card: CardModel): string => {
  const notes = capitalize([...card.notes, card.sharedDate].join(" · "));
  for (const max of [12, 6, 3, 1, 0]) {
    const several = card.targets.length + card.unknownTargets > 1;
    const parts = [card.settingsLine, several && max > 0 && card.targets.length > 0 ? `Makes ${plainTargets(card, max)}` : shareLine(card), notes];
    const description = `${parts.join(". ")}.`;
    if (utf8Bytes(description) <= OG_DESCRIPTION_MAX_BYTES) return description;
  }
  return fitBytes(`${card.settingsLine}. ${notes}.`, OG_DESCRIPTION_MAX_BYTES);
};

/**
 * A share's Discord card and its Open Graph fallback. With `images` (the API's rendered card, when ready) a card of 2+
 * targets shows the gallery picture, and OG uses the 1200×630 image (`summary_large_image`, one target too); without, the
 * first target's icon (`summary`).
 */
export const shareEmbed = (card: CardModel, images?: ShareImages | null): ShareEmbed => {
  const shown = images ?? null;
  const component = firstValid(SHARE_DETAIL_LEVELS.map((detail) => () => shareComponent(card, shown, detail)));
  const branded = `${card.title} | SkyShards`;
  const og: EmbedOg = {
    title: utf8Bytes(branded) <= CARD_TITLE_MAX_BYTES ? branded : fitBytes(card.title, CARD_TITLE_MAX_BYTES),
    description: shareDescription(card),
    image: shown ? shown.og : iconUrl(card),
    url: card.url,
    ...(shown ? { imageWidth: OG_IMAGE_SIZE.width, imageHeight: OG_IMAGE_SIZE.height } : {}),
    twitterCard: shown ? "summary_large_image" : "summary",
  };
  return { component, og };
};

// ─── Tool pages ───────────────────────────────────────────────────────────────────────────────────

/** The navigation's names for the pages (button labels). */
const PAGE_LABELS: Record<string, string> = {
  "/": "Calculator",
  "/recipes": "Recipes",
  "/shards": "Shards",
  "/fusion-lines": "Fusion Lines",
  "/profits": "Profits",
  "/guide": "Guide",
  "/about": "About",
};

/** The two tools each page's card links after its own "Open …" button. */
const RELATED: Record<string, [string, string]> = {
  "/": ["/recipes", "/profits"],
  "/recipes": ["/", "/fusion-lines"],
  "/shards": ["/", "/profits"],
  "/fusion-lines": ["/recipes", "/"],
  "/profits": ["/", "/shards"],
  "/guide": ["/", "/recipes"],
};

/** "Shard Fusion Recipes | SkyShards" → "Shard Fusion Recipes" (the card already says where it is from). */
const cardTitleOf = (title: string): string => title.replace(/\s*[|·–-]\s*SkyShards$/, "").trim() || title;

/**
 * A tool page's card: its title (linked) and data line, its description, the brand mark (or `imageUrl` as a gallery), and
 * "Open <page>" plus two related tools. Pages outside the tool set (About, Privacy) get "Open page" and the calculator.
 */
export const routeEmbed = (route: RouteEmbedInput, options: { site?: string; imageUrl?: string | null } = {}): Container => {
  const site = (options.site ?? DEFAULT_SITE_URL).replace(/\/+$/, "");
  const url = `${site}${route.path}`;
  const title = cardTitleOf(route.title);
  const label = PAGE_LABELS[route.path];
  const related = (RELATED[route.path] ?? ["/", "/guide"]).filter((path) => path !== route.path);
  const row = [linkButton(label ? `Open ${label}` : "Open page", url), ...related.map((path) => linkButton(PAGE_LABELS[path], `${site}${path}`))];
  const build = (withDescription: boolean, withData: boolean) => () => {
    const header = `## ${mdLink(title, url)}${withData && route.dataLine ? `\n-# ${escapeMarkdown(route.dataLine)}` : ""}`;
    const texts = withDescription && route.description ? [header, escapeMarkdown(route.description)] : [header];
    const top: ContainerChild[] = options.imageUrl
      ? [text(texts.join("\n")), gallery([{ url: options.imageUrl, description: title }])]
      : [section(texts, thumbnail(`${site}${BRAND_ICON_PATH}`, "SkyShards"))];
    return container([...top, separator(), buttons(row)]);
  };
  return firstValid([build(true, true), build(false, true), build(false, false)]);
};

// ─── Shard pages ──────────────────────────────────────────────────────────────────────────────────

/**
 * A shard page's card: name (linked), "-# Legendary · <family> · <type>", what it is made from and how many fusions use
 * it, the icon, and "Calculate <name>" · "Recipes" · "Fusion Lines".
 */
export const shardEmbed = (facts: ShardEmbedFacts): Container => {
  const meta = [capitalize(facts.rarity), facts.family, facts.type].filter(Boolean).join(" · ");
  const header = `## ${mdLink(facts.name, facts.url)}\n-# ${escapeMarkdown(meta)}`;
  const lines = [
    facts.madeFrom ? `**Made from** ${escapeMarkdown(facts.madeFrom)}` : null,
    facts.usedIn ? `**Used in** ${facts.usedIn.toLocaleString("en-US")} ${facts.usedIn === 1 ? "fusion" : "fusions"}` : null,
  ].filter((line): line is string => line !== null);
  const row = buttons([
    linkButton(`Calculate ${facts.name}`.slice(0, 80), facts.calculatorUrl),
    linkButton("Recipes", facts.recipesUrl),
    linkButton("Fusion Lines", facts.fusionLinesUrl),
  ]);
  const build = (shown: string[]) => () =>
    container([section(shown.length ? [header, shown.join("\n")] : [header], thumbnail(facts.iconUrl, facts.name)), separator(), row]);
  return firstValid([build(lines), build(lines.slice(-1)), build([])]);
};
