// The share card's picture (docs/revamp/share-links.md §3): one Canvas 2D drawing of a CardModel, for Discord (the API's
// renderer: render-entry.ts on @napi-rs/canvas) and for the Share dialog's live preview (a <canvas> in the page). It never
// reads the DOM, so it looks the same everywhere. Content comes from the link's inputs only (D12): the targets with icons,
// quantities and rarity-coloured names, the settings line, the notes and the date; never a result.
//
// Two sizes: the gallery card, 480×260 drawn at 1× (Discord shows a gallery image at its pixel size, so text stays
// ≥ 11 px), and the Open Graph card, 1200×630 (a 600×315 layout at 2×). Calm, like the site's kit: slate surfaces, one
// neutral chip, colour only where it means something (rarity) plus the brand wordmark's gradient (corrections #3, D2).
// Colours are the design tokens (src/index.css @theme) as sRGB hex, since a canvas can't read CSS variables;
// image.test.ts fails if they drift from index.css.

import type { CardModel, CardTarget } from "./types";

/** Design tokens as hex (oklch → sRGB; translucent ones as #rrggbbaa, drawn over surfacePanel like the page draws them). */
export const IMAGE_TOKENS = {
  surfacePanel: "#0f172b",
  surfaceCard: "#1d293d8c",
  surfaceControl: "#31415873",
  line: "#31415899",
  lineStrong: "#45556c8c",
  fg: "#f8fafc",
  fgBody: "#e2e8f0",
  fgMuted: "#90a1b9",
  fgMeta: "#889ab3",
  rarityCommon: "#f1f5f9",
  rarityUncommon: "#74ea69",
  rarityRare: "#6fa2ff",
  rarityEpic: "#e977ed",
  rarityLegendary: "#f9ad26",
} as const;

/** The wordmark's gradient (Navigation.tsx: from-blue-400 via-purple-400 to-emerald-400), Tailwind's palette as hex. */
export const WORDMARK_GRADIENT = ["#51a2ff", "#c27aff", "#00d492"] as const;

export const IMAGE_FONT = `Inter, "Segoe UI", system-ui, sans-serif`;
/** Orbitron 900, the site's wordmark face (public/fonts, OFL), only for "SkyShards". */
export const WORDMARK_FONT = `Orbitron, ${IMAGE_FONT}`;

export type ShareImageKind = "card" | "og";

/** Pixel sizes of the two images. */
export const CARD_SIZE = { width: 480, height: 260 } as const;
export const OG_SIZE = { width: 1200, height: 630 } as const;

/** Layout size in px, canvas px per layout px, and the type/spacing step (the OG layout is a little larger). */
const LAYOUTS = {
  card: { w: 480, h: 260, scale: 1, k: 1, pad: 20 },
  og: { w: 600, h: 315, scale: 2, k: 1.2, pad: 28 },
} as const;

/** The pixel size of an image kind. */
export const shareImageSize = (kind: ShareImageKind): { width: number; height: number } => (kind === "og" ? OG_SIZE : CARD_SIZE);

/** Most target tiles a card shows; past that the last slot says "+N more". */
export const IMAGE_MAX_TILES = 6;

/**
 * Anything the context's drawImage accepts that has a size: an HTMLImageElement in the browser, an @napi-rs/canvas Image
 * on the server (structurally typed, as the two aren't the same type).
 */
export interface ImageLike {
  readonly width: number;
  readonly height: number;
}

export interface ShareCardAssets {
  /** The image at a site-relative path ("/shardIcons/L6.png"); null or undefined draws the shard's initials. */
  icon(path: string): ImageLike | null | undefined;
}

/** The tiles a card shows: up to 6 targets, or 5 and a "+N more" slot (unknown shards count in N). */
export const imageTiles = (card: Pick<CardModel, "targets" | "unknownTargets">): { targets: CardTarget[]; more: number } => {
  const total = card.targets.length + card.unknownTargets;
  if (total <= IMAGE_MAX_TILES) return { targets: card.targets, more: card.unknownTargets };
  const shown = card.targets.slice(0, IMAGE_MAX_TILES - 1);
  return { targets: shown, more: total - shown.length };
};

const RARITY_COLOUR: Record<CardTarget["rarity"], string> = {
  common: IMAGE_TOKENS.rarityCommon,
  uncommon: IMAGE_TOKENS.rarityUncommon,
  rare: IMAGE_TOKENS.rarityRare,
  epic: IMAGE_TOKENS.rarityEpic,
  legendary: IMAGE_TOKENS.rarityLegendary,
};

// ─── Colour (the wordmark's gradient is interpolated in Oklab, as Tailwind's gradients are) ──────

type Rgb = [number, number, number];
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

const rgbToOklab = ([r, g, b]: Rgb): Rgb => {
  const [lr, lg, lb] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const oklabToHex = ([L, a, b]: Rgb): string => {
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

/** `stops` colours evenly spread over `count` stops, interpolated in Oklab. */
export const oklabStops = (colours: readonly string[], count: number): string[] => {
  const labs = colours.map((hex) => rgbToOklab(hexToRgb(hex)));
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * (labs.length - 1);
    const j = Math.min(labs.length - 2, Math.floor(t));
    const f = t - j;
    return oklabToHex([0, 1, 2].map((c) => labs[j][c] + (labs[j + 1][c] - labs[j][c]) * f) as Rgb);
  });
};

const WORDMARK_STOPS = oklabStops(WORDMARK_GRADIENT, 9);

/** "#rrggbbaa" → "rgba(r, g, b, a)" (every canvas parses that); "#rrggbb" stays. */
const paint = (hex: string): string => {
  if (hex.length !== 9) return hex;
  const [r, g, b, a] = [1, 3, 5, 7].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
};

// ─── Text ─────────────────────────────────────────────────────────────────────────────────────────

type Weight = 400 | 500 | 600 | 700 | 900;
const font = (size: number, weight: Weight, family = IMAGE_FONT) => `${weight} ${Math.round(size * 10) / 10}px ${family}`;

type Measure = (text: string, f: string) => number;

const measurer =
  (ctx: CanvasRenderingContext2D): Measure =>
  (text, f) => {
    ctx.font = f;
    return ctx.measureText(text).width;
  };

/** Truncated with an ellipsis to fit `max` px. */
const fit = (text: string, max: number, f: string, measure: Measure): string => {
  if (measure(text, f) <= max) return text;
  let s = text;
  while (s.length > 1 && measure(`${s}…`, f) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
};

/** Word-wrapped into at most `lines` lines of `max` px; the last line is truncated. Breaks after " · " first. */
const wrap = (text: string, max: number, f: string, measure: Measure, lines: number): string[] => {
  const words = text.split(" ");
  const out: string[] = [];
  let i = 0;
  while (i < words.length && out.length < lines) {
    let line = words[i++];
    while (i < words.length && measure(`${line} ${words[i]}`, f) <= max) line += ` ${words[i++]}`;
    if (out.length === lines - 1 && i < words.length) line += ` ${words.slice(i).join(" ")}`;
    out.push(fit(line.replace(/ ·$/, ""), max, f, measure));
  }
  return out;
};

const text = (ctx: CanvasRenderingContext2D, value: string, x: number, y: number, f: string, colour: string, align: CanvasTextAlign = "left") => {
  ctx.font = f;
  ctx.fillStyle = paint(colour);
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(value, x, y);
};

/** 64 → "64", 1,250 → "1,250", 12,500 → "12.5K", 100,000 → "100K". */
const compactQuantity = (n: number): string =>
  n < 10_000 ? n.toLocaleString("en-US") : `${(Math.round(n / 100) / 10).toLocaleString("en-US")}K`.replace(/\.0K$/, "K");

// ─── Shapes ───────────────────────────────────────────────────────────────────────────────────────

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | null, stroke: string | null) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = paint(fill);
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = paint(stroke);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
};

/** An icon contained (aspect kept) and centred in a square box; the name's initials on a control fill when it's missing. */
const drawIcon = (ctx: CanvasRenderingContext2D, img: ImageLike | null | undefined, name: string, x: number, y: number, box: number) => {
  if (!img || !(img.width > 0) || !(img.height > 0)) {
    roundRect(ctx, x, y, box, box, box * 0.2, IMAGE_TOKENS.surfaceControl, null);
    const initials = name
      .split(/\s+/)
      .map((word) => word.charAt(0))
      .join("")
      .slice(0, 2)
      .toUpperCase();
    text(ctx, initials, x + box / 2, y + box / 2, font(Math.max(11, box * 0.34), 600), IMAGE_TOKENS.fgMuted, "center");
    return;
  }
  const scale = Math.min(box / img.width, box / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img as unknown as CanvasImageSource, x + (box - w) / 2, y + (box - h) / 2, w, h);
  ctx.restore();
};

/** "SkyShards" in Orbitron 900 with the brand gradient; returns its width. */
const drawWordmark = (ctx: CanvasRenderingContext2D, x: number, cy: number, size: number): number => {
  const f = font(size, 900, WORDMARK_FONT);
  ctx.font = f;
  const width = ctx.measureText("SkyShards").width;
  const gradient = ctx.createLinearGradient(x, 0, x + width, 0);
  WORDMARK_STOPS.forEach((colour, i) => gradient.addColorStop(i / (WORDMARK_STOPS.length - 1), colour));
  ctx.fillStyle = gradient;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("SkyShards", x, cy);
  return width;
};

/** The neutral profile chip ("Ironman", "Normal"), ending at `right`. */
const drawChip = (ctx: CanvasRenderingContext2D, label: string, right: number, cy: number, k: number) => {
  const f = font(11 * k, 600);
  ctx.font = f;
  const w = ctx.measureText(label).width + 16 * k;
  const h = 20 * k;
  roundRect(ctx, right - w + 0.5, cy - h / 2 + 0.5, w - 1, h - 1, 6 * k, IMAGE_TOKENS.surfaceControl, IMAGE_TOKENS.line);
  text(ctx, label, right - w / 2, cy, f, IMAGE_TOKENS.fgBody, "center");
};

// ─── The card ─────────────────────────────────────────────────────────────────────────────────────

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One target: big icon, name in its rarity colour, "×1 · Legendary", the settings on up to two lines. */
const drawSingle = (ctx: CanvasRenderingContext2D, target: CardTarget, summary: string, assets: ShareCardAssets, body: Box, k: number, measure: Measure) => {
  const size = Math.min(body.h, 96 * k);
  const top = body.y + (body.h - size) / 2;
  roundRect(ctx, body.x + 0.5, top + 0.5, size - 1, size - 1, 12 * k, IMAGE_TOKENS.surfaceCard, IMAGE_TOKENS.line);
  drawIcon(ctx, assets.icon(target.iconPath), target.name, body.x + size * 0.15, top + size * 0.15, size * 0.7);

  const x = body.x + size + 18 * k;
  const width = body.x + body.w - x;
  const settingsFont = font(12 * k, 400);
  const lines = wrap(summary, width, settingsFont, measure, 2);
  const blockH = 30 * k + 24 * k + lines.length * 17 * k;
  let y = body.y + (body.h - blockH) / 2;
  text(ctx, fit(target.name, width, font(22 * k, 600), measure), x, y + 15 * k, font(22 * k, 600), RARITY_COLOUR[target.rarity]);
  y += 30 * k;
  const quantity = `×${target.quantity.toLocaleString("en-US")}`;
  const quantityFont = font(15 * k, 600);
  text(ctx, quantity, x, y + 12 * k, quantityFont, IMAGE_TOKENS.fg);
  const rarity = target.rarity.charAt(0).toUpperCase() + target.rarity.slice(1);
  text(ctx, ` · ${rarity}`, x + measure(quantity, quantityFont), y + 12 * k, font(13 * k, 400), IMAGE_TOKENS.fgMeta);
  y += 24 * k;
  lines.forEach((line, i) => text(ctx, line, x, y + 8.5 * k + i * 17 * k, settingsFont, IMAGE_TOKENS.fgMuted));
};

/** Several targets: "5 shards", the settings line, then a row of tiles (icon, quantity badge, name). */
const drawSeveral = (ctx: CanvasRenderingContext2D, card: CardModel, summary: string, assets: ShareCardAssets, body: Box, k: number, measure: Measure) => {
  const total = card.targets.length + card.unknownTargets;
  text(ctx, `${total.toLocaleString("en-US")} ${total === 1 ? "shard" : "shards"}`, body.x, body.y + 11 * k, font(17 * k, 600), IMAGE_TOKENS.fg);
  const settingsFont = font(12 * k, 400);
  text(ctx, fit(summary, body.w, settingsFont, measure), body.x, body.y + 32 * k, settingsFont, IMAGE_TOKENS.fgMuted);

  const { targets, more } = imageTiles(card);
  const gap = 8 * k;
  const tileW = (body.w - gap * (IMAGE_MAX_TILES - 1)) / IMAGE_MAX_TILES;
  const tileTop = body.y + 52 * k;
  const tileH = body.y + body.h - tileTop;
  // Names take up to two lines ("Sea / Serpent") at the tile's foot; the icon is centred above them.
  const lineH = 13 * k;
  const nameArea = lineH * 2 + 8 * k;
  const iconBox = Math.min(44 * k, tileW - 20 * k, tileH - nameArea - 14 * k);
  const nameFont = font(11 * k, 500);
  const badgeFont = font(11 * k, 600);

  targets.forEach((target, i) => {
    const x = body.x + i * (tileW + gap);
    roundRect(ctx, x + 0.5, tileTop + 0.5, tileW - 1, tileH - 1, 8 * k, IMAGE_TOKENS.surfaceCard, IMAGE_TOKENS.line);
    const iconX = x + (tileW - iconBox) / 2;
    const iconY = tileTop + (tileH - nameArea - iconBox) / 2 + 2 * k;
    drawIcon(ctx, assets.icon(target.iconPath), target.name, iconX, iconY, iconBox);
    // The quantity badge sits on the icon's lower right corner, inside the tile.
    const badge = `×${compactQuantity(target.quantity)}`;
    const badgeW = measure(badge, badgeFont) + 10 * k;
    const badgeH = 16 * k;
    const badgeX = Math.min(x + tileW - 4 * k - badgeW, iconX + iconBox - badgeW / 2);
    const badgeY = iconY + iconBox - badgeH * 0.6;
    roundRect(ctx, badgeX + 0.5, badgeY + 0.5, badgeW - 1, badgeH - 1, badgeH / 2, IMAGE_TOKENS.surfacePanel, IMAGE_TOKENS.lineStrong);
    text(ctx, badge, badgeX + badgeW / 2, badgeY + badgeH / 2, badgeFont, IMAGE_TOKENS.fg, "center");
    const lines = wrap(target.name, tileW - 8 * k, nameFont, measure, 2);
    const nameTop = tileTop + tileH - 6 * k - nameArea / 2 - (lines.length * lineH) / 2 + lineH / 2;
    lines.forEach((line, j) => text(ctx, line, x + tileW / 2, nameTop + j * lineH, nameFont, RARITY_COLOUR[target.rarity], "center"));
  });

  if (more > 0) {
    const x = body.x + targets.length * (tileW + gap);
    roundRect(ctx, x + 0.5, tileTop + 0.5, tileW - 1, tileH - 1, 8 * k, null, IMAGE_TOKENS.line);
    const cy = tileTop + tileH / 2;
    text(ctx, `+${more.toLocaleString("en-US")}`, x + tileW / 2, cy - 8 * k, font(18 * k, 600), IMAGE_TOKENS.fgBody, "center");
    text(ctx, "more", x + tileW / 2, cy + 12 * k, font(11 * k, 400), IMAGE_TOKENS.fgMeta, "center");
  }
};

/**
 * Draws `card` onto a context the size of `kind` (CARD_SIZE or OG_SIZE pixels): the wordmark and the profile chip, the
 * targets (one big, or up to six tiles), the settings line, a rule, the notes and the date. Draws the same thing in a
 * browser canvas and in @napi-rs/canvas; `assets.icon` supplies the shard icons (missing ones draw initials).
 */
export const drawShareCard = (ctx: CanvasRenderingContext2D, card: CardModel, assets: ShareCardAssets, kind: ShareImageKind): void => {
  const L = LAYOUTS[kind];
  const k = L.k;
  const measure = measurer(ctx);
  ctx.save();
  ctx.setTransform(L.scale, 0, 0, L.scale, 0, 0);
  ctx.fillStyle = IMAGE_TOKENS.surfacePanel;
  ctx.fillRect(0, 0, L.w, L.h);

  const profile = card.profile === "normal" ? "Normal" : "Ironman";
  const barMid = L.pad + 10 * k;
  drawWordmark(ctx, L.pad, barMid, 17 * k);
  drawChip(ctx, profile, L.w - L.pad, barMid, k);

  // Footer: a rule, the notes on the left, the date on the right.
  const footMid = L.h - L.pad - 6 * k;
  const ruleY = Math.round(footMid - 16 * k);
  ctx.fillStyle = paint(IMAGE_TOKENS.line);
  ctx.fillRect(L.pad, ruleY, L.w - L.pad * 2, 1);
  const metaFont = font(11 * k, 400);
  const dateW = measure(card.sharedDate, metaFont);
  text(ctx, card.sharedDate, L.w - L.pad, footMid, metaFont, IMAGE_TOKENS.fgMeta, "right");
  if (card.notes.length > 0)
    text(ctx, fit(card.notes.join(" · "), L.w - L.pad * 2 - dateW - 16 * k, metaFont, measure), L.pad, footMid, metaFont, IMAGE_TOKENS.fgMeta);

  const top = L.pad + 20 * k + 16 * k;
  const body: Box = { x: L.pad, y: top, w: L.w - L.pad * 2, h: ruleY - 14 * k - top };
  // The chip already says the profile: the settings line drops its "Ironman · ".
  const summary = card.settingsLine.startsWith(`${profile} · `) ? card.settingsLine.slice(profile.length + 3) : card.settingsLine;
  if (card.targets.length === 1 && card.unknownTargets === 0) drawSingle(ctx, card.targets[0], summary, assets, body, k, measure);
  else drawSeveral(ctx, card, summary, assets, body, k, measure);
  ctx.restore();
};
