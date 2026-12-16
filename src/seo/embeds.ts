// The Discord cards of the build-time pages (docs/revamp/share-links.md §1 rows 1–2): one per SITE_ROUTES page and
// index.html, and one per shard page. The cards themselves come from src/share/embed.ts (routeEmbed, shardEmbed: one
// layout for every SkyShards card); this file gathers what they say from the data at build time.
//
// Pure (no DOM, no fs): vite.config.ts reads the files and passes them in.

import { calculatorLink, fusionLinesLink, recipesLink } from "../features/links/shardLinks";
import type { Container } from "../share/componentEmbed";
import { BRAND_ICON_PATH, routeEmbed, shardEmbed } from "../share/embed";
import type { RouteEmbedInput, ShardEmbedFacts } from "../share/types";
import type { FusionJson } from "../types/types";
import { shardFusionFacts } from "./pageBodies";
import { SITE_ROUTES, SITE_URL } from "./routes";
import type { ShardPageMeta } from "./shardPages";
import type { ShardPageCard } from "./staticPages";

/** Recipes a shard card names under "Made from" before "+ N more". */
export const CARD_MADE_FROM_SHOWN = 2;

/** The routes whose card has the site's data line; the content pages (About, Privacy) have only title and description. */
export const DATA_LINE_ROUTES: readonly string[] = ["/", "/recipes", "/shards", "/fusion-lines", "/profits", "/guide"];

/** The shard's icon, site-relative (public/shardIcons; the app's shardIconUrl without BASE_URL, which is "/" on skyshards.com). */
export const shardIconPath = (id: string): string => `/shardIcons/${id}.png`;

const count = (n: number, word: string): string => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** "325 shards · 131,748 fusion recipes" (mirrored pairs once, as on the shard pages). */
export const siteDataLine = (shards: number, recipes: number): string => `${count(shards, "shard")} · ${count(recipes, "fusion recipe")}`;

/** Every route's card input, in SITE_ROUTES order. */
export const routeEmbedInputs = (dataLine: string): RouteEmbedInput[] =>
  SITE_ROUTES.map((route) => ({
    path: route.path,
    title: route.title,
    description: route.description,
    ...(DATA_LINE_ROUTES.includes(route.path) ? { dataLine } : {}),
  }));

export interface BuildCardData {
  fusion: Pick<FusionJson, "shards" | "recipes">;
  rates: Readonly<Record<string, number>>;
}

/**
 * Each shard page's card facts by path ("/shards/ghost"): name, rarity, family, type, the first recipes that make it
 * ("Sea Serpent + Leviathan · Python + King Cobra + 6 more", the page's own order), how many recipes use it, and the
 * absolute URLs of the page, its icon and its three buttons (calculator, recipes, fusion lines). Also the site's data line.
 */
export const shardEmbedFacts = (
  data: BuildCardData,
  metas: readonly Pick<ShardPageMeta, "id" | "path" | "url">[],
  siteUrl: string = SITE_URL,
): { shards: Map<string, ShardEmbedFacts>; dataLine: string } => {
  const facts = shardFusionFacts(data, CARD_MADE_FROM_SHOWN);
  const name = (id: string) => data.fusion.shards[id]?.name ?? id;
  const shards = new Map<string, ShardEmbedFacts>();
  for (const meta of metas) {
    const shard = data.fusion.shards[meta.id];
    const own = facts.shards.get(meta.id);
    if (!shard || !own) continue;
    const pairs = own.examples.map(([a, b]) => `${name(a)} + ${name(b)}`);
    const more = own.madeFrom - pairs.length;
    shards.set(meta.path, {
      name: shard.name,
      rarity: shard.rarity,
      family: shard.family,
      type: shard.type,
      ...(pairs.length ? { madeFrom: `${pairs.join(" · ")}${more > 0 ? ` + ${more.toLocaleString("en-US")} more` : ""}` } : {}),
      usedIn: own.usedInRecipes,
      url: meta.url,
      iconUrl: `${siteUrl}${shardIconPath(meta.id)}`,
      calculatorUrl: `${siteUrl}${calculatorLink(shard)}`,
      recipesUrl: `${siteUrl}${recipesLink(shard)}`,
      fusionLinesUrl: `${siteUrl}${fusionLinesLink(shard)}`,
    });
  }
  return { shards, dataLine: siteDataLine(Object.keys(data.fusion.shards).length, facts.recipes) };
};

/** Every route's card (index.html's is "/"), by path. */
export const routeCards = (dataLine: string, siteUrl: string = SITE_URL): Map<string, Container> =>
  new Map(routeEmbedInputs(dataLine).map((input) => [input.path, routeEmbed(input, { site: siteUrl })]));

export type IconSize = { width: number; height: number } | null;

/**
 * Every shard page's card and preview image, by path. `iconSize(id)` is the icon's pixel size (the icons are not all
 * 180×191), null when public/ has no such PNG: that page keeps the site's image and its card shows the brand mark, so
 * no preview points at a missing file.
 */
export const shardCards = (
  facts: ReadonlyMap<string, ShardEmbedFacts>,
  metas: readonly Pick<ShardPageMeta, "id" | "path">[],
  iconSize: (id: string) => IconSize,
  siteUrl: string = SITE_URL,
): Map<string, ShardPageCard> => {
  const cards = new Map<string, ShardPageCard>();
  for (const meta of metas) {
    const own = facts.get(meta.path);
    if (!own) continue;
    const size = iconSize(meta.id);
    if (!size) {
      cards.set(meta.path, { component: shardEmbed({ ...own, iconUrl: `${siteUrl}${BRAND_ICON_PATH}` }), image: null });
      continue;
    }
    cards.set(meta.path, { component: shardEmbed(own), image: { url: own.iconUrl, alt: `${own.name} Shard`, ...size } });
  }
  return cards;
};

/** A PNG's pixel size from its IHDR chunk, or null when the bytes aren't a PNG. */
export const pngSize = (bytes: Uint8Array): { width: number; height: number } | null => {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || signature.some((byte, i) => bytes[i] !== byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
};
