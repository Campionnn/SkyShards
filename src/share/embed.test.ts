import { describe, expect, it } from "vitest";
import { SITE_ROUTES } from "../seo/routes";
import { loadFusionJson } from "../test/fixtures";
import { shareCard } from "./card";
import { encodeShare, shareCodeUrl } from "./codec";
import { EMBED_ACCENT, serializeComponentEmbed, utf8Bytes } from "./componentEmbed";
import type { Container } from "./componentEmbed";
import { OG_DESCRIPTION_MAX_BYTES, routeEmbed, shardEmbed, shareEmbed } from "./embed";
import { buildShareMeta } from "./meta";
import { SHARE_REGISTRY } from "./registry.generated";
import { expectDiscordValid } from "./testUtils";
import type { ShareImages, ShareInput, ShareMeta } from "./types";

const META = buildShareMeta(loadFusionJson(), "a1b2c3");
const SITE = "https://skyshards.com";
const SHARED_AT = Date.UTC(2026, 11, 16, 16, 0) / 60_000;

const input = (overrides: Partial<ShareInput> = {}): ShareInput => ({
  v: 1,
  kind: "calc",
  targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
  profile: "ironman",
  instantBuyPrices: false,
  settings: { hunterFortune: 153, tiamatLevel: 10, kuudraTier: "t5" },
  pins: [],
  dataVersion: "a1b2c3",
  sharedAt: SHARED_AT,
  ...overrides,
});

const targets = (n: number) => Array.from({ length: n }, (_, i) => ({ internalId: SHARE_REGISTRY[i % SHARE_REGISTRY.length], quantity: (i % 7) * 13 + 1 }));

const imagesFor = (path: string): ShareImages => ({
  card: `https://api.skyshards.com/skyshards/share${path}.png?v=abcd1234`,
  og: `https://api.skyshards.com/skyshards/share${path}/og.png?v=abcd1234`,
});

/** A share's card + embed as the Function builds it, at its real /c/ URL. */
const embedOf = (share: ShareInput, withImages: boolean, meta: ShareMeta = META) => {
  const path = `/c/${encodeShare(share)}`;
  const card = shareCard(share, meta, { site: SITE, path });
  return { card, ...shareEmbed(card, withImages ? imagesFor(path) : null) };
};

const FIXTURES: Record<string, ShareInput> = {
  one: input(),
  five: input({ targets: targets(5), pins: [{ out: "SHARD_TIAMAT", recipe: null }] }),
  fortyFour: input({ targets: targets(44), customRates: { SHARD_GROVE: 5 } }),
  fourHundred: input({ targets: targets(400), pins: targets(300).map(({ internalId }) => ({ out: internalId, recipe: null })) }),
  normal: input({ profile: "normal", instantBuyPrices: true, settings: { crocodileLevel: 10, craftPenalty: 5000 }, customPrices: { SHARD_GROVE: 1 } }),
  inventory: input({ targets: targets(3), inventory: { owned: { SHARD_GROVE: 640 }, disabled: [], attributes: {} } }),
};

const texts = (component: Container): string => JSON.stringify(component);

describe("shareEmbed", () => {
  it("is valid, ≤ 3,000 bytes, with an OG title ≤ 70 and a description ≤ 350 bytes, for every fixture", () => {
    for (const [name, share] of Object.entries(FIXTURES)) {
      for (const withImages of [false, true]) {
        const { component, og } = embedOf(share, withImages);
        const label = `${name}${withImages ? " + images" : ""}`;
        expectDiscordValid(component, label);
        expect(utf8Bytes(serializeComponentEmbed(component)), label).toBeLessThanOrEqual(3000);
        expect(utf8Bytes(og.title), `${label}: ${og.title}`).toBeLessThanOrEqual(70);
        expect(utf8Bytes(og.description), `${label}: ${og.description}`).toBeLessThanOrEqual(OG_DESCRIPTION_MAX_BYTES);
        expect(og.twitterCard).toBe(withImages ? "summary_large_image" : "summary");
      }
    }
  });

  it("lays out a one-target card: icon and text, no picture, the notes under the line (review P1-3)", () => {
    const { component, og, card } = embedOf(FIXTURES.one, true);
    expect(component.accent_color).toBe(EMBED_ACCENT);
    expect(component.components.map((c) => c.type)).toEqual([9, 14, 1]);
    const [head, , row] = component.components;
    expect(head).toEqual({
      type: 9,
      components: [
        { type: 10, content: `## [1x Tiamat](${card.url})\n-# Ironman · Hunting Fortune 153 · Shard Levels 1/9 maxed · Kraken T5 · Craft Penalty 0.8 s` },
        { type: 10, content: "Fastest way to make it, recalculated when opened\n-# shared 16 Dec 2026" },
      ],
      accessory: { type: 11, media: { url: "https://skyshards.com/shardIcons/L6.png" }, description: "Tiamat" },
    });
    expect(row.type === 1 && row.components.map((b) => [b.label, b.url])).toEqual([
      ["Open in Calculator", card.url],
      ["Tiamat Recipes", "https://skyshards.com/recipes?out=tiamat"],
      ["Fusion Lines", "https://skyshards.com/fusion-lines?shard=tiamat"],
    ]);
    // The rendered picture stays for the Open Graph fallback.
    expect(og).toEqual({
      title: "1x Tiamat | SkyShards",
      description:
        "Ironman · Hunting Fortune 153 · Shard Levels 1/9 maxed · Kraken T5 · Craft Penalty 0.8 s. Fastest way to make it, recalculated when opened. Shared 16 Dec 2026.",
      image: imagesFor(new URL(card.url).pathname).og,
      url: card.url,
      imageWidth: 1200,
      imageHeight: 630,
      twitterCard: "summary_large_image",
    });
    expect(texts(embedOf(FIXTURES.one, false).component)).toBe(texts(component));
  });

  it("shows several targets once: the picture carries the tiles and notes, the text only the title and line", () => {
    const { component, card } = embedOf(FIXTURES.five, true);
    expect(component.components.map((c) => c.type)).toEqual([10, 12, 14, 1]);
    const [head, image] = component.components;
    expect(head).toEqual({
      type: 10,
      content: `## [${card.title}](${card.url})\n-# Ironman · Hunting Fortune 153 · Shard Levels 1/9 maxed · Kraken T5 · Craft Penalty 0.8 s\nFastest way to make them all, recalculated when opened`,
    });
    expect(card.title).toBe("5 shards: 1x Grove, 14x Mist, 27x Flash, 40x Phanpyre, 53x Cod");
    expect(image).toEqual({ type: 12, items: [{ media: { url: imagesFor(new URL(card.url).pathname).card }, description: card.title }] });
    expect(texts(component)).not.toMatch(/\*\*\d+x\*\*|pinned recipe|shared 16 Dec/);
  });

  it("lists several targets with bold quantities and the notes when there's no picture yet", () => {
    const { component, og } = embedOf(FIXTURES.five, false);
    expect(component.components.map((c) => c.type)).toEqual([9, 10, 14, 10, 14, 1]);
    expect(texts(component)).toContain("**1x** Grove, **14x** Mist, **27x** Flash, **40x**");
    expect(texts(component)).toContain("-# 1 pinned recipe · shared 16 Dec 2026");
    expect(og.image).toBe("https://skyshards.com/shardIcons/C1.png");
    expect(og.description).toMatch(/^Ironman · .+\. Makes 1x Grove, 14x Mist, .+\. 1 pinned recipe · shared 16 Dec 2026\.$/);
  });

  it("truncates 44 and 400 targets", () => {
    expect(texts(embedOf(FIXTURES.fortyFour, false).component)).toMatch(/\+ 32 more/);
    // 400 targets at its ~1,800-character /c/ URL: still valid (fixture loop above); the image URLs carry the code too, so
    // the picture goes and the list comes back.
    const big = embedOf(FIXTURES.fourHundred, true);
    expect(big.card.url.length).toBeGreaterThan(1000);
    expect(big.component.components.map((c) => c.type)).toEqual([9, 10, 14, 10, 14, 1]);
    expect(texts(big.component)).toMatch(/\+ 388 more/);
    expect(big.card.title).toMatch(/^400 shards: 1x Grove, .+ \+\d+ more$/);
    expect(big.og.description).toMatch(/300 pinned recipes/);
    // The same share stored by the API (/s/<id>): short URLs, so the title link and the picture come back.
    const stored = shareCard(FIXTURES.fourHundred, META, { site: SITE, path: "/s/Ab3dE6fG9h" });
    const { component } = shareEmbed(stored, imagesFor("/Ab3dE6fG9h"));
    expectDiscordValid(component, "400 stored");
    expect(component.components.map((c) => c.type)).toEqual([10, 12, 14, 1]);
    expect(texts(component)).toMatch(/\[400 shards: .+\]\(https:\/\/skyshards\.com\/s\/Ab3dE6fG9h\)/);
  });

  it("says Normal's prices are live, and an inventory only as a fact", () => {
    expect(texts(embedOf(FIXTURES.normal, false).component)).toContain("Cheapest way to make it, at live Bazaar prices");
    expect(texts(embedOf(FIXTURES.normal, false).component)).toContain("Normal · Crocodile level 10 · Craft Penalty 5,000 coins · Instant Buy prices");
    const inventory = texts(embedOf(FIXTURES.inventory, false).component);
    expect(inventory).toContain("uses an inventory");
    expect(inventory).not.toContain("640");
  });
  it("still fits with a 1,900-character link and long image URLs (the title then drops its link)", () => {
    const code = "1" + "A".repeat(1900 - shareCodeUrl("").length - 1);
    const path = `/c/${code}`;
    const card = shareCard(FIXTURES.five, META, { site: SITE, path });
    expect(card.url).toHaveLength(1900);
    for (const images of [null, imagesFor(path)]) {
      const { component } = shareEmbed(card, images);
      expectDiscordValid(component, images ? "long + images" : "long");
      expect(texts(component)).toContain(card.url); // the button keeps it
    }
  });

  it("escapes names", () => {
    const meta: ShareMeta = { ...META, shards: { ...META.shards, SHARD_TIAMAT: ["L6", "*Evil* [x](y) <b>", "legendary", "evil"] } };
    const { component, og } = embedOf(input({ targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }, ...targets(2)] }), false, meta);
    expectDiscordValid(component, "evil");
    expect(texts(component)).toContain("\\\\*Evil\\\\* \\\\[x\\\\](y) \\\\<b\\\\>");
    expect(og.title).toContain("*Evil* [x](y) <b>"); // OG is plain text (the page escapes HTML)
  });
});

describe("routeEmbed", () => {
  it("is valid for every route, with and without an image", () => {
    for (const route of SITE_ROUTES) {
      const input = { path: route.path, title: route.title, description: route.description, dataLine: "325 shards · 131,748 fusion recipes" };
      expectDiscordValid(routeEmbed(input), route.path);
      expectDiscordValid(routeEmbed(input, { imageUrl: `${SITE}/og-image.png` }), `${route.path} + image`);
    }
  });

  it("links the page first, then two tools", () => {
    const recipes = routeEmbed({ path: "/recipes", title: "Shard Fusion Recipes | SkyShards", description: "Every fusion recipe.", dataLine: "325 shards" });
    expect(recipes.components[0]).toEqual({
      type: 9,
      components: [
        { type: 10, content: "## [Shard Fusion Recipes](https://skyshards.com/recipes)\n-# 325 shards" },
        { type: 10, content: "Every fusion recipe." },
      ],
      accessory: { type: 11, media: { url: "https://skyshards.com/favicon/favicon.png" }, description: "SkyShards" },
    });
    const row = recipes.components.at(-1)!;
    expect(row.type === 1 && row.components.map((b) => [b.label, b.url])).toEqual([
      ["Open Recipes", "https://skyshards.com/recipes"],
      ["Calculator", "https://skyshards.com/"],
      ["Fusion Lines", "https://skyshards.com/fusion-lines"],
    ]);
    const privacy = routeEmbed({ path: "/privacy-policy", title: "Privacy Policy | SkyShards", description: "The SkyShards privacy policy." });
    const privacyRow = privacy.components.at(-1)!;
    expect(privacyRow.type === 1 && privacyRow.components.map((b) => b.label)).toEqual(["Open page", "Calculator", "Guide"]);
  });
});

describe("shardEmbed", () => {
  const tiamat = {
    name: "Tiamat",
    rarity: "legendary" as const,
    family: "Reptile Family",
    type: "Water",
    madeFrom: "Sea Serpent + Leviathan · Python + King Cobra + 6 more",
    usedIn: 14,
    url: `${SITE}/shards/tiamat`,
    iconUrl: `${SITE}/shardIcons/L6.png`,
    calculatorUrl: `${SITE}/?shard=tiamat`,
    recipesUrl: `${SITE}/recipes?out=tiamat`,
    fusionLinesUrl: `${SITE}/fusion-lines?shard=tiamat`,
  };

  it("shows name, rarity line, facts, icon and three buttons", () => {
    const component = shardEmbed(tiamat);
    expectDiscordValid(component, "tiamat");
    expect(component.components[0]).toEqual({
      type: 9,
      components: [
        { type: 10, content: "## [Tiamat](https://skyshards.com/shards/tiamat)\n-# Legendary · Reptile Family · Water" },
        { type: 10, content: "**Made from** Sea Serpent + Leviathan · Python + King Cobra + 6 more\n**Used in** 14 fusions" },
      ],
      accessory: { type: 11, media: { url: tiamat.iconUrl }, description: "Tiamat" },
    });
    const row = component.components.at(-1)!;
    expect(row.type === 1 && row.components.map((b) => b.label)).toEqual(["Calculate Tiamat", "Recipes", "Fusion Lines"]);
  });

  it("drops facts it doesn't have and stays valid when they are huge", () => {
    const bare = shardEmbed({ ...tiamat, madeFrom: undefined, usedIn: 0, family: undefined, type: undefined });
    expectDiscordValid(bare, "bare");
    expect(texts(bare)).not.toMatch(/Made from|Used in/);
    expect(texts(bare)).toContain("-# Legendary");
    expectDiscordValid(shardEmbed({ ...tiamat, madeFrom: "Grove + Mist · ".repeat(400) }), "huge");
  });
});
