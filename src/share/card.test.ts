import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../constants";
import { settingsSummary } from "../features/calculator/settings/values";
import { buildData } from "../services/shardData";
import { loadDefaultRates, loadFusionJson } from "../test/fixtures";
import { stateFromShareInput } from "./appState";
import { CARD_TITLE_MAX_BYTES, cardNotes, cardSettingsLine, cardTitle, sharedDateText, shareCard, shareSettingsSummary } from "./card";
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
      title: "Tiamat ×1",
      settingsLine: "Ironman · HF 153 · 2 of 9 maxed · T5 · 0.8 s",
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
        { label: "Open calculation", url: "https://skyshards.com/c/1abc" },
        { label: "Tiamat recipes", url: "https://skyshards.com/recipes?out=tiamat" },
        { label: "Fusion lines", url: "https://skyshards.com/fusion-lines?shard=tiamat" },
      ],
    });
  });

  it("names as many targets as fit in Discord's 70-byte title", () => {
    expect(shareCard(input({ targets: FIVE }), META, URLS).title).toBe("5 shards: Tiamat ×1, Python ×64, Sea Serpent ×2 +2 more");
    expect(shareCard(input({ targets: FIVE.slice(0, 2) }), META, URLS).title).toBe("2 shards: Tiamat ×1, Python ×64");
    expect(cardTitle([{ name: "Grove", quantity: 100_000 }])).toBe("Grove ×100,000");
    expect(cardTitle([], 0)).toBe("Shared calculation");
    expect(cardTitle([], 1)).toBe("1 shard");
    expect(cardTitle([{ name: "Tiamat", quantity: 1 }], 2)).toBe("3 shards: Tiamat ×1 +2 more");
    const all = SHARE_REGISTRY.slice(0, 325).map((internalId, i) => ({ internalId, quantity: (i * 7919) % 100_000 || 1 }));
    for (let n = 1; n <= 325; n += 3) {
      const title = shareCard(input({ targets: all.slice(0, n) }), META, URLS).title;
      expect(utf8Bytes(title), title).toBeLessThanOrEqual(CARD_TITLE_MAX_BYTES);
      expect(title).toMatch(n === 1 ? /×/ : new RegExp(`^${n} shards: .+×`));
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
    expect(card.title).toBe("2 shards: Tiamat ×1 +1 more");
    expect(card.dataChanged).toBe(true);
    // Targets the decoder dropped (a newer build's shards) count the same way.
    expect(shareCard(input(), META, URLS, { unknownTargets: 2 })).toMatchObject({ title: "3 shards: Tiamat ×1 +2 more", unknownTargets: 2 });
    const none = shareCard(input({ targets: [{ internalId: "SHARD_GONE", quantity: 3 }] }), META, { site: "https://skyshards.com/", path: "s/Ab3dE6fG9h" });
    expect(none.title).toBe("1 shard");
    expect(none.url).toBe("https://skyshards.com/s/Ab3dE6fG9h");
    expect(none.buttons).toEqual([{ label: "Open calculation", url: "https://skyshards.com/s/Ab3dE6fG9h" }]);
  });

  it("dates in UTC", () => {
    expect(sharedDateText(Date.UTC(2026, 0, 1) / 60_000)).toBe("shared 1 Jan 2026");
    expect(sharedDateText(Date.UTC(2026, 11, 16, 23, 59) / 60_000)).toBe("shared 16 Dec 2026");
    expect(sharedDateText(NaN)).toBe("shared");
  });
});

describe("the settings line mirrors the calculator's phone summary (settings/values.ts)", () => {
  it("matches settingsSummary for the same form", () => {
    let seed = 42;
    const rng = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
    const cases: ShareInput[] = [
      input(),
      input({ profile: "normal" }),
      input({ profile: "normal", instantBuyPrices: true, settings: { crocodileLevel: 10, craftPenalty: 0 } }),
      input({ settings: Object.fromEntries(SHARE_LEVEL_KEYS.map((key) => [key, 10])) }),
    ];
    for (const craft of [0, 1, 5, 9.99, 999.5, 12_345, 2.5e6, 1e9]) cases.push(input({ profile: "normal", settings: { craftPenalty: craft } }));
    for (let i = 0; i < 300; i++) {
      const settings: ShareSettings = {};
      if (rng() < 0.6) settings.hunterFortune = int(0, 30_000) / 10;
      for (const key of SHARE_LEVEL_KEYS) if (rng() < 0.4) settings[key] = int(1, 10);
      if (rng() < 0.5) settings.kuudraTier = (["t1", "t2", "t3", "t4", "t5"] as const)[int(0, 4)];
      const normal = rng() < 0.4;
      if (rng() < 0.4) settings.craftPenalty = normal ? int(0, 5e6) : int(0, 1000) / 100;
      cases.push(input({ profile: normal ? "normal" : "ironman", instantBuyPrices: rng() < 0.5, settings }));
    }
    for (const share of cases) {
      const { form } = stateFromShareInput(share, shards, data.recipes);
      expect(shareSettingsSummary(share), JSON.stringify(share.settings)).toBe(settingsSummary(form));
      // The card's line: the profile, then the summary without the parts that say "nothing set".
      const parts = settingsSummary(form)
        .split(" · ")
        .filter((part) => !["HF 0", "None set", "No Kuudra", "Crocodile 0"].includes(part));
      expect(cardSettingsLine(share)).toBe([share.profile === "normal" ? "Normal" : "Ironman", ...parts].join(" · "));
    }
  });

  it("leaves out what isn't set on the card", () => {
    expect(cardSettingsLine(input({ settings: { hunterFortune: 145, kuudraTier: "t5" } }))).toBe("Ironman · HF 145 · T5 · 0.8 s");
    expect(cardSettingsLine(input({ profile: "normal", instantBuyPrices: true, settings: { hunterFortune: 145, kuudraTier: "t5" } }))).toBe(
      "Normal · 1,000 coins · Instant Buy prices",
    );
    expect(cardSettingsLine(input())).toBe("Ironman · 0.8 s");
    expect(cardSettingsLine(input({ profile: "normal", settings: { crocodileLevel: 3 } }))).toBe("Normal · Crocodile 3 · 1,000 coins · Buy Order prices");
    for (const share of [input(), input({ profile: "normal" })]) expect(shareCard(share, META, URLS).settingsLine).toBe(cardSettingsLine(share));
  });
});
