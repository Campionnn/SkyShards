// Every top-level page of skyshards.com with the title and description it should
// have before the app loads. One source for:
//   - document.title while the app runs (usePageTitle): the same title as the static page,
//   - the build-time dist/<route>.html files (scripts/static-pages.ts), which
//     Cloudflare Pages serves with a 200 at /<route>. Without them every deep link
//     falls through to 404.html: a 404 for Search Console, and the home page's
//     title and canonical URL for Analytics and link previews.
//
// Pure (no DOM, no React): vite.config.ts imports it.

export interface SiteRoute {
  /** "/" or "/recipes"; no trailing slash. */
  path: string;
  /** The page's title, in the static HTML and in the tab while the app runs. */
  title: string;
  description: string;
  /** Listed in sitemap.xml. */
  indexed: boolean;
}

export const SITE_URL = "https://skyshards.com";

/** The short link the header and footer use; it leaves for the Discord invite. */
export const DISCORD_PATH = "/discord";
export const DISCORD_INVITE_URL = "https://discord.gg/NtbtdJRUMJ";

export const SITE_ROUTES: SiteRoute[] = [
  {
    path: "/",
    title: "SkyShards - Hypixel SkyBlock Fusion Calculator",
    description: "Hypixel SkyBlock fusion calculator. Calculate optimal shard fusion recipes.",
    indexed: true,
  },
  {
    path: "/recipes",
    title: "Shard Fusion Recipes | SkyShards",
    description: "Every Hypixel SkyBlock shard fusion recipe: what you can make with a shard, and how to make it.",
    indexed: true,
  },
  {
    path: "/shards",
    title: "Shard Overview, Rates and Prices | SkyShards",
    description: "Every Hypixel SkyBlock attribute shard with its rarity, family, collection rate and price.",
    indexed: true,
  },
  {
    path: "/fusion-lines",
    title: "Shard Fusion Lines | SkyShards",
    description: "An interactive graph of Hypixel SkyBlock shard fusion lines and how shards connect.",
    indexed: true,
  },
  {
    path: "/profits",
    title: "Shard Farming and Fusion Profits | SkyShards",
    description: "Which Hypixel SkyBlock shards earn the most coins per hour, and which shard fusions are profitable on the Bazaar.",
    indexed: true,
  },
  {
    path: "/guide",
    title: "Fusion Calculator Guide | SkyShards",
    description: "How to use SkyShards: the fusion calculator, recipes, shard rates and prices, fusion lines and profits for Hypixel SkyBlock shards.",
    indexed: true,
  },
  {
    path: "/about",
    title: "About | SkyShards",
    description: "About SkyShards, the Hypixel SkyBlock fusion calculator: who makes it, and how to contact us.",
    indexed: true,
  },

  { path: "/privacy-policy", title: "Privacy Policy | SkyShards", description: "The SkyShards privacy policy.", indexed: true },
  {
    // Linked from every page for advertisers: a standalone page written from src/content/privacy.md at build (the same
    // text as /privacy-policy, src/seo/staticPages.ts); this title is its <title>.
    path: "/client-privacy-policy",
    title: "Privacy Policy | SkyShards",
    description: "The SkyShards privacy policy.",
    indexed: false,
  },
  {
    // Where the Discord login (SkyShards-API, rate reports D16) comes back: it stores the token and returns at once. The
    // static page is noindex and out of the sitemap; the page also sets noindex while shown.
    path: "/auth/callback",
    title: "Logging in | SkyShards",
    description: "Finishes a Discord login on SkyShards.",
    indexed: false,
  },
];

/** The tab title of a path that is no page. */
export const NOT_FOUND_TITLE = "Page not found | SkyShards";

/**
 * The tab title of a share link (/c/…, /s/…) until the shared view knows its targets: the Pages Function's title for a share
 * it can't describe (functions/_lib/sharePage.ts GENERIC_SHARE_TITLE; seo.test.ts keeps them equal). Once open, the view
 * sets the one the Function writes for it ("1x Tiamat | SkyShards", src/features/share/SharedCalculatorPage.tsx).
 */
export const SHARE_TITLE = "Shared calculation | SkyShards";

/** A path under a share link's prefix (SHARE_ROUTE_PATTERNS): /c, /c/<code>, /s/<id>, and anything else under them. */
export const isSharePath = (path: string): boolean => /^\/[cs](?:\/|$)/.test(path);

/**
 * The tab title for the current location: the route's own title, the same one its static HTML has (so a reload, a
 * link preview and Analytics all agree). A shard page (/shards/<slug>) has the Shards title until it knows its shard
 * and sets its own (src/features/shard/pageHead.ts); a share link has SHARE_TITLE until it is open.
 */
export function titleForPath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (isSharePath(path)) return SHARE_TITLE;
  const route = SITE_ROUTES.find((r) => r.path === path) ?? (/^\/shards\/[^/]+$/.test(path) ? SITE_ROUTES.find((r) => r.path === "/shards") : undefined);
  return route?.title ?? NOT_FOUND_TITLE;
}

/**
 * Cloudflare Pages _redirects: permanent redirects for URLs that used to exist
 * (old sitemaps, removed pages, the old greenhouse pages), so Google drops them
 * instead of reporting them as 404s. Also the /discord short link used by the
 * header and footer, which leaves for the Discord invite.
 */
export const LEGACY_REDIRECTS: Array<[from: string, to: string]> = [
  ["/smart", "/"],
  ["/calculator", "/"],
  ["/missing", "/"],
  ["/cost", "/"],
  ["/settings", "/shards"],
  ["/prices", "/shards"],
  ["/shard-prices", "/shards"],
  ["/fusion-guide", "/guide"],
  ["/privacy", "/privacy-policy"],
  // About + Contact merged (D8, S7): the contact channels are a section of /about.
  ["/contact", "/about#contact"],
  ["/designer", "https://greenhouse.skyshards.com/designer"],
  ["/greenhouse", "https://greenhouse.skyshards.com/"],
];

/**
 * Where an old URL goes, for the app itself (the dev server, and an in-app link or `navigate` to an old path, which never
 * reaches Cloudflare's _redirects): the target of the matching LEGACY_REDIRECTS entry (a trailing slash ignored), else
 * undefined. A target may be another site (https://…) or carry a #section.
 */
export function legacyRedirectFor(pathname: string): string | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return LEGACY_REDIRECTS.find(([from]) => from === path)?.[1];
}

/**
 * Share links (S8, docs/revamp/share-links.md §2): /c/<code> (the inputs in the URL) and /s/<id> (a stored code, for
 * links too long for Discord) open the calculator in a shared view. The Pages Function (functions/c, functions/s) answers
 * these paths and only these (public/_routes.json lists exactly these patterns; seo.test.ts pins both); the 200 rewrites
 * in _redirects serve the app shell when the Function is skipped (daily quota) or fails.
 */
export const SHARE_ROUTE_PATTERNS = ["/c/*", "/s/*"] as const;

/** Mediavine keeps the ads.txt entries up to date here; /ads.txt redirects to it, so there is no copy in public/. */
export const ADS_TXT_URL = "https://adstxt.mediavine.com/sites/skyshards/ads.txt";

export function buildRedirects(): string {
  const lines = ["# Generated at build time from src/seo/routes.ts. Edit there, not in dist/."];
  // The header/footer short link: a real 301 to the Discord invite.
  lines.push(`${DISCORD_PATH} ${DISCORD_INVITE_URL} 301`);
  lines.push(`/ads.txt ${ADS_TXT_URL} 301`);
  for (const [from, to] of LEGACY_REDIRECTS) lines.push(`${from} ${to} 301`);
  // A rewrite, not a redirect: the address bar keeps the share URL and the app reads it.
  for (const pattern of SHARE_ROUTE_PATTERNS) lines.push(`${pattern} / 200`);
  return `${lines.join("\n")}\n`;
}
