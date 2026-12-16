import { deflateRaw } from "pako";
import { describe, expect, it } from "vitest";
import { KUUDRA_TIERS, LEVELED_SHARDS } from "../constants/calculator";
import { DEFAULT_FORM } from "../context/initialForm";
import { defaultCraftPenalty } from "../features/calculator/settings/values";
import { MAX_TARGET_QUANTITY } from "../utilities";
import {
  SHARE_EPOCH_MINUTES,
  SHARE_KUUDRA_TIERS,
  SHARE_LEVEL_KEYS,
  SHARE_MAX_CODE_LENGTH,
  decodeShare,
  encodeShare,
  needsStoredLink,
  shareCodeUrl,
  shareDefaultCraftPenalty,
} from "./codec";
import { SHARE_REGISTRY } from "./registry.generated";
import type { ShareInput, ShareSettings } from "./types";

/** 2026-12-16 16:00 UTC in unix minutes. */
const SHARED_AT = Date.UTC(2026, 11, 16, 16, 0) / 60_000;

const base = (overrides: Partial<ShareInput> = {}): ShareInput => ({
  v: 1,
  kind: "calc",
  targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
  profile: "ironman",
  instantBuyPrices: false,
  settings: {},
  pins: [],
  dataVersion: "a1b2c3",
  sharedAt: SHARED_AT,
  ...overrides,
});

const TYPICAL_IRONMAN: ShareSettings = {
  hunterFortune: 153,
  safariFortune: 40,
  tiamatLevel: 10,
  pythonLevel: 10,
  seaSerpentLevel: 10,
  newtLevel: 6,
  kuudraTier: "t5",
};

const ids = (count: number, from = 0): string[] => SHARE_REGISTRY.slice(from, from + count);

/** The fixtures whose codes are pinned byte for byte below. */
const FIXTURES: Record<string, ShareInput> = {
  minimal: base(),
  typicalIronman: base({ targets: [{ internalId: "SHARD_TIAMAT", quantity: 64 }], settings: TYPICAL_IRONMAN }),
  normal: base({
    profile: "normal",
    instantBuyPrices: true,
    targets: [
      { internalId: "SHARD_PYTHON", quantity: 2 },
      { internalId: "SHARD_SEA_SERPENT", quantity: 5 },
      { internalId: "SHARD_GROVE", quantity: 100_000 },
    ],
    settings: { crocodileLevel: 10, craftPenalty: 5000 },
  }),
  pinsAndFlags: base({
    targets: [
      { internalId: "SHARD_TIAMAT", quantity: 3 },
      { internalId: "SHARD_KING_COBRA", quantity: 24 },
    ],
    settings: {
      hunterFortune: 181.5,
      excludeChameleon: true,
      noWoodenBait: true,
      frogBonus: true,
      customKuudraTime: true,
      kuudraTimeSeconds: 300,
      kuudraTier: "t3",
      moneyPerHour: 2_500_000,
      craftPenalty: 1.25,
    },
    pins: [
      { out: "SHARD_TIAMAT", recipe: { a: "SHARD_SEA_SERPENT", b: "SHARD_LEVIATHAN", outputQuantity: 2 } },
      { out: "SHARD_PYTHON", recipe: null },
      { out: "SHARD_KING_COBRA", recipe: { a: "SHARD_PYTHON", b: "SHARD_GROVE", outputQuantity: 1 } },
    ],
  }),
  overlays: base({
    targets: [{ internalId: "SHARD_LEVIATHAN", quantity: 10 }],
    settings: { hunterFortune: 120 },
    customRates: { SHARD_GROVE: 12.34, SHARD_PYTHON: 0.5, SHARD_TIAMAT: 1000 },
    customPrices: { SHARD_GROVE: 1004.3 },
    inventory: {
      owned: { SHARD_GROVE: 640, SHARD_MIST: 12, SHARD_NEWT: 3 },
      disabled: ["SHARD_MIST"],
      attributes: { SHARD_TIAMAT: 96, SHARD_PYTHON: 40 },
    },
  }),
  big: base({
    targets: ids(44, 100).map((internalId, i) => ({ internalId, quantity: (i % 5) + 1 })),
    settings: TYPICAL_IRONMAN,
    pins: ids(10, 200).map((out, i) => ({ out, recipe: i % 3 === 0 ? null : { a: SHARE_REGISTRY[i], b: SHARE_REGISTRY[i + 1], outputQuantity: 1 } })),
  }),
};

// ─── Random inputs (seeded) ───────────────────────────────────────────────────────────────────────

const mulberry32 = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Canonical random inputs: every value in range at the code's precision, settings only when not the default. */
const randomInputs = (seed: number, count: number): ShareInput[] => {
  const rng = mulberry32(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const chance = (p: number) => rng() < p;
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)];
  const anyId = () => pick(SHARE_REGISTRY);
  const distinctIds = (n: number) => [...SHARE_REGISTRY].sort(() => rng() - 0.5).slice(0, n);
  const record = (n: number, value: () => number) => Object.fromEntries(distinctIds(n).map((id) => [id, value()]));

  return Array.from({ length: count }, (): ShareInput => {
    const ironman = chance(0.6);
    const settings: ShareSettings = {};
    if (chance(0.5)) settings.hunterFortune = int(1, 100_000) / 10;
    if (chance(0.3)) settings.safariFortune = int(1, 100_000) / 10;
    for (const key of SHARE_LEVEL_KEYS) if (chance(0.3)) settings[key] = int(1, 10);
    if (chance(0.4)) settings.kuudraTier = pick(["t1", "t2", "t3", "t4", "t5"] as const);
    if (chance(0.2)) settings.moneyPerHour = int(0, 1e9);
    if (chance(0.2)) settings.customKuudraTime = true;
    if (chance(0.2)) settings.kuudraTimeSeconds = int(10, 1e7) / 10;
    for (const key of ["noWoodenBait", "excludeChameleon", "frogBonus"] as const) if (chance(0.2)) settings[key] = true;
    if (chance(0.3)) {
      const penalty = ironman ? int(0, 100_000) / 100 : int(0, 1e7);
      if (penalty !== shareDefaultCraftPenalty(ironman)) settings.craftPenalty = penalty;
    }
    const big = chance(0.05);
    const input: ShareInput = {
      v: 1,
      kind: "calc",
      targets: Array.from({ length: big ? int(1, 400) : int(1, 12) }, () => ({ internalId: anyId(), quantity: pick([1, 64, int(1, 100_000)]) })),
      profile: ironman ? "ironman" : "normal",
      instantBuyPrices: chance(0.5),
      settings,
      pins: Array.from({ length: big ? int(0, 400) : chance(0.5) ? int(1, 6) : 0 }, () => ({
        out: anyId(),
        recipe: chance(0.3) ? null : { a: anyId(), b: anyId(), outputQuantity: pick([1, 2] as const) },
      })),
      dataVersion: int(0, 0xffffff).toString(16).padStart(6, "0"),
      sharedAt: SHARE_EPOCH_MINUTES + int(0, 2 ** 32),
    };
    if (chance(0.3)) input.customRates = record(big ? 325 : int(1, 20), () => int(0, 1e9) / 100);
    if (chance(0.3)) input.customPrices = record(big ? 325 : int(1, 20), () => int(0, 1e13) / 10);
    if (chance(0.2)) {
      const order = new Map(SHARE_REGISTRY.map((id, i) => [id, i]));
      input.inventory = {
        owned: record(int(0, big ? 325 : 30), () => int(0, 1e9)),
        disabled: distinctIds(int(0, 10)).sort((a, b) => order.get(a)! - order.get(b)!),
        attributes: record(int(0, 20), () => int(0, 1e6)),
      };
    }
    return input;
  });
};

const codeOf = (bytes: number[]): string => "1" + Buffer.from(bytes).toString("base64url");

// ─── Tests ────────────────────────────────────────────────────────────────────────────────────────

describe("share codec", () => {
  it("round-trips random inputs exactly", () => {
    for (const [i, input] of randomInputs(20261216, 600).entries()) {
      const code = encodeShare(input);
      expect(code.length, `#${i}`).toBeLessThanOrEqual(SHARE_MAX_CODE_LENGTH);
      expect(decodeShare(code), `#${i}: ${code.slice(0, 40)}`).toEqual({ ok: true, input, unknownShards: [] });
    }
  });

  it("round-trips the fixtures", () => {
    for (const [name, input] of Object.entries(FIXTURES)) expect(decodeShare(encodeShare(input)), name).toEqual({ ok: true, input, unknownShards: [] });
  });

  // The format is frozen: links in the wild depend on it. Never update these; a changed code means the layout changed.
  // ("big" is deflated: should a pako upgrade ever change its compressed bytes, the decode half must still pass.)
  const GOLDEN: Record<keyof typeof FIXTURES, string> = {
    minimal: "1obLD4N0eAAGaAgA",
    typicalIronman: "1obLD4N0ePAGaAj_6CwYACqoABZAD",
    normal: "1obLD4N0eiwEDkQEB_gEEAJ-NBgAAAAAKiCc",
    pinsAndFlags: "1obLD4N0e1H8CmgICuAEXlw4DA9AG_gHkAbMDqQSRAQB9oMuYAa4X",
    overlays: "1obLD4N0ehIAHAeQBCbAJAwDSCZABMogBoI0GAQC7TgMAgAUADCADAQECkQEoiAFg",
    big: "2BcFJckEBFAXQd9-7n-_bgxVYlhBNiC66Hz3RswVTQ1uwiQwoDFQpA1XKzMg56-3udIj40Zh8IK4J-2RSUkhrxr6YlRy-NW8FFqWEsv5YhVWpoa4N8_krTbS0DeuAXUgP6EMHsCH4BxkBY-gENgVnkDmwgC5hr3BAvI04K_P-uSf0SLUzL6RzpRO48c6g-6AbevIN",
  };

  it("decodes the pinned codes to their inputs", () => {
    for (const [name, code] of Object.entries(GOLDEN)) expect(decodeShare(code), name).toEqual({ ok: true, input: FIXTURES[name], unknownShards: [] });
  });

  it("encodes the fixtures byte for byte", () => {
    expect(Object.fromEntries(Object.entries(FIXTURES).map(([name, input]) => [name, encodeShare(input)]))).toEqual(GOLDEN);
  });

  it("stays short (size table)", () => {
    const sizes = {
      oneTargetDefaults: encodeShare(FIXTURES.minimal).length,
      oneTargetTypical: encodeShare(FIXTURES.typicalIronman).length,
      tenTargetsThreePins: encodeShare(
        base({
          targets: ids(10, 150).map((internalId, i) => ({ internalId, quantity: [1, 64, 2, 5, 10, 1, 1, 3, 96, 24][i] })),
          settings: TYPICAL_IRONMAN,
          pins: FIXTURES.pinsAndFlags.pins,
        }),
      ).length,
    };
    expect(sizes.oneTargetDefaults).toBeLessThanOrEqual(20);
    expect(sizes.oneTargetTypical).toBeLessThanOrEqual(48);
    expect(sizes.tenTargetsThreePins).toBeLessThanOrEqual(120);
    expect(shareCodeUrl(encodeShare(FIXTURES.typicalIronman))).toMatch(/^https:\/\/skyshards\.com\/c\/1[\w-]+$/);
    expect(needsStoredLink(encodeShare(FIXTURES.big))).toBe(false);
  });

  it("deflates big codes only when that is shorter", () => {
    expect(encodeShare(FIXTURES.minimal)[0]).toBe("1");
    const huge = base({ targets: ids(325).map((internalId) => ({ internalId, quantity: 1 })), pins: ids(300).map((out) => ({ out, recipe: null })) });
    const code = encodeShare(huge);
    expect(code[0]).toBe("2");
    expect(decodeShare(code)).toEqual({ ok: true, input: huge, unknownShards: [] });
    expect(needsStoredLink(code)).toBe(code.length + "https://skyshards.com/c/".length > 1900);
  });

  it("writes nothing for default settings", () => {
    const defaults: ShareSettings = {
      hunterFortune: DEFAULT_FORM.hunterFortune,
      safariFortune: DEFAULT_FORM.safariFortune,
      ...Object.fromEntries(SHARE_LEVEL_KEYS.map((key) => [key, DEFAULT_FORM[key]])),
      kuudraTier: DEFAULT_FORM.kuudraTier,
      moneyPerHour: DEFAULT_FORM.moneyPerHour ?? undefined,
      customKuudraTime: DEFAULT_FORM.customKuudraTime,
      noWoodenBait: DEFAULT_FORM.noWoodenBait,
      excludeChameleon: DEFAULT_FORM.excludeChameleon,
      frogBonus: DEFAULT_FORM.frogBonus,
      craftPenalty: DEFAULT_FORM.craftPenalty,
    };
    expect(encodeShare(base({ settings: defaults }))).toBe(encodeShare(base()));
    expect(encodeShare(base({ profile: "normal", settings: { craftPenalty: 1000 } }))).toBe(encodeShare(base({ profile: "normal" })));
    expect(decodeShare(encodeShare(base({ settings: defaults })))).toEqual({ ok: true, input: base(), unknownShards: [] });
  });

  it("clamps what it can't write instead of throwing", () => {
    const wild = base({
      targets: [
        { internalId: "SHARD_TIAMAT", quantity: 1e9 },
        { internalId: "NOT_A_SHARD", quantity: 1 },
        { internalId: "SHARD_PYTHON", quantity: -5 },
      ],
      settings: { hunterFortune: 1e9, tiamatLevel: 99, craftPenalty: -1, moneyPerHour: Infinity, kuudraTimeSeconds: 0 },
      dataVersion: "nope",
      sharedAt: 0,
    });
    const decoded = decodeShare(encodeShare(wild));
    expect(decoded).toEqual({
      ok: true,
      unknownShards: [],
      input: base({
        targets: [
          { internalId: "SHARD_TIAMAT", quantity: 100_000 },
          { internalId: "SHARD_PYTHON", quantity: 1 },
        ],
        settings: { hunterFortune: 10_000, tiamatLevel: 10, craftPenalty: 0, kuudraTimeSeconds: 1 },
        dataVersion: "000000",
        sharedAt: SHARE_EPOCH_MINUTES,
      }),
    });
  });

  it("drops and reports shards past this build's registry", () => {
    const unknown = SHARE_REGISTRY.length + 7;
    const varint = (v: number) => (v < 128 ? [v] : [(v % 128) | 128, Math.floor(v / 128)]);
    const tiamat = SHARE_REGISTRY.indexOf("SHARD_TIAMAT");
    // dataVersion, sharedAt 0, mask = pins, 2 targets (Tiamat ×1, unknown ×2), 2 pins (unknown → farm, Tiamat → unknown + Tiamat).
    const bytes = [0xab, 0xcd, 0xef, 0, 1 << 6, 2, ...varint(tiamat), 0, ...varint(unknown), 1, 2, ...varint(unknown * 3), ...varint(tiamat * 3 + 1)];
    bytes.push(...varint(unknown), ...varint(tiamat));
    expect(decodeShare(codeOf(bytes))).toEqual({
      ok: true,
      unknownShards: [unknown],
      droppedTargets: 1,
      // Both pins name the unknown shard (one as its output, one as an input).
      droppedPins: 2,
      input: base({ dataVersion: "abcdef", sharedAt: SHARE_EPOCH_MINUTES, targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }], pins: [] }),
    });
  });

  it("decodes and encodes with a newer registry (a renderer that fetched share-meta.json)", () => {
    const newer = [...SHARE_REGISTRY, "SHARD_NEW_ONE"];
    const share = base({ targets: [{ internalId: "SHARD_NEW_ONE", quantity: 3 }, ...base().targets], pins: [{ out: "SHARD_NEW_ONE", recipe: null }] });
    const code = encodeShare(share, newer);
    expect(decodeShare(code, newer)).toEqual({ ok: true, input: share, unknownShards: [] });
    expect(decodeShare(code)).toEqual({ ok: true, input: base(), unknownShards: [SHARE_REGISTRY.length], droppedTargets: 1, droppedPins: 1 });
    // This build's encoder can't write a shard it doesn't know: it leaves it out.
    expect(encodeShare(share)).toBe(encodeShare(base()));
  });

  it("answers junk with ok: false, never a throw", () => {
    const cases: [unknown, string][] = [
      ["", "empty"],
      ["   ", "empty"],
      [null, "malformed"],
      [42, "malformed"],
      [{ code: "1AAA" }, "malformed"],
      ["1", "malformed"],
      ["1!!!!", "malformed"],
      ["1A", "malformed"],
      ["%41", "malformed"],
      ["3AAAAAAAA", "newer"],
      ["xAAAAAAAA", "newer"],
      ["2AAAA", "malformed"],
      ["1" + "A".repeat(SHARE_MAX_CODE_LENGTH), "too-long"],
      [codeOf([0, 0, 0, 0, 0, 0]), "bounds"], // no targets
      [codeOf([0, 0, 0, 0, 0x80, 0x80, 0x08, 1, 0, 0]), "newer"], // an unknown mask bit
      [codeOf([0, 0, 0, 0, 0, 1, 0, 0, 0]), "malformed"], // trailing byte
      [codeOf([0, 0, 0, 0, 0, 1, 0, 0x80, 0x00]), "malformed"], // over-long varint
      [codeOf([0, 0, 0, 0, 0, 1, 0, 0xa0, 0x8d, 0x06]), "bounds"], // quantity 100,001
      [codeOf([0, 0, 0, 0, 1 << 3, 1, 0, 0, 11, 0, 0, 0, 0]), "bounds"], // level 11
      [codeOf([0, 0, 0, 0, 1 << 4, 1, 0, 0, 6]), "bounds"], // kuudra tier 6
      [codeOf([0, 0, 0, 0, 0, 0x91, 0x03]), "bounds"], // 401 targets
    ];
    for (const [code, reason] of cases) expect(decodeShare(code), JSON.stringify(code).slice(0, 40)).toEqual({ ok: false, reason });
  });

  it("rejects every truncation and survives random corruption", () => {
    for (const input of Object.values(FIXTURES)) {
      const code = encodeShare(input);
      for (let length = 0; length < code.length; length++) expect(decodeShare(code.slice(0, length)).ok, `${code} cut at ${length}`).toBe(false);
    }
    const rng = mulberry32(7);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    for (const input of randomInputs(99, 200)) {
      const code = encodeShare(input).split("");
      for (let flips = 0; flips < 3; flips++) code[1 + Math.floor(rng() * (code.length - 1))] = alphabet[Math.floor(rng() * 64)];
      expect(() => decodeShare(code.join(""))).not.toThrow();
    }
    for (let i = 0; i < 500; i++) {
      const junk = (rng() < 0.5 ? "1" : "2") + Array.from({ length: Math.floor(rng() * 80) }, () => alphabet[Math.floor(rng() * 64)]).join("");
      expect(() => decodeShare(junk)).not.toThrow();
    }
  });

  it("stops inflating a deflate bomb", () => {
    const bomb = "2" + Buffer.from(deflateRaw(new Uint8Array(4_000_000))).toString("base64url");
    expect(bomb.length).toBeLessThan(SHARE_MAX_CODE_LENGTH);
    expect(decodeShare(bomb)).toEqual({ ok: false, reason: "too-long" });
  });
});

describe("mirrored constants", () => {
  it("has the form's nine levels", () => {
    expect([...SHARE_LEVEL_KEYS].sort()).toEqual(LEVELED_SHARDS.map((shard) => shard.key).sort());
  });

  it("numbers the Kuudra tiers as the form lists them", () => {
    expect(SHARE_KUUDRA_TIERS).toEqual(KUUDRA_TIERS.map((tier) => tier.value));
  });

  it("knows the craft penalty defaults and the quantity bound", () => {
    expect(shareDefaultCraftPenalty(true)).toBe(defaultCraftPenalty(true));
    expect(shareDefaultCraftPenalty(false)).toBe(defaultCraftPenalty(false));
    expect(shareDefaultCraftPenalty(true)).toBe(DEFAULT_FORM.craftPenalty);
    expect(MAX_TARGET_QUANTITY).toBe(100_000);
  });
});
