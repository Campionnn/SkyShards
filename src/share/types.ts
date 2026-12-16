// Share links (docs/revamp/share-links.md §3, owner decision D12): a link carries the calculator's INPUTS only, never a
// result; the page recalculates. These are the shapes the codec, the card, the embeds, the image and the app share.
// Types only: the app, the Pages Functions (Workers runtime) and the Node renderer all import this.

import type { ShardLevelKey } from "../constants/calculator";
import type { CalculationFormData } from "../schemas";
import type { Shard } from "../types/types";
import type { Container } from "./componentEmbed";

// ─── The inputs a code carries ─────────────────────────────────────────────────────────────────────

/** The ShareInput format (`v`). Codes say it in their first character: "1" raw, "2" deflate-raw, both v1. */
export type ShareVersion = 1;

export type ShareProfile = "ironman" | "normal";

export type ShareRarity = Shard["rarity"];

export type ShareKuudraTier = CalculationFormData["kuudraTier"];

/** One thing to make: a shard by its stable internal id (display ids are renumbered by game updates), 1…100,000 of it. */
export interface ShareTarget {
  internalId: string;
  quantity: number;
}

/** The recipe a pin selects: inputs `a` + `b` (internal ids, in fusion-data's pair order) making `outputQuantity` of the shard. */
export interface SharePinRecipe {
  a: string;
  b: string;
  outputQuantity: 1 | 2;
}

/** A pinned recipe (the calculator's RecipeOverride): `recipe` null = "farm / buy it directly". */
export interface SharePin {
  out: string;
  recipe: SharePinRecipe | null;
}

/**
 * The calculator settings that differ from the form defaults (`DEFAULT_FORM`); an absent field is the default, in the
 * form's own units and ranges. The target fields (shard, quantity, materialsOnly, selectedShardKeys, shardQuantities) are
 * `ShareInput.targets` (materialsOnly is "2+ targets" since S4, so it isn't stored); the profile and the price source are
 * ShareInput fields of their own.
 */
export interface ShareSettings extends Partial<Record<ShardLevelKey, number>> {
  /** 0–10,000. */
  hunterFortune?: number;
  /** 0–10,000. */
  safariFortune?: number;
  kuudraTier?: ShareKuudraTier;
  /** Coins per hour, finite ≥ 0. Absent = not set (Infinity in the form: key costs are ignored). */
  moneyPerHour?: number;
  customKuudraTime?: boolean;
  /** Seconds per Kuudra run, ≥ 1. Absent = null in the form. */
  kuudraTimeSeconds?: number;
  noWoodenBait?: boolean;
  excludeChameleon?: boolean;
  frogBonus?: boolean;
  /** Seconds per fusion (Ironman, 2 decimals) or coins per fusion (Normal, whole), ≥ 0. Absent = the profile's default (0.8 s / 1,000 coins). */
  craftPenalty?: number;
}

/** The player's own shards. Only when the shared result used them (the dialog's toggle is off by default); never shown in a card. */
export interface ShareInventory {
  /** Owned shards: internal id → count. */
  owned: Record<string, number>;
  /** Owned shards excluded from inventory-aware runs (internal ids). */
  disabled: string[];
  /** Attribute shards already fused: internal id → fused count (not a level; see `fusedCountToTierLevel`). */
  attributes: Record<string, number>;
}

export interface ShareInput {
  v: ShareVersion;
  kind: "calc";
  /** In the player's order, 1…400 (a decoded link may hold 0 when every shard was unknown). */
  targets: ShareTarget[];
  profile: ShareProfile;
  /** The price source: Instant Buy (true) or Buy Order (false). Only Normal reads it; `shareInputFromState` writes false on Ironman. */
  instantBuyPrices: boolean;
  settings: ShareSettings;
  /** Pinned recipes in pin order, ≤ 400. */
  pins: SharePin[];
  /** Ironman base rates per hour that differ from rates.json: internal id → rate (2 decimals, ≥ 0). */
  customRates?: Record<string, number>;
  /** Bazaar price overrides for the price source in use: internal id → coins (whole, ≥ 0). */
  customPrices?: Record<string, number>;
  inventory?: ShareInventory;
  /** The first 6 hex of the sha256 of the data the link was made with (`__SHARE_DATA_VERSION__`), lowercase. */
  dataVersion: string;
  /** When the link was made: unix minutes (`Math.floor(Date.now() / 60000)`), from 2026-01-01 UTC on. */
  sharedAt: number;
}

/** Why a code didn't decode. "newer" = an unknown format character (the page says "made by a newer SkyShards; reload"). */
export type ShareDecodeError = "empty" | "too-long" | "newer" | "malformed" | "bounds";

export type ShareDecodeResult =
  | {
      ok: true;
      input: ShareInput;
      /** Registry indices this build doesn't know (a newer build's shards): their targets, pins and overlay entries were dropped. */
      unknownShards: number[];
      /** How many targets were among them (set only when > 0): a card counts them in "+N more" (shareCard's `unknownTargets`). */
      droppedTargets?: number;
      /** How many pins named one of them (set only when > 0): the shared view counts them with the pins that no longer work. */
      droppedPins?: number;
    }
  | { ok: false; reason: ShareDecodeError };

// ─── Build-time shard table (dist/share-meta.json) ─────────────────────────────────────────────────

/** One shard: [display id, name, rarity, slug]. */
export type ShareMetaShard = [displayId: string, name: string, rarity: ShareRarity, slug: string];

/** What the Pages Function and the renderer know about shards without the 3 MB fusion data. */
export interface ShareMeta {
  /** The build's data version (same 6 hex as ShareInput.dataVersion). */
  dataVersion: string;
  /** internal id → shard. */
  shards: Record<string, ShareMetaShard>;
  /**
   * The build's SHARE_REGISTRY (append-only shard numbering). A renderer bundled before a data update reads it from
   * https://skyshards.com/share-meta.json, so codes with shards added since decode in full (never drop a target).
   */
  registry?: string[];
}

// ─── The card (one model for the embed, the image and the dialog's preview) ───────────────────────

export interface CardTarget {
  internalId: string;
  displayId: string;
  name: string;
  rarity: ShareRarity;
  slug: string;
  quantity: number;
  /** "/shardIcons/<displayId>.png", site-relative (prefix it with `CardModel.siteUrl` or the renderer's asset root). */
  iconPath: string;
}

export interface CardButton {
  label: string;
  /** Absolute URL. */
  url: string;
}

export interface CardCounts {
  pins: number;
  customRates: number;
  customPrices: number;
  inventoryIncluded: boolean;
}

export interface CardModel {
  /** "Tiamat ×1"; several: "5 shards: Tiamat ×1, Python ×64 +3 more" (fits Discord's 70-byte title). */
  title: string;
  /** The settings line, like the calculator's phone summary: "Ironman · HF 153 · 3 of 9 maxed · T5 · 0.8 s". */
  settingsLine: string;
  /** Every target this build knows, in the player's order (the image shows the first few). */
  targets: CardTarget[];
  /** Targets whose shard this build doesn't know (a removed shard, a newer link): counted in "+N more", never named. */
  unknownTargets: number;
  counts: CardCounts;
  /** The counts in words, in this order when present: "2 pinned recipes", "custom rates (12)", "custom prices (3)", "uses an inventory". */
  notes: string[];
  profile: ShareProfile;
  /** "shared 16 Dec 2026" (UTC). */
  sharedDate: string;
  /** Unix minutes (ShareInput.sharedAt). */
  sharedAt: number;
  /** The link's data version (ShareInput.dataVersion). */
  dataVersion: string;
  /** The link was made with other fusion data / rates than this build's (`ShareMeta.dataVersion`): numbers are today's. */
  dataChanged: boolean;
  /** The share URL: https://skyshards.com/c/<code> or /s/<id>. */
  url: string;
  /** Origin the site-relative paths resolve against ("https://skyshards.com"). */
  siteUrl: string;
  /** Link buttons, primary first, ≤ 3: "Open calculation", "<Shard> recipes", "Fusion lines". */
  buttons: CardButton[];
}

// ─── Embeds (embed.ts) ────────────────────────────────────────────────────────────────────────────

/** The Open Graph / Twitter tags a page gets (Discord falls back to them when the component is missing or invalid). */
export interface EmbedOg {
  /** ≤ 70 bytes. */
  title: string;
  /** ≤ 350 bytes, plain text. */
  description: string;
  /** Absolute image URL. */
  image: string;
  /** Absolute canonical URL. */
  url: string;
  imageWidth?: number;
  imageHeight?: number;
  twitterCard: "summary" | "summary_large_image";
}

export interface ShareEmbed {
  /** The Discord component (serialize with `componentEmbedScriptFor`, which also validates it). */
  component: Container;
  og: EmbedOg;
}

/** Absolute URLs of the rendered card images for a share (API), when they are ready. */
export interface ShareImages {
  /** The gallery card (~480×260). */
  card: string;
  /** 1200×630. */
  og: string;
}

/** A tool page's card (src/seo builds one per SITE_ROUTES entry and index.html). */
export interface RouteEmbedInput {
  /** Router path ("/", "/recipes"). */
  path: string;
  title: string;
  description: string;
  /** One `-#` data line ("325 shards · 131,748 fusion recipes"). */
  dataLine?: string;
}

/** A shard page's card (`/shards/<slug>`), built at build time. */
export interface ShardEmbedFacts {
  name: string;
  rarity: ShareRarity;
  family?: string;
  type?: string;
  /** "Sea Serpent + Leviathan · Python + King Cobra + 6 more" (already written; escaped by the embed). */
  madeFrom?: string;
  /** How many fusions use it as an input. */
  usedIn?: number;
  /** Absolute URLs. */
  url: string;
  iconUrl: string;
  calculatorUrl: string;
  recipesUrl: string;
  fusionLinesUrl: string;
}
