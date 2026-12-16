import type { Shard } from "../../types/types";
import { SITE_ROUTES } from "../../seo/routes";
import { resolveShardParam, shardPageLink } from "../links/shardLinks";

// The Not found page's one suggestion ("Did you mean …?"): only when something is really close (Greenhouse's wiki NotFound:
// close names only, never a random pick). A mistyped page ("/recipe", "/Guides/") → that page, named as the nav names it; a
// shard name in the path ("/ghost", "/shard/ghost") → that shard's page. Pure.

export type NotFoundSuggestion =
  /** A page: its nav name ("Recipes"). */
  | { kind: "page"; to: string; name: string }
  /** A shard's page (/shards/<slug>). */
  | { kind: "shard"; to: string; name: string; shard: Shard };

/** The pages' names as the nav and footer say them (a suggestion names the page, not its path). */
const PAGE_NAMES: Record<string, string> = {
  "/recipes": "Recipes",
  "/shards": "Shards",
  "/fusion-lines": "Fusion Lines",
  "/profits": "Profits",
  "/guide": "Guide",
  "/about": "About",
  "/contact": "Contact",
  "/privacy-policy": "Privacy Policy",
  "/client-privacy-policy": "Privacy Policy",
};

const decode = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** Edit distance (insertions, deletions, substitutions). */
const distance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
};

/** The page paths a visitor can mean: the indexed routes except "/" (every typo is close to it). */
const PAGES = SITE_ROUTES.filter((route) => route.indexed && route.path !== "/").map((route) => route.path.slice(1));

const segmentsOf = (path: string): string[] => path.split(/[?#]/)[0].split("/").filter(Boolean).map(decode);

/** The closest page path within 2 edits (and a third of its length), or null. */
const nearPage = (segment: string): string | null => {
  let best: { page: string; d: number } | null = null;
  for (const page of PAGES) {
    const d = distance(segment.toLowerCase(), page);
    if (d <= Math.min(2, Math.floor(page.length / 3)) && (!best || d < best.d)) best = { page, d };
  }
  return best ? `/${best.page}` : null;
};

/** A mistyped page, or null. */
export const pageSuggestion = (path: string): NotFoundSuggestion | null => {
  const segments = segmentsOf(path);
  const page = segments.length > 0 ? nearPage(segments[0]) : null;
  return page ? { kind: "page", to: page, name: PAGE_NAMES[page] ?? page } : null;
};

/**
 * The segment that could name a shard, or null: the only segment ("/ghost"), or the one after a mistyped "/shards" ("/shard/
 * ghost"). Only then is the shard list worth loading (a path that is a mistyped page never loads it).
 */
export const shardCandidate = (path: string): string | null => {
  const segments = segmentsOf(path);
  const last = segments[segments.length - 1];
  if (!last || last.length > 40) return null;
  if (segments.length === 1) return nearPage(last) ? null : last;
  return segments.length === 2 && nearPage(segments[0]) === "/shards" ? last : null;
};

/** The shard a candidate segment names (ids, names, slugs, internal ids: the link readers' rules), as a suggestion. */
export const shardSuggestion = (candidate: string, shards: readonly Shard[]): NotFoundSuggestion | null => {
  const shard = resolveShardParam(candidate, shards);
  return shard ? { kind: "shard", to: shardPageLink(shard), name: shard.name, shard } : null;
};

/** The path as shown: decoded, and cut at 80 characters. */
export const shownPath = (path: string): string => {
  const text = decode(path);
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
};
