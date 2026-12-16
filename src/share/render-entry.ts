// Node entry of the SkyShards share renderer (scripts/build-share-render.mjs → tmp/share-render/skyshards-render.mjs,
// synced to SkyShards-API tools/skyshards-render/), run by the API (utils/image_generator.py, the `skyshards` worker) as
// one long-lived process: `node skyshards-render.mjs --assets <dir>` (cwd = dir). No browser: the same card, embed and
// drawing modules as the site, on @napi-rs/canvas.
//
// Protocol: on start one line {"ready": true, "version": "<RENDER_VERSION>"} (or {"ready": false, "error"}); then one
// JSON request per stdin line, one reply per stdout line, in order, each echoing the request's integer "id":
//   {"kind": "ping"}                                     -> {"ok": true, "version"}
//   {"kind": "validate", "code"}                         -> {"ok": true, "canonical", "dataVersion"}
//   {"kind": "describe", "code", "url", "images"?: {card, og}}
//                                                        -> {"ok": true, "component", "og"}   (shareCard + shareEmbed)
//   {"kind": "card" | "og", "code", "url"?}              -> {"ok": true, "png": "<base64>", "ms"}
//   a bad code                                           -> {"ok": false, "invalid": "<reason>"}   (never retried)
//   a renderer failure                                   -> {"ok": false, "error": "<message>"}
//
// Assets (--assets <dir>): share-meta.json (names, rarities, display ids, the registry), fonts/, icons/<INTERNAL_ID>.png
// (keyed by internal id, so a renumbering never shows another shard's icon). Shards the bundle doesn't know yet: the
// meta is refreshed hourly from https://skyshards.com/share-meta.json, a missing icon is fetched from the site; both
// fail soft (an unknown shard counts in "+N more", a missing icon draws initials). --offline turns the network off.

import { GlobalFonts, createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { shareCard } from "./card";
import { SHARE_SITE_URL, decodeShare, encodeShare } from "./codec";
import { shareEmbed } from "./embed";
import { drawShareCard, imageTiles, shareImageSize, type ImageLike, type ShareImageKind } from "./image";
import { registryFrom } from "./meta";
import { SHARE_REGISTRY } from "./registry.generated";
import type { CardModel, ShareImages, ShareMeta } from "./types";

declare const __RENDER_VERSION__: string | undefined;
declare const __RENDER_MAIN__: boolean | undefined;

const VERSION = typeof __RENDER_VERSION__ === "string" ? __RENDER_VERSION__ : "dev";
const META_REFRESH_MS = 60 * 60 * 1000;
/** A fetch after an unknown shard, at most this often. */
const META_RETRY_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;
const ICON_CACHE = 64;
/** A missing icon is asked for again after this long. */
const ICON_MISS_TTL_MS = 60 * 60 * 1000;
const MAX_URL = 2048;

export interface RendererOptions {
  /** The bundle's folder: share-meta.json, fonts/, icons/. */
  assets: string;
  /** Where share-meta.json and icons are refreshed from (default https://skyshards.com). */
  site?: string;
  /** No network: the bundled meta and icons only. */
  offline?: boolean;
  /** For tests. */
  fetch?: typeof fetch;
  now?: () => number;
}

export type RenderReply = { ok: true; [key: string]: unknown } | { ok: false; invalid: string } | { ok: false; error: string };

export interface Renderer {
  version: string;
  handle(request: unknown): Promise<RenderReply>;
  /** Stops the hourly refresh (tests). */
  close(): void;
}

/** A share-meta.json that is safe to use (rows that don't fit are dropped), or null. */
export const parseMeta = (raw: unknown): ShareMeta | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const { dataVersion, shards, registry } = raw as Record<string, unknown>;
  if (typeof dataVersion !== "string" || typeof shards !== "object" || shards === null) return null;
  const out: ShareMeta["shards"] = {};
  for (const [internalId, row] of Object.entries(shards as Record<string, unknown>)) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every((cell) => typeof cell === "string")) continue;
    if (!["common", "uncommon", "rare", "epic", "legendary"].includes(row[2])) continue;
    out[internalId] = row as ShareMeta["shards"][string];
  }
  const meta: ShareMeta = { dataVersion, shards: out };
  if (Array.isArray(registry) && registry.every((id) => typeof id === "string")) meta.registry = registry;
  return Object.keys(out).length > 0 ? meta : null;
};

class InvalidRequest extends Error {}

const httpUrl = (value: unknown): string | undefined =>
  typeof value === "string" && value.length <= MAX_URL && /^https?:\/\/[^\s]+$/.test(value) ? value : undefined;

/** The renderer: assets loaded, fonts registered; `handle` answers one request (call them one at a time). */
export const createRenderer = async (options: RendererOptions): Promise<Renderer> => {
  const site = (options.site ?? SHARE_SITE_URL).replace(/\/+$/, "");
  const fetcher = options.offline ? null : (options.fetch ?? globalThis.fetch);
  const now = options.now ?? Date.now;

  const fontsDir = join(options.assets, "fonts");
  if (existsSync(fontsDir)) {
    for (const file of readdirSync(fontsDir)) {
      if (/^inter.*\.(woff2|ttf)$/i.test(file)) GlobalFonts.registerFromPath(join(fontsDir, file), "Inter");
      if (/^orbitron.*\.(woff2|ttf)$/i.test(file)) GlobalFonts.registerFromPath(join(fontsDir, file), "Orbitron");
    }
  }
  const bundled = parseMeta(JSON.parse(readFileSync(join(options.assets, "share-meta.json"), "utf8")));
  if (!bundled) throw new Error("share-meta.json is missing or broken");
  let meta = bundled;
  let registry = registryFrom(meta, SHARE_REGISTRY);

  // ─── share-meta.json refresh (a shard added or renumbered since the bundle was built) ───
  let lastFetch = 0;
  const timed = async (url: string): Promise<Response | null> => {
    if (!fetcher) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetcher(url, { signal: controller.signal, headers: { "user-agent": `skyshards-render/${VERSION}` } });
      return response.ok ? response : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  const refreshMeta = async (): Promise<void> => {
    if (!fetcher) return;
    lastFetch = now();
    const response = await timed(`${site}/share-meta.json`);
    const fresh = response ? parseMeta(await response.json().catch(() => null)) : null;
    if (!fresh) return;
    // Keep shards the site dropped (old links still name them), take everything it has now.
    meta = { ...fresh, shards: { ...bundled.shards, ...meta.shards, ...fresh.shards } };
    registry = registryFrom(fresh.registry && fresh.registry.length >= registry.length ? fresh : { registry: [...registry] }, SHARE_REGISTRY);
  };
  const timer = fetcher ? setInterval(() => void refreshMeta(), META_REFRESH_MS) : null;
  timer?.unref?.();
  const maybeRefresh = (unknown: number) => {
    if (unknown > 0 && fetcher && now() - lastFetch > META_RETRY_MS) void refreshMeta();
  };

  // ─── Icons: bundled by internal id, else fetched from the site by display id; an LRU of decoded images ───
  const iconsDir = join(options.assets, "icons");
  const icons = new Map<string, { image: Image | null; at: number }>();
  const internalOfDisplay = () => new Map(Object.entries(meta.shards).map(([internalId, [displayId]]) => [displayId, internalId]));
  const remember = (key: string, image: Image | null) => {
    icons.delete(key);
    icons.set(key, { image, at: now() });
    while (icons.size > ICON_CACHE) icons.delete(icons.keys().next().value!);
  };
  const loadIcon = async (path: string, internalId: string | undefined): Promise<void> => {
    const cached = icons.get(path);
    if (cached && (cached.image || now() - cached.at < ICON_MISS_TTL_MS)) {
      remember(path, cached.image);
      return;
    }
    let image: Image | null = null;
    try {
      const file = internalId ? join(iconsDir, `${internalId}.png`) : null;
      if (file && existsSync(file)) image = await loadImage(readFileSync(file));
      else if (/^\/shardIcons\/[A-Za-z0-9-]+\.png$/.test(path)) {
        const response = await timed(`${site}${path}`);
        if (response) image = await loadImage(Buffer.from(await response.arrayBuffer()));
      }
    } catch {
      image = null;
    }
    remember(path, image);
  };

  const decode = (code: unknown) => {
    if (typeof code !== "string" || !code.trim()) throw new InvalidRequest("empty");
    const result = decodeShare(code, registry);
    if (!result.ok) throw new InvalidRequest(result.reason);
    maybeRefresh(result.unknownShards.length);
    return { input: result.input, unknown: result.unknownShards.length, dropped: result.droppedTargets ?? 0, code: code.trim() };
  };
  const cardFor = (code: unknown, url: unknown): CardModel => {
    const { input, dropped, code: clean } = decode(code);
    const link = httpUrl(url);
    const path = link ? new URL(link).pathname + new URL(link).search : `/c/${clean}`;
    const origin = link ? new URL(link).origin : site;
    return shareCard(input, meta, { site: origin, path }, { unknownTargets: dropped });
  };
  const render = async (code: unknown, url: unknown, kind: ShareImageKind): Promise<Buffer> => {
    const card = cardFor(code, url);
    const shown = card.targets.length === 1 && card.unknownTargets === 0 ? card.targets : imageTiles(card).targets;
    const lookup = internalOfDisplay();
    await Promise.all(shown.map((target) => loadIcon(target.iconPath, lookup.get(target.displayId) ?? target.internalId)));
    const { width, height } = shareImageSize(kind);
    const canvas = createCanvas(width, height);
    const assets = { icon: (path: string): ImageLike | null => icons.get(path)?.image ?? null };
    drawShareCard(canvas.getContext("2d") as unknown as CanvasRenderingContext2D, card, assets, kind);
    return canvas.encode("png");
  };

  const handle = async (request: unknown): Promise<RenderReply> => {
    const req = (typeof request === "object" && request !== null ? request : {}) as Record<string, unknown>;
    const kind = typeof req.kind === "string" ? req.kind : req.ping ? "ping" : "";
    const started = performance.now();
    try {
      switch (kind) {
        case "ping":
          return { ok: true, version: VERSION };
        case "validate": {
          const { input, unknown, code } = decode(req.code);
          // Re-encoded = the one code for this share (the API dedupes on it); with shards this renderer can't name
          // yet, the code stays as given (re-encoding would drop them).
          return { ok: true, canonical: unknown > 0 ? code : encodeShare(input, registry), dataVersion: input.dataVersion };
        }
        case "describe": {
          const raw = (req.images ?? null) as Record<string, unknown> | null;
          const card = httpUrl(raw?.card);
          const og = httpUrl(raw?.og);
          const images: ShareImages | null = card && og ? { card, og } : null;
          return { ok: true, ...shareEmbed(cardFor(req.code, req.url), images), ms: Math.round(performance.now() - started) };
        }
        case "card":
        case "og": {
          const png = await render(req.code, req.url, kind);
          return { ok: true, png: png.toString("base64"), ms: Math.round(performance.now() - started) };
        }
        default:
          return { ok: false, invalid: `unknown kind ${kind || "(none)"}` };
      }
    } catch (error) {
      if (error instanceof InvalidRequest) return { ok: false, invalid: error.message };
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };

  return { version: VERSION, handle, close: () => timer && clearInterval(timer) };
};

const argValue = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** The process: the hello line, then requests one at a time, in order. */
const main = async (): Promise<void> => {
  const out = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);
  let renderer: Renderer;
  try {
    renderer = await createRenderer({ assets: argValue("--assets") ?? process.cwd(), site: argValue("--site"), offline: process.argv.includes("--offline") });
  } catch (error) {
    out({ ready: false, error: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  }
  out({ ready: true, version: renderer.version });
  let chain: Promise<void> = Promise.resolve();
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on("line", (line) => {
    if (!line.trim()) return;
    chain = chain.then(async () => {
      let id: unknown = null;
      let reply: RenderReply;
      try {
        const request = JSON.parse(line) as Record<string, unknown>;
        id = request.id ?? null;
        reply = await renderer.handle(request);
      } catch (error) {
        reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      out({ id, ...reply });
    });
  });
  lines.on("close", () => void chain.then(() => process.exit(0)));
};

if (typeof __RENDER_MAIN__ !== "undefined" && __RENDER_MAIN__) void main();
