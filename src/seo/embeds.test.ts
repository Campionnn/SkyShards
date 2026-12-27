// The build-time Discord cards' inputs (src/seo/embeds.ts) and how the static pages carry a card and the shard icon
// (src/seo/staticPages.ts). The cards of every real page are checked in seo.test.ts ("Discord cards").
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buttons, container, linkButton, serializeComponentEmbed, text } from "../share/componentEmbed";
import type { FusionJson } from "../types/types";
import { CARD_MADE_FROM_SHOWN, DATA_LINE_ROUTES, pngSize, routeEmbedInputs, shardEmbedFacts, shardIconPath, siteDataLine } from "./embeds";
import { pageBodies } from "./pageBodies";
import { SITE_ROUTES } from "./routes";
import { shardPageMetas } from "./shardPages";
import { buildHomePage, buildNotFoundPage, buildRoutePages, buildShardPages, setComponentEmbed } from "./staticPages";

const root = resolve(__dirname, "../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(root, file), "utf-8"));
const fusion = read("public/fusion-data.json") as FusionJson;
const rates = read("public/rates.json") as Record<string, number>;
const metas = shardPageMetas(fusion, rates, {}, "https://example.com");

const template = `<!DOCTYPE html><html><head>
  <title>Home</title>
  <meta name="description" content="site" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="site shot" />
  <meta property="og:url" content="https://example.com/" />
  <meta property="og:image" content="https://example.com/og-image.png" />
  <meta property="twitter:card" content="summary_large_image" />
  <meta property="twitter:image" content="https://example.com/og-image.png" />
  <link rel="canonical" href="https://example.com/" />
</head><body><div id="root"></div></body></html>`;

const card = container([text("## Card $& $1 <b>"), buttons([linkButton("Open", "https://example.com/")])]);
const scripts = (html: string) => html.match(/<script id="discord:component-embed" type="application\/json">[^<]*<\/script>/g) ?? [];
const meta = (html: string, key: string) => html.match(new RegExp(`<meta property="${key}" content="([^"]*)" />`))?.[1];

describe("card inputs", () => {
  it("one input per route, in SITE_ROUTES order, with the data line on the tool pages only", () => {
    const inputs = routeEmbedInputs("325 shards · 9 fusion recipes");
    expect(inputs.map((input) => input.path)).toEqual(SITE_ROUTES.map((route) => route.path));
    for (const input of inputs) {
      const route = SITE_ROUTES.find((r) => r.path === input.path)!;
      expect(input.title).toBe(route.title);
      expect(input.description).toBe(route.description);
      expect(input.dataLine, input.path).toBe(DATA_LINE_ROUTES.includes(input.path) ? "325 shards · 9 fusion recipes" : undefined);
    }
    expect(DATA_LINE_ROUTES.every((path) => SITE_ROUTES.some((route) => route.path === path))).toBe(true);
  });

  it("counts shards and recipes with separators", () => {
    expect(siteDataLine(325, 131_748)).toBe("325 shards · 131,748 fusion recipes");
    expect(siteDataLine(1, 1)).toBe("1 shard · 1 fusion recipe");
  });

  it("gives every shard page its facts and absolute links", () => {
    const { shards, dataLine } = shardEmbedFacts({ fusion, rates }, metas, "https://example.com");
    expect(dataLine).toMatch(/^[\d,]+ shards · [\d,]+ fusion recipes$/);
    expect(shards.size).toBe(metas.length);
    const tiamat = shards.get("/shards/tiamat")!;
    expect(tiamat).toMatchObject({
      name: "Tiamat",
      rarity: "legendary",
      family: "Reptile and Croco Family",
      type: "Hunting",
      url: "https://example.com/shards/tiamat",
      iconUrl: "https://example.com/shardIcons/L6.png",
      calculatorUrl: "https://example.com/?shard=tiamat",
      recipesUrl: "https://example.com/recipes?out=tiamat",
      fusionLinesUrl: "https://example.com/fusion-lines?shard=tiamat",
    });
    // The first two recipes the shard page lists, by name, then how many more.
    const body = pageBodies({ fusion, rates, descriptions: {} }).get("/shards/tiamat")!;
    const shown = [...body.match(/<h2>Made from<\/h2>.*?<\/ul>/)![0].matchAll(/<li>(.*?)<\/li>/g)].map((m) =>
      [...m[1].matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((a) => a[1]).join(" + "),
    );
    const total = Number(body.match(/<p>([\d,]+) recipes make Tiamat/)![1].replace(/,/g, ""));
    expect(tiamat.madeFrom).toBe(`${shown.slice(0, 2).join(" · ")} + ${(total - 2).toLocaleString("en-US")} more`);
    expect(tiamat.usedIn).toBeGreaterThan(0);
    for (const [path, facts] of shards) {
      expect(facts.iconUrl, path).toMatch(/^https:\/\/example\.com\/shardIcons\/[CUREL]\d+\.png$/);
      if (facts.madeFrom) expect(facts.madeFrom.split(" · ").length, path).toBeLessThanOrEqual(CARD_MADE_FROM_SHOWN);
    }
  });

  it("names a fusion-only-from-nothing shard's facts without a made-from line", () => {
    const tiny = {
      shards: { C1: { ...fusion.shards.C1, name: "Solo" }, C2: { ...fusion.shards.C2, name: "Pair" } },
      recipes: { C2: { "1": [["C1", "C1"]] as [string, string][] } },
    };
    const { shards, dataLine } = shardEmbedFacts({ fusion: tiny, rates: {} }, shardPageMetas(tiny, {}, {}, "https://example.com"));
    expect(shards.get("/shards/solo")).not.toHaveProperty("madeFrom");
    expect(shards.get("/shards/solo")!.usedIn).toBe(1);
    expect(shards.get("/shards/pair")!.madeFrom).toBe("Solo + Solo");
    expect(dataLine).toBe("2 shards · 1 fusion recipe");
  });

  it("reads a PNG's size, and every shipped shard icon is a PNG", () => {
    expect(pngSize(new Uint8Array([1, 2, 3]))).toBeNull();
    for (const id of Object.keys(fusion.shards)) {
      const size = pngSize(readFileSync(resolve(root, "public", shardIconPath(id).slice(1))));
      expect(size, id).not.toBeNull();
    }
    expect(pngSize(readFileSync(resolve(root, "public/shardIcons/L6.png")))).toEqual({ width: 180, height: 191 });
  });
});

describe("cards on the static pages", () => {
  it("puts one card at the end of <head>, replaces an earlier one, and drops one that breaks Discord's rules", () => {
    const once = setComponentEmbed(template, card);
    expect(scripts(once)).toEqual([`<script id="discord:component-embed" type="application/json">${serializeComponentEmbed(card)}</script>`]);
    expect(once).toMatch(/<\/script>\n {2}<\/head>/);
    expect(scripts(setComponentEmbed(once, card))).toHaveLength(1);
    expect(scripts(setComponentEmbed(once, null))).toHaveLength(0);
    const tooBig = container([text("x".repeat(3100))]);
    expect(scripts(setComponentEmbed(once, tooBig))).toHaveLength(0);
    expect(scripts(buildHomePage(template, card))).toHaveLength(1);
  });

  it("route pages get their own card, never the template's", () => {
    const home = buildHomePage(template, card);
    const recipesCard = container([text("## Recipes")]);
    const pages = buildRoutePages(home, "https://example.com", new Map(), new Map([["/recipes", recipesCard]]));
    expect(scripts(pages.find((p) => p.file === "recipes.html")!.html)).toEqual([expect.stringContaining("## Recipes")]);
    expect(scripts(pages.find((p) => p.file === "about.html")!.html)).toHaveLength(0);
  });

  it("shard pages show the icon in a summary card with its own size, or no size when unknown", () => {
    const ghost = metas.filter((m) => m.slug === "ghost");
    const image = { url: "https://example.com/shardIcons/E33.png", alt: "Ghost shard", width: 180, height: 191 };
    const [page] = buildShardPages(template, ghost, new Map(), new Map([["/shards/ghost", { component: card, image }]]));
    for (const key of ["og:image", "twitter:image"]) expect(meta(page.html, key), key).toBe(image.url);
    expect(meta(page.html, "og:image:width")).toBe("180");
    expect(meta(page.html, "og:image:height")).toBe("191");
    expect(meta(page.html, "og:image:alt")).toBe("Ghost shard");
    expect(meta(page.html, "twitter:card")).toBe("summary");
    expect(scripts(page.html)).toHaveLength(1);
    const [unsized] = buildShardPages(template, ghost, new Map(), new Map([["/shards/ghost", { component: null, image: { url: image.url, alt: "Ghost" } }]]));
    expect(unsized.html).not.toContain("og:image:width");
    expect(unsized.html).not.toContain("og:image:height");
    expect(scripts(unsized.html)).toHaveLength(0);
    // Without a card the page keeps the template's image and gets no card.
    const [plain] = buildShardPages(buildHomePage(template, card), ghost);
    expect(meta(plain.html, "og:image")).toBe("https://example.com/og-image.png");
    expect(scripts(plain.html)).toHaveLength(0);
  });

  it("404.html has no card, even when the template has one", () => {
    expect(scripts(buildNotFoundPage(buildHomePage(template, card)))).toHaveLength(0);
  });
});
