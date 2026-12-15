// The shard pages, /shards/<slug> (connected-site S-SHEET-12, D9): one per shard in fusion-data, with a title and a
// description written from the shard's own data. One source for the build-time HTML (vite.config.ts writes
// dist/shards/<slug>.html and lists them in sitemap.xml) and the page's title in the app (ShardPage).
//
// Pure (no DOM, no React, no fetch): vite.config.ts imports it and passes the parsed data files.

import { shardSlug } from "../features/links/shardLinks";
import { isRangeSegment, type Segment, type ShardDescriptions } from "../types/shardDescription";
import type { FusionJson } from "../types/types";
import { SITE_URL } from "./routes";

/** The route in App.tsx (a parameter: one page per shard, not a SITE_ROUTES entry). */
export const SHARD_PAGE_ROUTE = "/shards/:slug";

/** Every path with a parameter in App.tsx, for seo.test.ts's routes check. */
export const DYNAMIC_ROUTES = [SHARD_PAGE_ROUTE];

/** Whether a path is a shard page ("/shards/ghost"). */
export const isShardPagePath = (pathname: string): boolean => /^\/shards\/[^/]+\/?$/.test(pathname);

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 160;

/** "Ghost Shard: how to get it, recipes, price | SkyShards"; without the site name when that would pass 60 characters. */
export const shardPageTitle = (name: string): string => {
  const title = `${name} Shard: how to get it, recipes, price`;
  return `${title} | SkyShards`.length <= TITLE_MAX ? `${title} | SkyShards` : title;
};

const RARITY_WORD: Readonly<Record<string, string>> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary" };

/** Lore segments as one line of text: ranges as "1→10", stat glyphs (private-use characters) and the lore bullet dropped. */
export const segmentsText = (segments: readonly Segment[]): string =>
  segments
    .map((seg) => (isRangeSegment(seg) ? `${seg.range[0] ?? "?"}→${seg.range[1]}${seg.unit}` : typeof seg.t === "string" ? seg.t : ""))
    .join("")
    .replace(/[\uE000-\uF8FF]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^\s*-\s+/, "")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();

/** Without the trailing "Buffed by … attribute." the descriptions end with. */
const withoutBuffedBy = (text: string): string => text.replace(/\s*Buffed by .*$/i, "").trim();

/** Cut at a word boundary with "…" when longer than `max`. */
export const clip = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
};

/** A base rate (shards per hour) for text: "1,200", "42.5", "0.85". */
export const rateText = (rate: number): string =>
  rate >= 100 ? Math.round(rate).toLocaleString("en-US") : rate >= 10 ? String(Math.round(rate * 10) / 10) : String(Math.round(rate * 100) / 100);

/**
 * "Ghost (Epic shard, Veil): Grants 1→10 True Defense. Catch with Pocket Black Hole. Charm Ghost. Base rate 850/hr;
 * recipes, Bazaar price and fusion line." At most 160 characters.
 */
export const shardPageDescription = (
  shard: { name: string; rarity: string },
  record: { title?: string; description: Segment[]; how_to_hunt: Segment[][] } | undefined,
  rate: number,
): string => {
  const kind = `${RARITY_WORD[shard.rarity] ?? shard.rarity} shard${record?.title ? `, ${record.title}` : ""}`;
  const description = record ? withoutBuffedBy(segmentsText(record.description)) : "";
  const howToGet = (record?.how_to_hunt ?? []).map(segmentsText).filter(Boolean).join(" ");
  const source = rate > 0 ? `Base rate ${rateText(rate)}/hr` : "Only from fusion";
  const parts = [`${shard.name} (${kind}):`, description, howToGet, `${source}; recipes, Bazaar price and fusion line.`].filter(Boolean);
  return clip(parts.join(" ").replace(/\s+/g, " "), DESCRIPTION_MAX);
};

export interface ShardPageMeta {
  id: string;
  slug: string;
  /** "/shards/ghost". */
  path: string;
  url: string;
  title: string;
  description: string;
}

/** A page per shard in fusion-data (sorted by slug), with the meta its HTML gets. */
export const shardPageMetas = (
  fusion: Pick<FusionJson, "shards">,
  rates: Readonly<Record<string, number>>,
  descriptions: ShardDescriptions,
  siteUrl: string = SITE_URL,
): ShardPageMeta[] =>
  Object.entries(fusion.shards)
    .map(([id, shard]) => {
      const slug = shardSlug(shard);
      const path = `/shards/${slug}`;
      return {
        id,
        slug,
        path,
        url: `${siteUrl}${path}`,
        title: shardPageTitle(shard.name),
        description: shardPageDescription(shard, descriptions[id], rates[id] ?? 0),
      };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
