import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { DEFAULT_FORM } from "../../context/initialForm";
import { buildData } from "../../services/shardData";
import { buildShareMeta } from "../../share/meta";
import { loadDefaultRates, loadFusionJson } from "../../test/fixtures";
import { shareLinkFromCalculator, type CalculatorShareSource } from "./shareLinkFromCalculator";
import { previewImages, previewMeta, previewPath, sharePreviewOf } from "./sharePreviewModel";

// The popover's Discord preview (mockup states popover, popover-many, popover-long / -short): the real card and embed decide.

const fusion = loadFusionJson();
const data = buildData(fusion, loadDefaultRates(), DEFAULT_CALCULATION_PARAMS);
const shards = Object.values(data.shards);
const byName = new Map(shards.map((s) => [s.name, s]));
const idOf = (name: string): string => byName.get(name)!.id;
const meta = previewMeta(shards, "40a6d1");

const source = (targets: CalculatorShareSource["targets"], extra: Partial<CalculatorShareSource> = {}): CalculatorShareSource => ({
  form: { ...DEFAULT_FORM, hunterFortune: 145, kuudraTier: "t5" },
  targets,
  pins: [],
  shards,
  customRates: {},
  customPrices: new Map(),
  used: { custom: false, inventory: false },
  dataVersion: "40a6d1",
  now: Date.UTC(2026, 11, 16, 10, 0),
  ...extra,
});

const modelOf = (s: CalculatorShareSource) => {
  const model = shareLinkFromCalculator(s);
  if (!model.ok) throw new Error(model.reason);
  return model;
};

describe("sharePreviewOf", () => {
  it("is the build's share-meta for the page's shards", () => {
    expect(meta.shards).toEqual(buildShareMeta(fusion, "40a6d1").shards);
  });

  it("names the share and its images as the Function does", () => {
    expect(previewPath({ code: "1QKb" })).toBe("/c/1QKb");
    expect(previewPath({ id: "Ab3dE6fG9h" })).toBe("/s/Ab3dE6fG9h");
    expect(previewImages({ code: "1QKb" }).card).toBe("https://api.skyshards.com/skyshards/share/c/1QKb.png?v=abcd1234");
    expect(previewImages({ id: "Ab3dE6fG9h" }).og).toBe("https://api.skyshards.com/skyshards/share/Ab3dE6fG9h/og.png?v=abcd1234");
  });

  it("popover: one target → no picture (title, settings line, icon)", () => {
    const model = modelOf(source([{ shard: idOf("Tiamat"), quantity: 1 }]));
    const { card, picture } = sharePreviewOf(model.input, { code: model.code }, meta);
    expect(picture).toBe(false);
    expect(card.title).toBe("1x Tiamat");
    expect(card.settingsLine).toBe("Ironman · Hunting Fortune 145 · Kraken T5 · Craft Penalty 0.8 s");
    expect(card.targets[0].iconPath).toBe(`/shardIcons/${idOf("Tiamat")}.png`);
  });

  it("popover-many: 2+ targets → the picture", () => {
    const many = shards.filter((s, i) => i % 7 === 3 && s.name !== "Chameleon").slice(0, 44);
    const model = modelOf(source(many.map((s) => ({ shard: s.id, quantity: 2 }))));
    const { card, picture } = sharePreviewOf(model.input, { code: model.code }, meta);
    expect(picture).toBe(true);
    expect(card.title).toMatch(/^44 shards: /);
  });

  it("popover-long / -short: a code too long for its image URLs has no picture; its /s/ link has one", () => {
    let seed = 7;
    const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
    const all = shards.filter((s) => s.name !== "Chameleon");
    const model = modelOf(
      source(
        all.map((s) => ({ shard: s.id, quantity: 1 + Math.floor(next() * 5_000) })),
        { customRates: Object.fromEntries(shards.map((s) => [s.id, Math.round(next() * 900_000) / 100])), used: { custom: true, inventory: false } },
      ),
    );
    expect(model.long).toBe(true);
    expect(sharePreviewOf(model.input, { code: model.code }, meta).picture).toBe(false);
    expect(sharePreviewOf(model.input, { id: "Ab3dE6fG9h" }, meta).picture).toBe(true);
  });
});
