import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { DISCORD_INVITE_URL, DISCORD_PATH, LEGACY_REDIRECTS, SITE_ROUTES, buildRedirects, titleForPath } from "./routes";
import { DYNAMIC_ROUTES, isShardPagePath, segmentsText, shardPageDescription, shardPageMetas, shardPageTitle } from "./shardPages";
import { buildNotFoundPage, buildRoutePages, buildShardPages, buildSitemap } from "./staticPages";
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

  it("give titles for the in-app tab", () => {
    expect(titleForPath("/")).toBe("SkyShards · Calculator");
    expect(titleForPath("/recipes/")).toBe("SkyShards · Recipes");
    expect(titleForPath("/nope")).toBe("SkyShards · Calculator");
    // A shard page until it knows its shard.
    expect(titleForPath("/shards/ghost")).toBe("SkyShards · Shards");
  });

  it("never redirect a live route", () => {
    const live = new Set(SITE_ROUTES.map((r) => r.path));
    for (const [from] of LEGACY_REDIRECTS) expect(live.has(from), from).toBe(false);
    expect(buildRedirects()).toContain("/smart / 301");
  });

  it("redirects the Discord short link to the invite", () => {
    expect(buildRedirects()).toContain(`/discord ${DISCORD_INVITE_URL} 301`);
    expect(SITE_ROUTES.map((r) => r.path)).not.toContain(DISCORD_PATH);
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
  });

  it("builds a valid sitemap", () => {
    const sitemap = buildSitemap(["https://example.com/", "https://example.com/recipes"], "2026-01-01T00:00:00+00:00");
    expect(sitemap).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(sitemap.match(/<loc>/g)).toHaveLength(2);
  });
});
