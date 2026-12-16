// The share card's picture, drawn with @napi-rs/canvas as the API's renderer draws it: tokens match index.css, the tiles,
// sizes, non-blank output, determinism. Set SHARE_SAMPLES_DIR to also write the sample PNGs (research/share/render/).
import { GlobalFonts, createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadFusionJson } from "../test/fixtures";
import { shareCard } from "./card";
import {
  CARD_SIZE,
  IMAGE_TOKENS,
  OG_SIZE,
  WORDMARK_GRADIENT,
  drawShareCard,
  imageHasFooter,
  imageTiles,
  oklabStops,
  shareImageSize,
  type ShareImageKind,
} from "./image";
import { buildShareMeta } from "./meta";
import { SHARE_REGISTRY } from "./registry.generated";
import type { CardModel, ShareInput } from "./types";

// ─── Tokens: index.css @theme (and Tailwind's palette) → sRGB hex, as src/__tests__/tokens.test.ts resolves them ───

type Lab = [number, number, number];
const declarations = (css: string): Map<string, string> => {
  const vars = new Map<string, string>();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) vars.set(m[1], m[2].trim());
  return vars;
};
const tailwind = declarations(readFileSync("node_modules/tailwindcss/theme.css", "utf8"));
const themeBody = /@theme\s*\{([\s\S]*?)\n\}/.exec(readFileSync("src/index.css", "utf8"))?.[1] ?? "";
const theme = declarations(themeBody);
const lookup = (name: string) => theme.get(name) ?? tailwind.get(name);

const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const labToHex = ([L, a, b]: Lab): string => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((v) =>
      Math.round(clamp01(toGamma(clamp01(v))) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

/** A token as #rrggbb, or #rrggbbaa when translucent: oklch(), var(), and color-mix(in oklab, X p%, transparent). */
const resolve = (value: string, depth = 0): { lab: Lab; a: number } => {
  const v = value.trim();
  if (depth > 10) throw new Error(`cycle at ${v}`);
  const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(v);
  if (ref) return resolve(lookup(ref[1]) ?? `unknown ${ref[1]}`, depth + 1);
  const oklch = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(v);
  if (oklch) {
    const h = (parseFloat(oklch[3]) * Math.PI) / 180;
    return { lab: [parseFloat(oklch[1]) / 100, parseFloat(oklch[2]) * Math.cos(h), parseFloat(oklch[2]) * Math.sin(h)], a: 1 };
  }
  const mix = /^color-mix\(\s*in oklab,\s*(.+?)\s+([\d.]+)%,\s*transparent\s*\)$/.exec(v);
  if (mix) return { ...resolve(mix[1], depth + 1), a: parseFloat(mix[2]) / 100 };
  throw new Error(`cannot resolve "${v}"`);
};
const tokenHex = (name: string): string => {
  const c = resolve(`var(${name})`);
  return (
    labToHex(c.lab) +
    (c.a < 1
      ? Math.round(c.a * 255)
          .toString(16)
          .padStart(2, "0")
      : "")
  );
};

describe("image tokens", () => {
  it("are index.css's @theme colours", () => {
    const cssName = (key: string) => `--color-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
    for (const [key, hex] of Object.entries(IMAGE_TOKENS)) expect(tokenHex(cssName(key)), key).toBe(hex);
  });

  it("draw the wordmark with the header's gradient", () => {
    expect(readFileSync("src/components/layout/Navigation.tsx", "utf8")).toContain("from-blue-400 via-purple-400 to-emerald-400");
    expect(WORDMARK_GRADIENT).toEqual(["--color-blue-400", "--color-purple-400", "--color-emerald-400"].map(tokenHex));
    const stops = oklabStops(WORDMARK_GRADIENT, 9);
    expect([stops[0], stops[4], stops[8]]).toEqual([...WORDMARK_GRADIENT]);
  });
});

// ─── Drawing ──────────────────────────────────────────────────────────────────────────────────────

const META = buildShareMeta(loadFusionJson(), "a1b2c3");
const SHARED_AT = Date.UTC(2026, 11, 16, 16, 0) / 60_000;
const icons = new Map<string, Image>();

const input = (overrides: Partial<ShareInput> = {}): ShareInput => ({
  v: 1,
  kind: "calc",
  targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
  profile: "ironman",
  instantBuyPrices: false,
  settings: { hunterFortune: 153, tiamatLevel: 10, pythonLevel: 10, seaSerpentLevel: 10, kuudraTier: "t5" },
  pins: [],
  dataVersion: "a1b2c3",
  sharedAt: SHARED_AT,
  ...overrides,
});

const FIVE = (
  [
    ["SHARD_TIAMAT", 64],
    ["SHARD_PYTHON", 2],
    ["SHARD_SEA_SERPENT", 5],
    ["SHARD_LEVIATHAN", 1],
    ["SHARD_KING_COBRA", 24],
  ] as const
).map(([internalId, quantity]) => ({ internalId, quantity }));

const SAMPLES: Record<string, ShareInput> = {
  "1": input(),
  "5": input({
    targets: FIVE,
    pins: [
      { out: "SHARD_TIAMAT", recipe: null },
      { out: "SHARD_PYTHON", recipe: null },
    ],
    customRates: { SHARD_GROVE: 3 },
  }),
  "44": input({
    profile: "normal",
    instantBuyPrices: true,
    settings: { crocodileLevel: 10 },
    targets: SHARE_REGISTRY.slice(100, 144).map((internalId, i) => ({ internalId, quantity: [1, 64, 12_500, 3, 100_000][i % 5] })),
    inventory: { owned: { SHARD_GROVE: 640 }, disabled: [], attributes: {} },
  }),
};

const cardOf = (share: ShareInput): CardModel => shareCard(share, META, { site: "https://skyshards.com", path: "/c/1abc" });

const render = (card: CardModel, kind: ShareImageKind, withIcons = true): { png: Buffer; pixels: Uint8ClampedArray } => {
  const { width, height } = shareImageSize(kind);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  drawShareCard(ctx as unknown as CanvasRenderingContext2D, card, { icon: (path) => (withIcons ? (icons.get(path) ?? null) : null) }, kind);
  return { png: canvas.toBuffer("image/png"), pixels: ctx.getImageData(0, 0, width, height).data };
};

/** Distinct colours in a sample of pixels (a blank or one-colour image has 1). */
const colours = (pixels: Uint8ClampedArray): number => {
  const seen = new Set<number>();
  for (let i = 0; i < pixels.length; i += 4 * 7) seen.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
  return seen.size;
};

const hasColour = (pixels: Uint8ClampedArray, hex: string, tolerance = 8): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let i = 0; i < pixels.length; i += 4) {
    if (Math.abs(pixels[i] - r) <= tolerance && Math.abs(pixels[i + 1] - g) <= tolerance && Math.abs(pixels[i + 2] - b) <= tolerance) return true;
  }
  return false;
};

describe("drawShareCard", () => {
  beforeAll(async () => {
    GlobalFonts.registerFromPath("public/fonts/inter-latin.woff2", "Inter");
    GlobalFonts.registerFromPath("public/fonts/orbitron-latin.woff2", "Orbitron");
    for (const [displayId] of Object.values(META.shards))
      icons.set(`/shardIcons/${displayId}.png`, await loadImage(readFileSync(`public/shardIcons/${displayId}.png`)));
  });

  it("draws at 2×: the gallery card 960×520 (a 480×260 layout) with the notes footer, the OG card 1200×630 without", () => {
    expect(CARD_SIZE).toEqual({ width: 960, height: 520 });
    expect(OG_SIZE).toEqual({ width: 1200, height: 630 });
    expect([imageHasFooter("card"), imageHasFooter("og")]).toEqual([true, false]);
  });

  it("shows up to six tiles, the last one '+N more' past that", () => {
    expect(imageTiles(cardOf(SAMPLES["5"]))).toMatchObject({ more: 0 });
    expect(imageTiles(cardOf(SAMPLES["5"])).targets).toHaveLength(5);
    const many = imageTiles(cardOf(SAMPLES["44"]));
    expect(many.targets).toHaveLength(5);
    expect(many.more).toBe(39);
    const six = imageTiles(cardOf(input({ targets: SAMPLES["44"].targets.slice(0, 6) })));
    expect([six.targets.length, six.more]).toEqual([6, 0]);
    expect(imageTiles({ targets: cardOf(SAMPLES["5"]).targets.slice(0, 2), unknownTargets: 3 })).toMatchObject({ more: 3 });
  });

  it("renders every sample at its size, non-blank, in the rarity colours, the same bytes every time", () => {
    const outDir = process.env.SHARE_SAMPLES_DIR;
    if (outDir) mkdirSync(outDir, { recursive: true });
    for (const [name, share] of Object.entries(SAMPLES)) {
      for (const kind of ["card", "og"] as const) {
        const card = cardOf(share);
        const first = render(card, kind);
        const size = kind === "og" ? OG_SIZE : CARD_SIZE;
        const png = first.png;
        expect([png.readUInt32BE(16), png.readUInt32BE(20)], `${kind}-${name}`).toEqual([size.width, size.height]);
        expect(colours(first.pixels), `${kind}-${name}`).toBeGreaterThan(200);
        expect(hasColour(first.pixels, IMAGE_TOKENS.surfacePanel), `${kind}-${name}: background`).toBe(true);
        // Tiamat's name in legendary gold; the 44-target sample starts with uncommon shards.
        const rarity = name === "44" ? IMAGE_TOKENS.rarityUncommon : IMAGE_TOKENS.rarityLegendary;
        expect(hasColour(first.pixels, rarity, 24), `${kind}-${name}: rarity`).toBe(true);
        expect(render(card, kind).png.equals(png), `${kind}-${name}: deterministic`).toBe(true);
        if (outDir) writeFileSync(join(outDir, `${kind}-${name}.png`), png);
      }
    }
  });

  it("draws initials for missing icons and survives a card with no known shard", () => {
    const noIcons = render(cardOf(SAMPLES["5"]), "card", false);
    expect(colours(noIcons.pixels)).toBeGreaterThan(50);
    const unknown = cardOf(input({ targets: [{ internalId: "SHARD_GONE", quantity: 1 }] }));
    expect(colours(render(unknown, "card").pixels)).toBeGreaterThan(20);
    const long = cardOf(
      input({
        settings: { ...SAMPLES["1"].settings, craftPenalty: 123456.78 },
        pins: Array.from({ length: 400 }, () => ({ out: "SHARD_TIAMAT", recipe: null })),
      }),
    );
    expect(colours(render(long, "og").pixels)).toBeGreaterThan(200);
  });
});
