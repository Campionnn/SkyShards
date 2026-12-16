// The share code (docs/revamp/share-links.md §3.1, D12): a calculation's inputs in a few dozen URL-safe characters.
//
//   code = <format char> + base64url(bytes), no padding: "1" = v1 raw, "2" = v1 deflate-raw (only when shorter).
//   bytes = dataVersion (3) · sharedAt (minutes since 2026-01-01 UTC) · mask · targets · settings · pins · overlays,
//   LEB128 varints throughout, shards as SHARE_REGISTRY indices. The mask's presence bits make a default setting cost
//   nothing (a true flag costs only its bit); a newer build that adds a field takes the next bit, which older builds read as
//   "newer".
//
// Synchronous (the Copy click writes the clipboard inside the user gesture), total (decodeShare never throws, whatever it
// is given) and bounded (decode rejects anything beyond the form's ranges and 400 entries per list, and inflates at most
// 64 KiB). Pure: the app, the Pages Function (Workers) and the Node renderer all run it.
//
// THE BYTE LAYOUT IS FROZEN: every link ever posted depends on it. Add fields only behind new mask bits; the goldens in
// codec.test.ts must never change for an existing input.

import { Inflate, deflateRaw } from "pako";
import { MAX_LINK_QUANTITY } from "../features/links/shardLinks";
import type { ShardLevelKey } from "../constants/calculator";
import { SHARE_REGISTRY } from "./registry.generated";
import type { ShareDecodeError, ShareDecodeResult, ShareInput, ShareInventory, ShareKuudraTier, SharePin, ShareSettings, ShareTarget } from "./types";

export const SHARE_FORMAT_RAW = "1";
export const SHARE_FORMAT_DEFLATE = "2";

export const SHARE_MAX_TARGETS = 400;
export const SHARE_MAX_PINS = 400;
/** Per overlay list: custom rates, custom prices, owned shards, disabled shards, attributes. */
export const SHARE_MAX_ENTRIES = 400;
/** A target's quantity: 1…100,000, the same bound as every other calculator link. */
export const SHARE_MAX_QUANTITY = MAX_LINK_QUANTITY;
/** The longest code decodeShare reads (a code with every list full is ~21k characters; the API takes ≤ 16 KiB). */
export const SHARE_MAX_CODE_LENGTH = 32_768;
/** Inflated bytes are capped here (a deflate bomb stops after 64 KiB of output). */
const MAX_RAW_BYTES = 65_536;
/** Indices above this aren't a shard even in a much newer build: junk. */
const MAX_SHARD_INDEX = 1 << 20;

/** sharedAt is stored as minutes since 2026-01-01 00:00 UTC (no link predates the feature). */
export const SHARE_EPOCH_MINUTES = Date.UTC(2026, 0, 1) / 60_000;

/** The nine levels in code order: the nibble order of the levels block. Frozen (never LEVELED_SHARDS' display order; a test keeps the sets equal). */
export const SHARE_LEVEL_KEYS = [
  "newtLevel",
  "salamanderLevel",
  "lizardKingLevel",
  "leviathanLevel",
  "pythonLevel",
  "kingCobraLevel",
  "seaSerpentLevel",
  "tiamatLevel",
  "crocodileLevel",
] as const satisfies readonly ShardLevelKey[];

/** Kuudra tiers by their number in codes. Frozen (a test keeps it equal to KUUDRA_TIERS). */
export const SHARE_KUUDRA_TIERS = ["none", "t1", "t2", "t3", "t4", "t5"] as const satisfies readonly ShareKuudraTier[];

/** The craft penalty a profile starts with (`defaultCraftPenalty` in settings/values.ts; a test keeps them equal). */
export const shareDefaultCraftPenalty = (ironman: boolean): number => (ironman ? 0.8 : 1000);

// Mask bits, most common first so a typical mask fits one byte. Values follow in this order.
const BIT = {
  normal: 1 << 0,
  instantBuy: 1 << 1,
  hunterFortune: 1 << 2,
  levels: 1 << 3,
  kuudraTier: 1 << 4,
  safariFortune: 1 << 5,
  pins: 1 << 6,
  craftPenalty: 1 << 7,
  excludeChameleon: 1 << 8,
  noWoodenBait: 1 << 9,
  frogBonus: 1 << 10,
  moneyPerHour: 1 << 11,
  customKuudraTime: 1 << 12,
  kuudraTimeSeconds: 1 << 13,
  customRates: 1 << 14,
  customPrices: 1 << 15,
  inventory: 1 << 16,
} as const;
const KNOWN_BITS = (1 << 17) - 1;

/** A number field: stored as round(value × scale) − min × scale, valid from `min` to `max` in the field's own units. */
interface NumberSpec {
  scale: number;
  min: number;
  max: number;
}
const FORTUNE: NumberSpec = { scale: 10, min: 0, max: 10_000 };
const MONEY: NumberSpec = { scale: 1, min: 0, max: 1e12 };
const KUUDRA_TIME: NumberSpec = { scale: 10, min: 1, max: 1e6 };
const CRAFT_SECONDS: NumberSpec = { scale: 100, min: 0, max: 1e6 };
const CRAFT_COINS: NumberSpec = { scale: 1, min: 0, max: 1e12 };
const RATE: NumberSpec = { scale: 100, min: 0, max: 1e7 };
const PRICE: NumberSpec = { scale: 10, min: 0, max: 1e12 };
const COUNT: NumberSpec = { scale: 1, min: 0, max: 1e9 };
const FUSED: NumberSpec = { scale: 1, min: 0, max: 1e6 };
const SHARED_AT_MAX = 2 ** 32;

const FORTUNE_KEYS = ["hunterFortune", "safariFortune"] as const;
const FLAG_KEYS = ["excludeChameleon", "noWoodenBait", "frogBonus", "customKuudraTime"] as const;

// ─── Registry ─────────────────────────────────────────────────────────────────────────────────────

/** A shard's number in codes, or undefined when the registry doesn't have it. */
type IndexOf = (internalId: string) => number | undefined;

const indexers = new WeakMap<readonly string[], IndexOf>();
/** The lookup for a registry (SHARE_REGISTRY, or a newer one a renderer fetched: share-meta.json's `registry`). */
const indexer = (registry: readonly string[]): IndexOf => {
  let lookup = indexers.get(registry);
  if (!lookup) {
    const index = new Map(registry.map((id, i) => [id, i]));
    lookup = (internalId) => index.get(internalId);
    indexers.set(registry, lookup);
  }
  return lookup;
};

// ─── base64url ────────────────────────────────────────────────────────────────────────────────────

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const DECODE_TABLE = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) DECODE_TABLE[ALPHABET.charCodeAt(i)] = i;

const toBase64Url = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6));
    for (let c = 0; c < chars; c++) out += ALPHABET[(n >> (18 - 6 * c)) & 63];
  }
  return out;
};

/** Null on a character outside base64url, a dangling character, or non-zero padding bits (one string per byte sequence). */
const fromBase64Url = (text: string): Uint8Array | null => {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 6) / 8));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const value = code < 128 ? DECODE_TABLE[code] : -1;
    if (value < 0) return null;
    buffer = ((buffer << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 0xff;
    }
  }
  return (buffer & ((1 << bits) - 1)) === 0 ? out : null;
};

// ─── Bytes ────────────────────────────────────────────────────────────────────────────────────────

class ShareCodeError extends Error {
  reason: ShareDecodeError;
  constructor(reason: ShareDecodeError) {
    super(reason);
    this.reason = reason;
  }
}

const fail = (reason: ShareDecodeError): never => {
  throw new ShareCodeError(reason);
};

/** Unsigned LEB128 for whole numbers up to 2^53 (arithmetic, not bit operators: values pass 2^32). */
const writeVarint = (out: number[], value: number): void => {
  let v = Math.max(0, Math.floor(value));
  while (v >= 128) {
    out.push((v % 128) | 128);
    v = Math.floor(v / 128);
  }
  out.push(v);
};

interface Reader {
  bytes: Uint8Array;
  pos: number;
}

const readByte = (r: Reader): number => (r.pos < r.bytes.length ? r.bytes[r.pos++] : fail("malformed"));

/** A varint; over-long forms (a trailing 0x00 group) and values past 2^53 are malformed, so every number has one encoding. */
const readVarint = (r: Reader): number => {
  let value = 0;
  let factor = 1;
  for (let i = 0; i < 8; i++) {
    const byte = readByte(r);
    value += (byte & 127) * factor;
    if (byte < 128) {
      if (byte === 0 && i > 0) fail("malformed");
      return value <= Number.MAX_SAFE_INTEGER ? value : fail("malformed");
    }
    factor *= 128;
  }
  return fail("malformed");
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const writeNumber = (out: number[], value: number, spec: NumberSpec): void =>
  writeVarint(out, Math.round(clamp(value, spec.min, spec.max) * spec.scale) - spec.min * spec.scale);

const readNumber = (r: Reader, spec: NumberSpec): number => {
  const value = (readVarint(r) + spec.min * spec.scale) / spec.scale;
  return value <= spec.max ? value : fail("bounds");
};

const readCount = (r: Reader, max: number): number => {
  const count = readVarint(r);
  return count <= max ? count : fail("bounds");
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// ─── Encoding ─────────────────────────────────────────────────────────────────────────────────────

/** Known shards of a record, sorted by registry index (entries the registry doesn't have can't be written). */
const sortedEntries = (record: Record<string, number> | undefined, indexOf: IndexOf): [number, number][] =>
  Object.entries(record ?? {})
    .flatMap(([internalId, value]): [number, number][] => {
      const index = indexOf(internalId);
      return index === undefined || !finite(value) ? [] : [[index, value]];
    })
    .sort((a, b) => a[0] - b[0])
    .slice(0, SHARE_MAX_ENTRIES);

/** Sorted, distinct shard indices: the first as is, then each gap − 1. */
const writeIndexList = (out: number[], indices: number[], value?: (i: number) => void): void => {
  writeVarint(out, indices.length);
  indices.forEach((index, i) => {
    writeVarint(out, i === 0 ? index : index - indices[i - 1] - 1);
    value?.(i);
  });
};

const writeEntries = (out: number[], entries: [number, number][], spec: NumberSpec): void =>
  writeIndexList(
    out,
    entries.map(([index]) => index),
    (i) => writeNumber(out, entries[i][1], spec),
  );

const dataVersionBytes = (dataVersion: string): number[] =>
  /^[0-9a-f]{6}$/i.test(dataVersion) ? [0, 2, 4].map((i) => parseInt(dataVersion.slice(i, i + 2), 16)) : [0, 0, 0];

/**
 * The code for `input` (without the URL). Never throws: values outside the decoder's bounds are clamped into them, shards
 * the registry doesn't know and lists past 400 entries are left out, settings equal to the defaults cost nothing.
 * `registry` defaults to this build's; a renderer passes a newer one it fetched, never a different order.
 */
export const encodeShare = (input: ShareInput, registry: readonly string[] = SHARE_REGISTRY): string => {
  const indexOf = indexer(registry);
  const ironman = input.profile !== "normal";
  const settings: ShareSettings = input.settings ?? {};
  const out: number[] = [...dataVersionBytes(String(input.dataVersion ?? ""))];
  writeVarint(out, clamp(finite(input.sharedAt) ? Math.floor(input.sharedAt) - SHARE_EPOCH_MINUTES : 0, 0, SHARED_AT_MAX));

  const targets = (input.targets ?? []).flatMap((t): [number, number][] => {
    const index = indexOf(t.internalId);
    return index === undefined ? [] : [[index, clamp(Math.round(finite(t.quantity) ? t.quantity : 1), 1, SHARE_MAX_QUANTITY)]];
  });
  // A pin is (output × 3 + mode) with mode 0 = farm / buy, 1 or 2 = the recipe's output quantity, then its inputs.
  const pins = (input.pins ?? []).flatMap((pin): number[][] => {
    const output = indexOf(pin.out);
    if (output === undefined) return [];
    if (!pin.recipe) return [[output * 3]];
    const a = indexOf(pin.recipe.a);
    const b = indexOf(pin.recipe.b);
    return a === undefined || b === undefined ? [] : [[output * 3 + (pin.recipe.outputQuantity === 2 ? 2 : 1), a, b]];
  });
  const levels = SHARE_LEVEL_KEYS.map((key) => clamp(Math.round(finite(settings[key]) ? settings[key] : 0), 0, 10));
  const tier = Math.max(0, SHARE_KUUDRA_TIERS.indexOf(settings.kuudraTier ?? "none"));
  const craftSpec = ironman ? CRAFT_SECONDS : CRAFT_COINS;
  const craft = finite(settings.craftPenalty) ? Math.round(clamp(settings.craftPenalty, 0, craftSpec.max) * craftSpec.scale) / craftSpec.scale : null;
  const rates = sortedEntries(input.customRates, indexOf);
  const prices = sortedEntries(input.customPrices, indexOf);

  let mask = 0;
  if (!ironman) mask |= BIT.normal;
  if (input.instantBuyPrices) mask |= BIT.instantBuy;
  for (const key of FORTUNE_KEYS) if (finite(settings[key]) && Math.round(clamp(settings[key], 0, FORTUNE.max) * FORTUNE.scale) !== 0) mask |= BIT[key];
  if (levels.some((level) => level > 0)) mask |= BIT.levels;
  if (tier > 0) mask |= BIT.kuudraTier;
  if (pins.length > 0) mask |= BIT.pins;
  if (craft !== null && craft !== shareDefaultCraftPenalty(ironman)) mask |= BIT.craftPenalty;
  for (const key of FLAG_KEYS) if (settings[key] === true) mask |= BIT[key];
  if (finite(settings.moneyPerHour) && settings.moneyPerHour >= 0) mask |= BIT.moneyPerHour;
  if (finite(settings.kuudraTimeSeconds)) mask |= BIT.kuudraTimeSeconds;
  if (rates.length > 0) mask |= BIT.customRates;
  if (prices.length > 0) mask |= BIT.customPrices;
  if (input.inventory) mask |= BIT.inventory;
  writeVarint(out, mask);

  const shown = targets.slice(0, SHARE_MAX_TARGETS);
  writeVarint(out, shown.length);
  for (const [index, quantity] of shown) {
    writeVarint(out, index);
    writeVarint(out, quantity - 1);
  }

  if (mask & BIT.hunterFortune) writeNumber(out, settings.hunterFortune!, FORTUNE);
  if (mask & BIT.levels) for (let i = 0; i < 9; i += 2) out.push(levels[i] | ((levels[i + 1] ?? 0) << 4));
  if (mask & BIT.kuudraTier) out.push(tier);
  if (mask & BIT.safariFortune) writeNumber(out, settings.safariFortune!, FORTUNE);
  if (mask & BIT.pins) {
    const kept = pins.slice(0, SHARE_MAX_PINS);
    writeVarint(out, kept.length);
    for (const pin of kept) for (const value of pin) writeVarint(out, value);
  }
  if (mask & BIT.craftPenalty) writeNumber(out, craft!, craftSpec);
  if (mask & BIT.moneyPerHour) writeNumber(out, settings.moneyPerHour!, MONEY);
  if (mask & BIT.kuudraTimeSeconds) writeNumber(out, settings.kuudraTimeSeconds!, KUUDRA_TIME);
  if (mask & BIT.customRates) writeEntries(out, rates, RATE);
  if (mask & BIT.customPrices) writeEntries(out, prices, PRICE);
  if (mask & BIT.inventory) writeInventory(out, input.inventory!, indexOf);

  const raw = Uint8Array.from(out);
  const plain = SHARE_FORMAT_RAW + toBase64Url(raw);
  // Deflate pays off only for big codes (many targets, overlays); short ones stay raw.
  if (raw.length < 48) return plain;
  const packed = SHARE_FORMAT_DEFLATE + toBase64Url(deflateRaw(raw, { level: 9 }));
  return packed.length < plain.length ? packed : plain;
};

const writeInventory = (out: number[], inventory: ShareInventory, indexOf: IndexOf): void => {
  writeEntries(out, sortedEntries(inventory.owned, indexOf), COUNT);
  const disabled = [...new Set((inventory.disabled ?? []).map(indexOf).filter((index) => index !== undefined))].sort((a, b) => a - b);
  writeIndexList(out, disabled.slice(0, SHARE_MAX_ENTRIES));
  writeEntries(out, sortedEntries(inventory.attributes, indexOf), FUSED);
};

// ─── Decoding ─────────────────────────────────────────────────────────────────────────────────────

/** Inflates at most MAX_RAW_BYTES; null on corrupt or truncated data or more output. */
const inflateBounded = (data: Uint8Array): Uint8Array | null => {
  const inflator = new Inflate({ raw: true, chunkSize: 16_384 });
  const chunks: Uint8Array[] = [];
  let total = 0;
  let status: number | null = null;
  inflator.onData = (chunk) => {
    const bytes = chunk instanceof Uint8Array ? chunk.slice() : new Uint8Array(chunk);
    total += bytes.length;
    if (total > MAX_RAW_BYTES) fail("too-long");
    chunks.push(bytes);
  };
  inflator.onEnd = (end) => {
    status = end;
  };
  inflator.push(data, true);
  if (status !== 0 || inflator.err) return null;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
};

interface Decoding extends Reader {
  registry: readonly string[];
  unknown: Set<number>;
  droppedTargets: number;
  droppedPins: number;
}

/** A registry index → its internal id, or null (recorded as unknown) for a shard this build doesn't have. */
const readShard = (d: Decoding, index = readVarint(d)): string | null => {
  if (index > MAX_SHARD_INDEX) fail("bounds");
  if (index < d.registry.length) return d.registry[index];
  d.unknown.add(index);
  return null;
};

/** A sorted index list (see writeIndexList), each entry with its value read by `value`. */
const readIndexList = <T>(d: Decoding, value: () => T): [string | null, T][] => {
  const count = readCount(d, SHARE_MAX_ENTRIES);
  const out: [string | null, T][] = [];
  let index = -1;
  for (let i = 0; i < count; i++) {
    index += readVarint(d) + 1;
    out.push([readShard(d, index), value()]);
  }
  return out;
};

const readEntries = (d: Decoding, spec: NumberSpec): Record<string, number> => {
  const record: Record<string, number> = {};
  for (const [internalId, value] of readIndexList(d, () => readNumber(d, spec))) if (internalId !== null) record[internalId] = value;
  return record;
};

const parse = (d: Decoding): ShareInput => {
  const dataVersion = [readByte(d), readByte(d), readByte(d)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const offset = readVarint(d);
  if (offset > SHARED_AT_MAX) fail("bounds");
  const sharedAt = SHARE_EPOCH_MINUTES + offset;
  const mask = readVarint(d);
  if (mask > KNOWN_BITS) fail("newer");
  const ironman = !(mask & BIT.normal);

  const count = readCount(d, SHARE_MAX_TARGETS);
  if (count === 0) fail("bounds");
  const targets: ShareTarget[] = [];
  for (let i = 0; i < count; i++) {
    const internalId = readShard(d);
    const quantity = readVarint(d) + 1;
    if (quantity > SHARE_MAX_QUANTITY) fail("bounds");
    if (internalId !== null) targets.push({ internalId, quantity });
    else d.droppedTargets++;
  }

  const settings: ShareSettings = {};
  if (mask & BIT.hunterFortune) settings.hunterFortune = readNumber(d, FORTUNE);
  if (mask & BIT.levels) {
    const levels: number[] = [];
    for (let i = 0; i < 5; i++) {
      const byte = readByte(d);
      levels.push(byte & 15, byte >> 4);
    }
    if (levels.some((level) => level > 10) || levels[9] !== 0) fail("bounds");
    SHARE_LEVEL_KEYS.forEach((key, i) => {
      if (levels[i] > 0) settings[key] = levels[i];
    });
  }
  if (mask & BIT.kuudraTier) {
    const tier = readByte(d);
    settings.kuudraTier = tier > 0 && tier < SHARE_KUUDRA_TIERS.length ? SHARE_KUUDRA_TIERS[tier] : fail("bounds");
  }
  if (mask & BIT.safariFortune) settings.safariFortune = readNumber(d, FORTUNE);

  const pins: SharePin[] = [];
  if (mask & BIT.pins) {
    const pinCount = readCount(d, SHARE_MAX_PINS);
    for (let i = 0; i < pinCount; i++) {
      const head = readVarint(d);
      const mode = head % 3;
      const out = readShard(d, Math.floor(head / 3));
      const a = mode === 0 ? "" : readShard(d);
      const b = mode === 0 ? "" : readShard(d);
      if (out === null || a === null || b === null) {
        d.droppedPins++;
        continue;
      }
      pins.push({ out, recipe: mode === 0 ? null : { a, b, outputQuantity: mode === 2 ? 2 : 1 } });
    }
  }
  if (mask & BIT.craftPenalty) settings.craftPenalty = readNumber(d, ironman ? CRAFT_SECONDS : CRAFT_COINS);
  for (const key of FLAG_KEYS) if (mask & BIT[key]) settings[key] = true;
  if (mask & BIT.moneyPerHour) settings.moneyPerHour = readNumber(d, MONEY);
  if (mask & BIT.kuudraTimeSeconds) settings.kuudraTimeSeconds = readNumber(d, KUUDRA_TIME);

  const input: ShareInput = {
    v: 1,
    kind: "calc",
    targets,
    profile: ironman ? "ironman" : "normal",
    instantBuyPrices: !!(mask & BIT.instantBuy),
    settings,
    pins,
    dataVersion,
    sharedAt,
  };
  if (mask & BIT.customRates) input.customRates = readEntries(d, RATE);
  if (mask & BIT.customPrices) input.customPrices = readEntries(d, PRICE);
  if (mask & BIT.inventory) {
    const owned = readEntries(d, COUNT);
    const disabled = readIndexList(d, () => null).flatMap(([internalId]) => (internalId === null ? [] : [internalId]));
    input.inventory = { owned, disabled, attributes: readEntries(d, FUSED) };
  }
  if (d.pos !== d.bytes.length) fail("malformed");
  return input;
};

/**
 * The inputs a code holds. Never throws: junk, a truncated code or out-of-range values give `{ ok: false, reason }`; an
 * unknown format character gives "newer". Shards past this build's registry (a newer build's) are dropped from the targets,
 * pins and overlays and listed in `unknownShards`; the targets and pins dropped for them are counted (`droppedTargets`,
 * `droppedPins`). `registry` defaults to this build's (see encodeShare).
 */
export const decodeShare = (code: unknown, registry: readonly string[] = SHARE_REGISTRY): ShareDecodeResult => {
  try {
    if (typeof code !== "string") return { ok: false, reason: "malformed" };
    const text = code.trim();
    if (text === "") return { ok: false, reason: "empty" };
    if (text.length > SHARE_MAX_CODE_LENGTH) return { ok: false, reason: "too-long" };
    const format = text[0];
    if (format !== SHARE_FORMAT_RAW && format !== SHARE_FORMAT_DEFLATE) return { ok: false, reason: ALPHABET.includes(format) ? "newer" : "malformed" };
    const body = fromBase64Url(text.slice(1));
    if (!body) return { ok: false, reason: "malformed" };
    const bytes = format === SHARE_FORMAT_DEFLATE ? inflateBounded(body) : body;
    if (!bytes) return { ok: false, reason: "malformed" };
    if (bytes.length > MAX_RAW_BYTES) return { ok: false, reason: "too-long" };
    const decoding: Decoding = { bytes, pos: 0, registry, unknown: new Set(), droppedTargets: 0, droppedPins: 0 };
    const input = parse(decoding);
    const unknownShards = [...decoding.unknown].sort((a, b) => a - b);
    // The counts only when something was dropped, so a link this build reads in full decodes to { ok, input, unknownShards }.
    return {
      ok: true,
      input,
      unknownShards,
      ...(decoding.droppedTargets > 0 ? { droppedTargets: decoding.droppedTargets } : {}),
      ...(decoding.droppedPins > 0 ? { droppedPins: decoding.droppedPins } : {}),
    };
  } catch (error) {
    return { ok: false, reason: error instanceof ShareCodeError ? error.reason : "malformed" };
  }
};

// ─── URLs ─────────────────────────────────────────────────────────────────────────────────────────

export const SHARE_SITE_URL = "https://skyshards.com";
/** Longest share URL posted as /c/<code>; longer ones are stored by the API and posted as /s/<id> (Discord previews ≤ 2,048). */
export const SHARE_URL_LIMIT = 1_900;

/** The share link for a code: https://skyshards.com/c/<code>. */
export const shareCodeUrl = (code: string, site: string = SHARE_SITE_URL): string => `${site}/c/${code}`;

/** True when the /c/ link would be too long for a Discord preview (the API then stores it as /s/<id>). */
export const needsStoredLink = (code: string, site: string = SHARE_SITE_URL): boolean => shareCodeUrl(code, site).length > SHARE_URL_LIMIT;
