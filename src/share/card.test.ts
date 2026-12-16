import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../constants";
import { railSections, sectionLabel, sectionValue } from "../features/calculator/settings/values";
import type { CalculationFormData } from "../schemas";
import { buildData } from "../services/shardData";
import { loadDefaultRates, loadFusionJson } from "../test/fixtures";
import { stateFromShareInput } from "./appState";
import { CARD_TITLE_MAX_BYTES, cardNotes, cardSettingsLine, cardSettingsParts, cardTitle, sharedDateText, shareCard } from "./card";
import { SHARE_LEVEL_KEYS } from "./codec";
import { utf8Bytes } from "./componentEmbed";
import { buildShareMeta } from "./meta";
import { SHARE_REGISTRY } from "./registry.generated";
import type { ShareInput, ShareSettings } from "./types";

const fusion = loadFusionJson();
const data = buildData(fusion, loadDefaultRates(), DEFAULT_CALCULATION_PARAMS);
const shards = Object.values(data.shards);
const META = buildShareMeta(fusion, "a1b2c3");
const URLS = { site: "https://skyshards.com", path: "/c/1abc" };
const SHARED_AT = Date.UTC(2026, 11, 16, 16, 0) / 60_000;

const input = (overrides: Partial<ShareInput> = {}): ShareInput => ({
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

const FIVE = [
  { internalId: "SHARD_TIAMAT", quantity: 1 },
  { internalId: "SHARD_PYTHON", quantity: 64 },
  { internalId: "SHARD_SEA_SERPENT", quantity: 2 },
  { internalId: "SHARD_LEVIATHAN", quantity: 5 },
  { internalId: "SHARD_KING_COBRA", quantity: 24 },
];

describe("shareCard", () => {
  it("describes one target", () => {
    const card = shareCard(input({ settings: { hunterFortune: 153, tiamatLevel: 10, pythonLevel: 10, kuudraTier: "t5" } }), META, URLS);
    expect(card).toEqual({
      title: "1x Tiamat",
      settingsLine: "Ironman · Hunting Fortune 153 · Shard Levels 2/9 maxed · Kraken T5 · Craft Penalty 0.8 s",
      targets: [
        { internalId: "SHARD_TIAMAT", displayId: "L6", name: "Tiamat", rarity: "legendary", slug: "tiamat", quantity: 1, iconPath: "/shardIcons/L6.png" },
      ],
      unknownTargets: 0,
      counts: { pins: 0, customRates: 0, customPrices: 0, inventoryIncluded: false },
      notes: [],
      profile: "ironman",
      sharedDate: "shared 16 Dec 2026",
      sharedAt: SHARED_AT,
      dataVersion: "a1b2c3",
      dataChanged: false,
      url: "https://skyshards.com/c/1abc",
      siteUrl: "https://skyshards.com",
      buttons: [
        { label: "Open in Calculator", url: "https://skyshards.com/c/1abc" },
        { label: "Tiamat Recipes", url: "https://skyshards.com/recipes?out=tiamat" },
        { label: "Fusion Lines", url: "https://skyshards.com/fusion-lines?shard=tiamat" },
      ],
    });
  });

  it("names as many targets as fit in Discord's 70-byte title", () => {
    expect(shareCard(input({ targets: FIVE }), META, URLS).title).toBe("5 shards: 1x Tiamat, 64x Python, 2x Sea Serpent, 5x Leviathan +1 more");
    expect(shareCard(input({ targets: FIVE.slice(0, 2) }), META, URLS).title).toBe("2 shards: 1x Tiamat, 64x Python");
    expect(cardTitle([{ name: "Grove", quantity: 100_000 }])).toBe("100,000x Grove");
    expect(cardTitle([], 0)).toBe("Shared calculation");
    expect(cardTitle([], 1)).toBe("1 shard");
    expect(cardTitle([{ name: "Tiamat", quantity: 1 }], 2)).toBe("3 shards: 1x Tiamat +2 more");
    const all = SHARE_REGISTRY.slice(0, 325).map((internalId, i) => ({ internalId, quantity: (i * 7919) % 100_000 || 1 }));
    for (let n = 1; n <= 325; n += 3) {
      const title = shareCard(input({ targets: all.slice(0, n) }), META, URLS).title;
      expect(utf8Bytes(title), title).toBeLessThanOrEqual(CARD_TITLE_MAX_BYTES);
      expect(title).toMatch(n === 1 ? /^[\d,]+x \S/ : new RegExp(`^${n} shards: [\\d,]+x \\S`));
    }
  });

  it("counts pins and overlays in words, and never shows the inventory", () => {
    const card = shareCard(
      input({
        pins: [
          { out: "SHARD_TIAMAT", recipe: null },
          { out: "SHARD_PYTHON", recipe: null },
        ],
        customRates: Object.fromEntries(SHARE_REGISTRY.slice(0, 12).map((id) => [id, 5])),
        customPrices: { SHARD_GROVE: 100 },
        inventory: { owned: { SHARD_GROVE: 987_654 }, disabled: ["SHARD_MIST"], attributes: { SHARD_TIAMAT: 96 } },
      }),
      META,
      URLS,
    );
    expect(card.counts).toEqual({ pins: 2, customRates: 12, customPrices: 1, inventoryIncluded: true });
    expect(card.notes).toEqual(["2 pinned recipes", "custom rates (12)", "custom prices (1)", "uses an inventory"]);
    expect(JSON.stringify(card)).not.toMatch(/987|Mist/);
    expect(cardNotes({ pins: 1, customRates: 0, customPrices: 0, inventoryIncluded: false })).toEqual(["1 pinned recipe"]);
  });

  it("counts shards this build doesn't know without naming them, and flags other data", () => {
    const card = shareCard(input({ targets: [{ internalId: "SHARD_GONE", quantity: 3 }, ...FIVE.slice(0, 1)], dataVersion: "ffffff" }), META, URLS);
    expect(card.targets.map((t) => t.name)).toEqual(["Tiamat"]);
    expect(card.unknownTargets).toBe(1);
    expect(card.title).toBe("2 shards: 1x Tiamat +1 more");
    expect(card.dataChanged).toBe(true);
    // Targets the decoder dropped (a newer build's shards) count the same way.
    expect(shareCard(input(), META, URLS, { unknownTargets: 2 })).toMatchObject({ title: "3 shards: 1x Tiamat +2 more", unknownTargets: 2 });
    const none = shareCard(input({ targets: [{ internalId: "SHARD_GONE", quantity: 3 }] }), META, { site: "https://skyshards.com/", path: "s/Ab3dE6fG9h" });
    expect(none.title).toBe("1 shard");
    expect(none.url).toBe("https://skyshards.com/s/Ab3dE6fG9h");
    expect(none.buttons).toEqual([{ label: "Open in Calculator", url: "https://skyshards.com/s/Ab3dE6fG9h" }]);
  });

  it("dates in UTC", () => {
    expect(sharedDateText(Date.UTC(2026, 0, 1) / 60_000)).toBe("shared 1 Jan 2026");
    expect(sharedDateText(Date.UTC(2026, 11, 16, 23, 59) / 60_000)).toBe("shared 16 Dec 2026");
    expect(sharedDateText(NaN)).toBe("shared");
  });
});

/** The card's parts as the calculator's settings rows show them (values.ts), rows that say nothing is set left out. */
const rowsOf = (form: CalculationFormData): string[] => {
  const ironMan = form.ironManView;
  const parts: string[] = [];
  for (const section of railSections(ironMan, 0)) {
    const value = sectionValue(section, form, 0);
    if (section === "fortune" || section === "safari") {
      if (value !== "0") parts.push(`${sectionLabel(section, ironMan)} ${value}`);
    } else if (section === "levels") {
      if (!ironMan) {
        if (value !== "Crocodile 0") parts.push(value.replace("Crocodile ", "Crocodile level "));
      } else if (value !== "None set") {
        parts.push(`Shard Levels ${value.replace(/^(\d+) of (\d+) maxed$/, "$1/$2 maxed").replace(/^All (\d+) maxed$/, "$1/$1 maxed")}`);
      }
    } else if (section === "kraken") {
      if (value !== "No Kuudra") parts.push(`Kraken ${value.replace(/ · (.+)$/, " ($1)")}`);
    } else if (section === "exclude") {
      if (value !== "None") parts.push(`Exclude ${value}`);
    } else parts.push(`${sectionLabel(section, ironMan)} ${value}`);
  }
  if (!ironMan) parts.push(form.instantBuyPrices ? "Instant Buy prices" : "Buy Order prices");
  return parts;
};

describe("the settings line speaks the calculator's settings rows (settings/values.ts)", () => {
  it("matches the rows' labels and values for the same form", () => {
    let seed = 42;
    const rng = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
    const cases: ShareInput[] = [
      input(),
      input({ profile: "normal" }),
      input({ profile: "normal", instantBuyPrices: true, settings: { crocodileLevel: 10, craftPenalty: 0 } }),
      input({ settings: Object.fromEntries(SHARE_LEVEL_KEYS.map((key) => [key, 10])) }),
      input({ settings: { kuudraTier: "t5", moneyPerHour: 2_500_000, excludeChameleon: true, noWoodenBait: true } }),
    ];
    for (const craft of [0, 1, 5, 9.99, 999.5, 12_345, 2.5e6, 1e9]) cases.push(input({ profile: "normal", settings: { craftPenalty: craft } }));
    for (let i = 0; i < 300; i++) {
      const settings: ShareSettings = {};
      if (rng() < 0.6) settings.hunterFortune = int(0, 30_000) / 10;
      if (rng() < 0.3) settings.safariFortune = int(0, 3_000) / 10;
      for (const key of SHARE_LEVEL_KEYS) if (rng() < 0.4) settings[key] = int(1, 10);
      if (rng() < 0.5) settings.kuudraTier = (["t1", "t2", "t3", "t4", "t5"] as const)[int(0, 4)];
      if (rng() < 0.3) settings.moneyPerHour = [1_000, 250_000, 2_500_000, 1_234_567, 3e9][int(0, 4)];
      if (rng() < 0.2) settings.excludeChameleon = true;
      if (rng() < 0.2) settings.noWoodenBait = true;
      const normal = rng() < 0.4;
      if (rng() < 0.4) settings.craftPenalty = normal ? int(0, 5e6) : int(0, 1000) / 100;
      cases.push(input({ profile: normal ? "normal" : "ironman", instantBuyPrices: rng() < 0.5, settings }));
    }
    for (const share of cases) {
      const { form } = stateFromShareInput(share, shards, data.recipes);
      expect(cardSettingsParts(share), JSON.stringify(share.settings)).toEqual(rowsOf(form));
      expect(cardSettingsLine(share)).toBe([share.profile === "normal" ? "Normal" : "Ironman", ...rowsOf(form)].join(" · "));
    }
  });

  it("reads like the settings column", () => {
    expect(
      cardSettingsLine(
        input({ settings: { hunterFortune: 145, kuudraTier: "t5", ...Object.fromEntries(SHARE_LEVEL_KEYS.slice(0, 5).map((key) => [key, 10])) } }),
      ),
    ).toBe("Ironman · Hunting Fortune 145 · Shard Levels 5/9 maxed · Kraken T5 · Craft Penalty 0.8 s");
    expect(cardSettingsLine(input({ profile: "normal", instantBuyPrices: true, settings: { crocodileLevel: 10 } }))).toBe(
      "Normal · Crocodile level 10 · Craft Penalty 1,000 coins · Instant Buy prices",
    );
    // Rows that say nothing is set are left out; the craft penalty always stays.
    expect(cardSettingsLine(input({ profile: "normal", instantBuyPrices: true, settings: { hunterFortune: 145, kuudraTier: "t5" } }))).toBe(
      "Normal · Craft Penalty 1,000 coins · Instant Buy prices",
    );
    expect(cardSettingsLine(input())).toBe("Ironman · Craft Penalty 0.8 s");
    expect(cardSettingsLine(input({ settings: { safariFortune: 40, kuudraTier: "t3", moneyPerHour: 2_500_000, excludeChameleon: true } }))).toBe(
      "Ironman · Safari Hunting Fortune 40 · Kraken T3 (2.5m coins / hr) · Craft Penalty 0.8 s · Exclude Chameleon",
    );
    for (const share of [input(), input({ profile: "normal" })]) expect(shareCard(share, META, URLS).settingsLine).toBe(cardSettingsLine(share));
  });
});
