import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { GENERIC_SHARE_TITLE } from "../../functions/_lib/sharePage";
import { validateComponentEmbed } from "../share/componentEmbed";
import type { Container } from "../share/componentEmbed";
import { pngSize, routeCards, shardCards, shardEmbedFacts, shardIconPath } from "./embeds";
import {
  ADS_TXT_URL,
  DISCORD_INVITE_URL,
  DISCORD_PATH,
  LEGACY_REDIRECTS,
  NOT_FOUND_TITLE,
  SHARE_ROUTE_PATTERNS,
  SHARE_TITLE,
  SITE_ROUTES,
  SITE_URL,
  buildRedirects,
  legacyRedirectFor,
  titleForPath,
} from "./routes";
import { MADE_FROM_SHOWN, RECIPES_H1, SHARDS_H1, USED_IN_SHOWN, pageBodies, type PageBodyData } from "./pageBodies";
import { DYNAMIC_ROUTES, isShardPagePath, segmentsText, shardPageDescription, shardPageMetas, shardPageTitle } from "./shardPages";
import {
  buildHomePage,
  buildNotFoundPage,
  buildRoutePages,
  buildShardPages,
  buildSitemap,
  contentPages,
  escapeHtml,
  setComponentEmbed,
  withNoscriptBody,
} from "./staticPages";
import type { ShardDescriptions } from "../types/shardDescription";
import type { FusionJson } from "../types/types";

const template = `<!DOCTYPE html><html><head>
  <title>Home</title>
  <meta name="description" content="site" />
  <meta name="robots" content="index, follow" />
  <meta name="googlebot" content="index, follow" />
  <meta property="og:url" content="https://example.com/" />
  <meta property="og:title" content="site" />
  <link rel="canonical" href="https://example.com/" />
</head><body><div id="root"></div><script type="module" src="/assets/app.js"></script></body></html>`;

describe("route pages", () => {
  const pages = buildRoutePages(template, "https://example.com");

  it("writes a page per route except the home page", () => {
    expect(pages.map((p) => p.file)).toEqual(SITE_ROUTES.filter((r) => r.path !== "/").map((r) => `${r.path.slice(1)}.html`));
  });

  it("gives each page its own title, description and canonical URL", () => {
    const recipes = pages.find((p) => p.file === "recipes.html")!;
    expect(recipes.html.match(/<title>/g)).toHaveLength(1);
    expect(recipes.html).toContain("<title>Shard Fusion Recipes | SkyShards</title>");
    expect(recipes.html).toContain('<link rel="canonical" href="https://example.com/recipes" />');
    expect(recipes.html).toContain('<meta property="og:url" content="https://example.com/recipes" />');
    expect(recipes.html).not.toContain('content="site"');
    expect(recipes.html).toContain('<script type="module" src="/assets/app.js"></script>');
  });

  it("marks non-indexed routes noindex", () => {
    expect(pages.find((p) => p.file === "client-privacy-policy.html")!.html).toContain('content="noindex, follow"');
  });

  it("keeps the Discord login's return page (/auth/callback) noindex, in its own folder, and out of the sitemap", () => {
    expect(SITE_ROUTES.find((r) => r.path === "/auth/callback")).toMatchObject({ title: "Logging in | SkyShards", indexed: false });
    expect(titleForPath("/auth/callback")).toBe("Logging in | SkyShards");
    const page = pages.find((p) => p.file === "auth/callback.html")!;
    expect(page.html).toContain('<meta name="robots" content="noindex, follow" />');
    expect(page.html).toContain("<title>Logging in | SkyShards</title>");
    // The build lists only indexed routes (and the shard pages) in sitemap.xml, and makes a nested page's folder first.
    const viteConfig = readFileSync(resolve(__dirname, "../../vite.config.ts"), "utf-8");
    expect(viteConfig).toContain("SITE_ROUTES.filter((route) => route.indexed)");
    expect(viteConfig).toContain("mkdirSync(dirname(resolve(dist, page.file)), { recursive: true })");
    const sitemap = buildSitemap(
      SITE_ROUTES.filter((route) => route.indexed).map((route) => `https://example.com${route.path}`),
      "2026-01-01T00:00:00+00:00",
    );
    expect(sitemap).not.toContain("/auth/callback");
    expect(sitemap).not.toContain("/client-privacy-policy");
  });
});

describe("routes", () => {
  const app = readFileSync(resolve(__dirname, "../App.tsx"), "utf-8");
  const appPaths = [...app.matchAll(/\{ path: "([^"]+)", Page:/g)].map((m) => `/${m[1]}`);

  it("cover every route in App.tsx", () => {
    expect(appPaths.length).toBeGreaterThan(0);
    expect(SITE_ROUTES.map((r) => r.path).sort()).toEqual(["/", ...appPaths.filter((p) => !p.includes(":"))].sort());
  });

  it("know every route with a parameter (its pages come from the data, not SITE_ROUTES)", () => {
    expect(appPaths.filter((p) => p.includes(":")).sort()).toEqual([...DYNAMIC_ROUTES].sort());
    expect(SITE_ROUTES.some((r) => r.path.includes(":"))).toBe(false);
  });

  it("give the tab the same title as the static page", () => {
    for (const route of SITE_ROUTES) expect(titleForPath(route.path), route.path).toBe(route.title);
    expect(titleForPath("/")).toBe("SkyShards - Hypixel SkyBlock Fusion Calculator");
    expect(titleForPath("/recipes/")).toBe("Shard Fusion Recipes | SkyShards");
    expect(titleForPath("/nope")).toBe(NOT_FOUND_TITLE);
    // A shard page until it knows its shard.
    expect(titleForPath("/shards/ghost")).toBe("Shard Overview, Rates and Prices | SkyShards");
  });

  it("never redirect a live route", () => {
    const live = new Set(SITE_ROUTES.map((r) => r.path));
    for (const [from] of LEGACY_REDIRECTS) expect(live.has(from), from).toBe(false);
    expect(buildRedirects()).toContain("/smart / 301");
  });

  it("finds an old URL's target for the app (in-app hits never reach _redirects)", () => {
    expect(legacyRedirectFor("/calculator")).toBe("/");
    expect(legacyRedirectFor("/settings/")).toBe("/shards");
    expect(legacyRedirectFor("/greenhouse")).toBe("https://greenhouse.skyshards.com/");
    expect(legacyRedirectFor("/recipes")).toBeUndefined();
    expect(legacyRedirectFor("/nope")).toBeUndefined();
  });

  it("redirects ads.txt to the list Mediavine maintains, with no copy in public/", () => {
    expect(buildRedirects()).toContain(`/ads.txt ${ADS_TXT_URL} 301`);
    expect(existsSync(resolve(__dirname, "../../public/ads.txt"))).toBe(false);
  });

  it("redirects the Discord short link to the invite", () => {
    expect(buildRedirects()).toContain(`/discord ${DISCORD_INVITE_URL} 301`);
    expect(SITE_ROUTES.map((r) => r.path)).not.toContain(DISCORD_PATH);
  });
});

describe("share links: the Pages Function's paths (docs/revamp/share-links.md §5)", () => {
  const routesJson = JSON.parse(readFileSync(resolve(__dirname, "../../public/_routes.json"), "utf-8")) as unknown;
  const shareLine = /^\/[cs]\/\* \/ 200$/;

  it("public/_routes.json invokes the Function on the share paths and nothing else (static requests stay free)", () => {
    expect(routesJson).toEqual({ version: 1, include: ["/c/*", "/s/*"], exclude: [] });
    expect(SHARE_ROUTE_PATTERNS).toEqual(["/c/*", "/s/*"]);
    // Cloudflare's limits: at most 100 rules, each at most 100 characters, each starting with "/".
    for (const rule of SHARE_ROUTE_PATTERNS) expect(rule.length <= 100 && rule.startsWith("/"), rule).toBe(true);
  });

  it("_redirects serves the app shell (200 rewrite) on share paths when the Function is skipped, after every 301", () => {
    const lines = buildRedirects().trimEnd().split("\n");
    expect(lines.filter((line) => shareLine.test(line))).toEqual(["/c/* / 200", "/s/* / 200"]);
    const firstShare = lines.findIndex((line) => shareLine.test(line));
    expect(lines.slice(firstShare).every((line) => shareLine.test(line))).toBe(true);
  });

  it("no page, old URL or shard path lives under a share prefix", () => {
    const shared = (path: string) => /^\/[cs](\/|$)/.test(path);
    for (const route of SITE_ROUTES) expect(shared(route.path), route.path).toBe(false);
    for (const [from] of LEGACY_REDIRECTS) expect(shared(from), from).toBe(false);
    expect(shared(DISCORD_PATH)).toBe(false);
  });

  it("give the tab the Function's title for a share it can't describe, until the shared view is open", () => {
    expect(SHARE_TITLE).toBe(GENERIC_SHARE_TITLE);
    for (const path of ["/c/1AbC_-9", "/c/1AbC/", "/s/AbCdEf1234", "/c", "/c/", "/s", "/s/x/y", "/c/a%20b"]) expect(titleForPath(path), path).toBe(SHARE_TITLE);
    // Not share paths: the Shards page, a shard page, an unknown path.
    expect(titleForPath("/shards")).toBe("Shard Overview, Rates and Prices | SkyShards");
    expect(titleForPath("/shards/ghost")).toBe("Shard Overview, Rates and Prices | SkyShards");
    expect(titleForPath("/cs")).toBe(NOT_FOUND_TITLE);
    expect(titleForPath("/sx/1")).toBe(NOT_FOUND_TITLE);
  });
});

describe("index.html head (the home page, and the template of every static page)", () => {
  const shell = readFileSync(resolve(__dirname, "../../index.html"), "utf-8");
  const home = SITE_ROUTES.find((r) => r.path === "/")!;
  const meta = (attr: "name" | "property", key: string) => shell.match(new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"`))?.[1];
  const jsonLd = JSON.parse(shell.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]) as Record<string, unknown>;

  it("has the home route's title, description and canonical URL", () => {
    expect(shell.match(/<title>([^<]*)<\/title>/)![1]).toBe(home.title);
    expect(meta("name", "description")).toBe(home.description);
    for (const key of ["og:title", "twitter:title"]) expect(meta("property", key), key).toBe(home.title);
    for (const key of ["og:description", "twitter:description"]) expect(meta("property", key), key).toBe(home.description);
    expect(meta("property", "og:url")).toBe(`${SITE_URL}/`);
    expect(shell).toContain(`<link rel="canonical" href="${SITE_URL}/" />`);
    expect(jsonLd.description).toBe(home.description);
  });

  it("has no keyword lists, made-up ratings or no-op tags (D10, S7)", () => {
    for (const name of ["keywords", "language", "rating", "distribution", "revisit-after", "bingbot", "twitter:site", "twitter:creator"]) {
      expect(meta("name", name), name).toBeUndefined();
    }
    for (const key of ["aggregateRating", "keywords", "softwareVersion", "releaseNotes", "review"]) expect(jsonLd, key).not.toHaveProperty(key);
  });

  it("keeps what the site needs: analytics, the ad loader, the ad-block detector and the advertiser link", () => {
    expect(shell).toContain("googletagmanager.com/gtag/js?id=GT-5R3XB2C7");
    expect(shell).toContain("scripts.pubnation.com/tags/");
    expect(shell).toContain("window.__ssAds");
    expect(shell).toContain('href="https://skyshards.com/client-privacy-policy"');
    expect(meta("property", "og:image")).toBe(`${SITE_URL}/og-image.png`);
  });
});

describe("shard pages (/shards/<slug>)", () => {
  const read = (file: string) => JSON.parse(readFileSync(resolve(__dirname, "../..", file), "utf-8"));
  const fusion = read("public/fusion-data.json") as FusionJson;
  const metas = shardPageMetas(fusion, read("public/rates.json"), read("src/desc.json") as ShardDescriptions, "https://example.com");
  const ghost = metas.find((m) => m.id === "E33")!;

  it("one page per shard in fusion-data, each at a unique slug", () => {
    expect(metas).toHaveLength(Object.keys(fusion.shards).length);
    expect(new Set(metas.map((m) => m.slug)).size).toBe(metas.length);
    expect(metas.every((m) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.slug) && isShardPagePath(m.path))).toBe(true);
  });

  it("titles stay within 60 characters and name the shard", () => {
    expect(ghost.title).toBe("Ghost Shard: how to get it, recipes, price | SkyShards");
    expect(shardPageTitle("Abyssal Lanternfish")).toBe("Abyssal Lanternfish Shard: how to get it, recipes, price");
    for (const m of metas) expect(m.title.length, m.title).toBeLessThanOrEqual(60);
  });

  it("descriptions come from the shard's lore and rate, within 160 characters", () => {
    expect(ghost.description).toBe(
      "Ghost (Epic shard, Veil): Grants 1→10 True Defense. Catch with Pocket Black Hole. Charm Ghost. Base rate 850/hr; recipes, Bazaar price and fusion line.",
    );
    expect(shardPageDescription({ name: "Tiamat", rarity: "legendary" }, undefined, 0)).toBe(
      "Tiamat (Legendary shard): Only from fusion; recipes, Bazaar price and fusion line.",
    );
    for (const m of metas) {
      expect(m.description.length, m.slug).toBeLessThanOrEqual(160);
      expect(m.description, m.slug).not.toMatch(/[\uE000-\uF8FF]|Buffed by/);
    }
  });

  it("lore text: ranges, glyphs and the bullet", () => {
    expect(segmentsText([{ t: " " }, { t: "- ", c: "gray" }, { t: "Catch with " }, { t: "Pocket Black Hole", c: "red" }, { t: "." }])).toBe(
      "Catch with Pocket Black Hole.",
    );
    expect(segmentsText([{ t: "Grants " }, { range: [1, 10], unit: "%" }, { t: " \uE027 True Defense" }, { t: "." }])).toBe("Grants 1→10% True Defense.");
  });

  it("writes dist/shards/<slug>.html with the shard's title, description and canonical URL", () => {
    const pages = buildShardPages(template, metas);
    const page = pages.find((p) => p.file === "shards/ghost.html")!;
    expect(page.html).toContain("<title>Ghost Shard: how to get it, recipes, price | SkyShards</title>");
    expect(page.html).toContain('<link rel="canonical" href="https://example.com/shards/ghost" />');
    expect(page.html).toContain('<meta property="og:url" content="https://example.com/shards/ghost" />');
    expect(page.html).toContain(`<meta name="description" content="${ghost.description}" />`);
    expect(page.html).toContain('content="index, follow"');
  });

  it("are not paths of other pages and never redirected", () => {
    expect(isShardPagePath("/shards")).toBe(false);
    expect(isShardPagePath("/shards/ghost")).toBe(true);
    for (const [from] of LEGACY_REDIRECTS) expect(isShardPagePath(from), from).toBe(false);
  });
});

describe("404 and sitemap", () => {
  it("makes the 404 page noindex without a canonical URL", () => {
    const html = buildNotFoundPage(template);
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain("canonical");
    expect(html).not.toContain("googlebot");
    // Its own title, and no URL of the home page in its tags.
    expect(html).toContain(`<title>${NOT_FOUND_TITLE}</title>`);
    expect(html).toContain(`<meta property="og:title" content="${NOT_FOUND_TITLE}" />`);
    expect(html).not.toContain("og:url");
  });

  it("builds a valid sitemap", () => {
    const sitemap = buildSitemap(["https://example.com/", "https://example.com/recipes"], "2026-01-01T00:00:00+00:00");
    expect(sitemap).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(sitemap.match(/<loc>/g)).toHaveLength(2);
  });
});

describe("noscript bodies (pageBodies.ts)", () => {
  const read = (file: string) => JSON.parse(readFileSync(resolve(__dirname, "../..", file), "utf-8"));
  const data: PageBodyData = { fusion: read("public/fusion-data.json") as FusionJson, rates: read("public/rates.json"), descriptions: read("src/desc.json") };
  const { fusion } = data;
  // The real shell, so the swap is checked against index.html's own noscript.
  const shell = readFileSync(resolve(__dirname, "../../index.html"), "utf-8");
  const GENERIC_H1 = "<h1>SkyShards - Hypixel SkyBlock Fusion Calculator</h1>";
  const bodies = pageBodies(data);
  const metas = shardPageMetas(fusion, data.rates, data.descriptions, "https://example.com");
  const shardPaths = new Set(metas.map((m) => m.path));
  const shardPages = buildShardPages(shell, metas, bodies);
  const routePages = buildRoutePages(shell, "https://example.com", bodies);
  const routePage = (file: string) => routePages.find((p) => p.file === file)!;
  const noscripts = (html: string) => [...html.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)].map((m) => m[1]);
  const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  const bytes = (html: string) => Buffer.byteLength(html, "utf-8");
  const recipeCount = (id: string) => Object.values(fusion.recipes[id] ?? {}).reduce((sum, pairs) => sum + pairs.length, 0);

  it("index.html still has the generic noscript the other pages keep", () => {
    expect(noscripts(shell)).toHaveLength(1);
    expect(noscripts(shell)[0]).toContain(GENERIC_H1);
  });

  it("gives every shard page exactly one noscript with its own h1", () => {
    expect(shardPages).toHaveLength(metas.length);
    for (const [i, page] of shardPages.entries()) {
      const found = noscripts(page.html);
      expect(found, page.file).toHaveLength(1);
      expect(found[0].match(/<h1>/g), page.file).toHaveLength(1);
      expect(found[0], page.file).toContain(`<h1>${escapeHtml(fusion.shards[metas[i].id].name)} Shard</h1>`);
      expect(page.html, page.file).not.toContain(GENERIC_H1);
    }
  });

  it("links only to shard pages that exist, and to the shard's recipes, the calculator and the Shards page", () => {
    for (const meta of metas) {
      const body = bodies.get(meta.path)!;
      const links = hrefs(body);
      const own = [`/recipes?out=${meta.slug}`, `/?shard=${meta.slug}`, "/shards"];
      for (const href of own) expect(links, meta.slug).toContain(href);
      for (const href of links) expect(shardPaths.has(href) || own.includes(href) || href === `/recipes?in=${meta.slug}`, `${meta.slug}: ${href}`).toBe(true);
    }
  });

  it("writes the shard's attribute, lore, source, recipes and uses", () => {
    const tiamat = bodies.get("/shards/tiamat")!;
    expect(tiamat).toContain('<strong>Echo of Echoes I → X</strong>: Your "Echo" Attributes are 5→50% stronger.');
    expect(tiamat).toContain("<li>Rarity: Legendary</li><li>Family: Reptile and Croco Family</li><li>Type: Hunting</li><li>2 per fusion</li>");
    expect(tiamat).toContain("<li>Only from fusion</li>");
    expect(tiamat).toContain("<h2>How to get it</h2><ul><li>Fusing Caiman Shard with Combat Category and Epic or higher.</li></ul>");
    expect(tiamat).toContain(`<p>${recipeCount("L6")} recipes make Tiamat, for example:</p>`);
    expect(tiamat).toContain('2x <a href="/shards/caiman">Caiman</a> (makes 2)');
    expect(tiamat.match(/<h2>Made from<\/h2>.*?<\/ul>/)![0].match(/<li>/g)).toHaveLength(MADE_FROM_SHOWN);
    expect(tiamat.match(/<h2>Used in<\/h2>.*?<\/ul>/)![0].match(/<li>/g)).toHaveLength(USED_IN_SHOWN);
    expect(tiamat).toMatch(/Tiamat is used in [\d,]+ recipes for [\d,]+ shards, for example:/);
    const ghost = bodies.get("/shards/ghost")!;
    expect(ghost).toContain("<li>Base rate 850 per hour</li>");
    expect(ghost).toContain("<h2>How to get it</h2><ul><li>Catch with Pocket Black Hole.</li><li>Charm Ghost.</li></ul>");
  });

  it("has no stat glyphs (private-use characters) and no raw markup from the data", () => {
    for (const [path, body] of bodies) {
      expect(body, path).not.toMatch(/[\uE000-\uF8FF]/);
      // Only the tags the builder writes.
      for (const tag of body.match(/<\/?([a-z0-9]+)/g) ?? []) expect(["h1", "h2", "p", "ul", "li", "a", "strong"], path).toContain(tag.replace(/[</]/g, ""));
    }
  });

  it("is deterministic and does not depend on the data's key or list order", () => {
    expect([...pageBodies(data)]).toEqual([...bodies]);
    const reversed: PageBodyData = {
      ...data,
      fusion: {
        shards: Object.fromEntries(Object.entries(fusion.shards).reverse()),
        recipes: Object.fromEntries(
          Object.entries(fusion.recipes)
            .reverse()
            .map(([output, byQuantity]) => [
              output,
              Object.fromEntries(
                Object.entries(byQuantity).map(([quantity, pairs]) => [quantity, [...pairs].reverse().map(([a, b]) => [b, a] as [string, string])]),
              ),
            ]),
        ),
      },
    };
    expect([...pageBodies(reversed)]).toEqual([...bodies]);
  });

  it("lists every shard page once on /shards, grouped by rarity", () => {
    const body = bodies.get("/shards")!;
    expect(body.startsWith(`<h1>${SHARDS_H1}</h1><p>${SITE_ROUTES.find((r) => r.path === "/shards")!.description}</p>`)).toBe(true);
    const links = hrefs(body);
    expect(links).toHaveLength(metas.length);
    expect([...links].sort()).toEqual([...shardPaths].sort());
    expect(body.match(/<h2>[^<]*<\/h2>/g)).toEqual(["Common", "Uncommon", "Rare", "Epic", "Legendary"].map((r) => `<h2>${r} shards</h2>`));
    expect(body).toContain('<a href="/shards/ghost">Ghost</a>: Veil');
    const page = routePage("shards.html").html;
    expect(noscripts(page)).toHaveLength(1);
    expect(page).toContain(body);
  });

  it("links every shard page on /recipes, grouped by rarity", () => {
    const body = bodies.get("/recipes")!;
    // The page's own h1 (S6 decision 6).
    expect(RECIPES_H1).toBe("Recipes");
    expect(body.startsWith(`<h1>${RECIPES_H1}</h1><p>${SITE_ROUTES.find((r) => r.path === "/recipes")!.description}</p>`)).toBe(true);
    expect([...hrefs(body)].sort()).toEqual([...shardPaths].sort());
    expect(body).toContain(`<a href="/shards/tiamat">How to make Tiamat</a> (${recipeCount("L6")} recipes)`);
    expect(body.match(/<h2>[^<]*<\/h2>/g)).toHaveLength(5);
    const page = routePage("recipes.html").html;
    expect(noscripts(page)).toHaveLength(1);
    expect(page).toContain(body);
  });

  it("leaves the other routes with index.html's noscript", () => {
    for (const page of routePages.filter((p) => p.file !== "shards.html" && p.file !== "recipes.html")) {
      expect(noscripts(page.html), page.file).toEqual(noscripts(shell));
    }
    expect(noscripts(buildNotFoundPage(shell))).toEqual(noscripts(shell));
  });

  it("keeps each page a sensible size", () => {
    for (const [path, body] of bodies) {
      if (path.startsWith("/shards/")) expect(bytes(body), path).toBeGreaterThan(500);
      expect(bytes(body), path).toBeLessThan(path.startsWith("/shards/") ? 4_000 : 40_000);
    }
  });

  it("escapes names and lore, and counts a mirrored pair once", () => {
    const shard = (name: string, family: string) => ({
      id: "",
      name,
      family,
      type: "Fishing",
      rarity: "common" as const,
      fuse_amount: 2,
      internal_id: "",
      rate: 0,
    });
    const tiny = pageBodies({
      fusion: {
        shards: { C1: shard("Fish & <Chips>", "Fry & Co"), C2: shard("Plain", "Plain Family") },
        recipes: {
          C1: {
            1: [["C2", "C2"]],
            2: [
              ["C1", "C2"],
              ["C2", "C1"],
            ],
          },
        },
      },
      rates: { C2: 5 },
      descriptions: {
        C1: {
          title: "Sharp <Teeth>",
          id: "sharp_teeth",
          description: [{ t: "Deals \uE001 " }, { range: [1, 10], unit: "%" }, { t: " more & <b>damage</b>." }],
          how_to_hunt: [[{ t: " " }, { t: "- " }, { t: "Catch with a <Net> & luck." }]],
        },
      },
    });
    const body = tiny.get("/shards/fish-chips")!;
    expect(body).toContain("<h1>Fish &amp; &lt;Chips&gt; Shard</h1>");
    expect(body).toContain("<strong>Sharp &lt;Teeth&gt; I → X</strong>: Deals 1→10% more &amp; &lt;b&gt;damage&lt;/b&gt;.");
    expect(body).toContain("<li>Family: Fry &amp; Co</li>");
    expect(body).toContain("<li>Catch with a &lt;Net&gt; &amp; luck.</li>");
    expect(body).toContain("<p>2 recipes make Fish &amp; &lt;Chips&gt;:</p>");
    expect(body).toContain('2x <a href="/shards/fish-chips">Fish &amp; &lt;Chips&gt;</a> + 2x <a href="/shards/plain">Plain</a> (makes 2)');
    expect(body).not.toMatch(/<b>|<Chips>|<Teeth>|<Net>|[\uE000-\uF8FF]/);
    expect(tiny.get("/shards/plain")).toContain("<p>Plain is used in 2 recipes for 1 shard:</p>");
    expect(tiny.get("/shards/plain")).toContain("<li>Base rate 5 per hour</li>");
    expect(tiny.get("/shards")).toContain('<a href="/shards/fish-chips">Fish &amp; &lt;Chips&gt;</a>: Sharp &lt;Teeth&gt;');
  });

  it("puts the body in the shell's noscript, or adds one when it has none", () => {
    expect(noscripts(withNoscriptBody(shell, "<h1>X</h1>"))).toEqual([expect.stringContaining("<h1>X</h1>")]);
    const added = withNoscriptBody(template, "<h1>X</h1>");
    expect(noscripts(added)).toHaveLength(1);
    expect(added.indexOf("<noscript>")).toBeLessThan(added.indexOf("</body>"));
    // A noscript without an h1 (a tracking pixel) is left alone.
    const pixel = template.replace("<body>", '<body><noscript><img src="p.gif" /></noscript>');
    expect(noscripts(withNoscriptBody(pixel, "<h1>X</h1>"))).toEqual(['<img src="p.gif" />', expect.stringContaining("<h1>X</h1>")]);
  });
});

describe("Discord cards (share-links.md §1 rows 1–2), built as vite.config.ts builds them", () => {
  const root = resolve(__dirname, "../..");
  const read = (file: string) => JSON.parse(readFileSync(resolve(root, file), "utf-8"));
  const data: PageBodyData = { fusion: read("public/fusion-data.json") as FusionJson, rates: read("public/rates.json"), descriptions: read("src/desc.json") };
  const shell = readFileSync(resolve(root, "index.html"), "utf-8");
  const metas = shardPageMetas(data.fusion, data.rates, data.descriptions);
  const { shards: facts, dataLine } = shardEmbedFacts(data, metas);
  const cards = routeCards(dataLine);
  const iconSize = (id: string) => {
    const file = resolve(root, "public", shardIconPath(id).slice(1));
    return existsSync(file) ? pngSize(readFileSync(file)) : null;
  };
  const home = buildHomePage(shell, cards.get("/"));
  const routePages = buildRoutePages(shell, SITE_URL, new Map(), cards);
  const privacy = contentPages((file) => readFileSync(resolve(root, file), "utf-8")).files.map((page) => ({
    ...page,
    html: setComponentEmbed(page.html, cards.get(new URL(page.url).pathname)),
  }));
  const shardPages = buildShardPages(shell, metas, new Map(), shardCards(facts, metas, iconSize));

  /** The page's component-embed scripts' JSON. */
  const embeds = (html: string) => [...html.matchAll(/<script id="discord:component-embed" type="application\/json">([^<]*)<\/script>/g)].map((m) => m[1]);
  /** Exactly one card, which Discord accepts (rules + 3,000 bytes, escapes counted), inside <head>. */
  const oneValidCard = (html: string, label: string): Container => {
    const found = embeds(html);
    expect(found, label).toHaveLength(1);
    expect(Buffer.byteLength(found[0]), label).toBeLessThanOrEqual(3000);
    const payload = JSON.parse(found[0]) as { component: Container };
    expect(validateComponentEmbed(payload, found[0]), label).toEqual([]);
    expect(html.indexOf(found[0]), label).toBeLessThan(html.indexOf("</head>"));
    return payload.component;
  };
  const meta = (html: string, key: string) => html.match(new RegExp(`<meta property="${key}" content="([^"]*)" />`))?.[1];
  const contents = (component: Container) => JSON.stringify(component);
  /** Every media URL in a card (thumbnails, gallery items). */
  const mediaUrls = (component: Container) => [...contents(component).matchAll(/"media":\{"url":"([^"]+)"/g)].map((m) => m[1]);
  const publicFileFor = (url: string) => resolve(root, "public", new URL(url).pathname.slice(1));

  it("index.html and every route page (and the standalone privacy page) have exactly one valid card", () => {
    const homeCard = oneValidCard(home, "index.html");
    expect(contents(homeCard)).toContain(`-# ${dataLine}`);
    expect(dataLine).toMatch(/^[\d,]+ shards · [\d,]+ fusion recipes$/);
    for (const page of [...routePages, ...privacy]) oneValidCard(page.html, page.file);
    expect(routePages.length + 1).toBe(SITE_ROUTES.length);
    expect(contents(oneValidCard(routePages.find((p) => p.file === "recipes.html")!.html, "recipes"))).toContain("https://skyshards.com/recipes");
  });

  it("every shard page has exactly one valid card: its icon, rarity · family · type, recipes, three buttons", () => {
    expect(shardPages).toHaveLength(metas.length);
    for (const page of shardPages) oneValidCard(page.html, page.file);
    const tiamat = oneValidCard(shardPages.find((p) => p.file === "shards/tiamat.html")!.html, "tiamat");
    const text = contents(tiamat);
    expect(text).toContain("[Tiamat](https://skyshards.com/shards/tiamat)");
    expect(text).toContain("-# Legendary · Reptile and Croco Family · Hunting");
    expect(text).toContain("**Made from** ");
    expect(text).toMatch(/\*\*Used in\*\* [\d,]+ fusions/);
    expect(mediaUrls(tiamat)).toEqual(["https://skyshards.com/shardIcons/L6.png"]);
    const row = tiamat.components.find((child) => child.type === 1);
    expect(row && row.type === 1 ? row.components.map((b) => [b.label, b.url]) : []).toEqual([
      ["Calculate Tiamat", "https://skyshards.com/?shard=tiamat"],
      ["Recipes", "https://skyshards.com/recipes?out=tiamat"],
      ["Fusion Lines", "https://skyshards.com/fusion-lines?shard=tiamat"],
    ]);
  });

  it("shard pages preview the icon as a summary card with the icon's own size", () => {
    for (const [i, page] of shardPages.entries()) {
      const icon = `https://skyshards.com/shardIcons/${metas[i].id}.png`;
      const size = iconSize(metas[i].id)!;
      expect(meta(page.html, "og:image"), page.file).toBe(icon);
      expect(meta(page.html, "twitter:image"), page.file).toBe(icon);
      expect(meta(page.html, "twitter:card"), page.file).toBe("summary");
      expect([meta(page.html, "og:image:width"), meta(page.html, "og:image:height")], page.file).toEqual([String(size.width), String(size.height)]);
      expect(page.html.match(/<meta property="og:image" /g), page.file).toHaveLength(1);
    }
    expect(meta(shardPages.find((p) => p.file === "shards/tiamat.html")!.html, "og:image:width")).toBe("180");
    // The route pages keep the site's large image.
    expect(meta(routePages[0].html, "og:image")).toBe(`${SITE_URL}/og-image.png`);
    expect(meta(routePages[0].html, "twitter:card")).toBe("summary_large_image");
  });

  it("points only at images the site ships (the brand mark, the shard icons)", () => {
    const all = [
      cards.get("/")!,
      ...routePages.map((p) => JSON.parse(embeds(p.html)[0]).component),
      ...shardPages.map((p) => JSON.parse(embeds(p.html)[0]).component),
    ];
    const urls = new Set(all.flatMap(mediaUrls));
    for (const url of urls) {
      expect(url.startsWith(`${SITE_URL}/`), url).toBe(true);
      expect(existsSync(publicFileFor(url)), url).toBe(true);
    }
  });

  it("404.html has no card", () => {
    expect(embeds(buildNotFoundPage(home))).toHaveLength(0);
  });
});
