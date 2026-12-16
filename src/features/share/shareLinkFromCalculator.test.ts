import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { DEFAULT_FORM } from "../../context/initialForm";
import { buildData } from "../../services/shardData";
import type { InventoryState } from "../../share/appState";
import { decodeShare } from "../../share/codec";
import { loadDefaultRates, loadFusionJson } from "../../test/fixtures";
import type { RecipeOverride } from "../../types/types";
import { openShare } from "./sharedSession";
import { customUsed, DEFAULT_SHARE_OPTIONS, shareLinkFromCalculator, type CalculatorShareSource } from "./shareLinkFromCalculator";

// The Share popover's states of the mockup (research/share/mockup/NOTES.md): place-empty, popover, popover-rates,
// popover-prices, popover-inv, popover-inv-on, popover-long, popover-many, on the real fusion data and codec.

const fusion = loadFusionJson();
const data = buildData(fusion, loadDefaultRates(), DEFAULT_CALCULATION_PARAMS);
const shards = Object.values(data.shards);
const byName = new Map(shards.map((s) => [s.name, s]));
const idOf = (name: string): string => byName.get(name)!.id;
const NOW = Date.UTC(2026, 11, 16, 10, 12, 30);
const DATA_VERSION = "40a6d1";

const NO_INVENTORY: InventoryState = { owned: new Map(), disabled: new Set(), attributes: new Map() };

const pins: RecipeOverride[] = [
  { shardId: idOf("Tiamat"), recipe: data.recipes[idOf("Tiamat")][0] },
  { shardId: idOf("Leviathan"), recipe: null },
];

const tiamat: CalculatorShareSource = {
  form: { ...DEFAULT_FORM, hunterFortune: 145, safariFortune: 40, tiamatLevel: 2, kuudraTier: "t5", shard: "Tiamat", quantity: 1 },
  targets: [{ shard: idOf("Tiamat"), quantity: 1 }],
  pins,
  shards,
  customRates: {},
  customPrices: new Map(),
  inventory: NO_INVENTORY,
  used: { custom: false, inventory: false },
  dataVersion: DATA_VERSION,
  now: NOW,
};

/** `n` directly farmed shards with their own rates. */
const ratesOf = (n: number): Record<string, number> =>
  Object.fromEntries(
    shards
      .filter((s) => s.rate > 0)
      .slice(0, n)
      .map((s) => [s.id, Math.round(s.rate * 130) / 100]),
  );

/** `types` owned shards (not Tiamat) with 1…`max` each, `attributes` attribute levels, 4 excluded. */
const inventoryOf = (types: number, max: number, attributes: number): InventoryState => {
  let seed = 12_345;
  const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  const others = shards.filter((s) => s.name !== "Tiamat");
  return {
    owned: new Map(others.slice(0, types).map((s) => [s.id, 1 + Math.floor(next() * max)])),
    disabled: new Set(others.slice(0, 4).map((s) => s.id)),
    attributes: new Map(others.slice(0, attributes).map((s) => [s.id, 1 + Math.floor(next() * 60)])),
  };
};

const ok = (model: ReturnType<typeof shareLinkFromCalculator>) => {
  if (!model.ok) throw new Error(model.reason);
  return model;
};

describe("shareLinkFromCalculator", () => {
  it("place-empty: unavailable without a target", () => {
    expect(shareLinkFromCalculator({ ...tiamat, targets: [] })).toEqual({ ok: false, reason: "Pick a target shard first" });
    // Shards not loaded yet: nothing a link could name.
    expect(shareLinkFromCalculator({ ...tiamat, shards: [] })).toEqual({ ok: false, reason: "Pick a target shard first" });
  });

  it("popover: Tiamat ×1 with 2 pins, a short /c/ link, no options", () => {
    const model = ok(shareLinkFromCalculator(tiamat));
    expect(model.options).toEqual([]);
    expect(model.long).toBe(false);
    expect(model.url).toBe(`https://skyshards.com/c/${model.code}`);
    expect(model.codeUrl).toBe(model.url);
    expect(model.length).toBe(model.codeUrl.length);
    expect(model.length).toBeLessThanOrEqual(80);
    expect(model.input).toMatchObject({
      profile: "ironman",
      targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
      settings: { hunterFortune: 145, safariFortune: 40, tiamatLevel: 2, kuudraTier: "t5" },
      sharedAt: Math.floor(NOW / 60_000),
      dataVersion: DATA_VERSION,
    });
    expect(model.input).not.toHaveProperty("customRates");
    expect(model.input).not.toHaveProperty("inventory");

    // The receiver's page opens the same calculator.
    const opened = openShare(model.code, shards, data.recipes, DATA_VERSION);
    if (!opened.ok) throw new Error(opened.error.reason);
    expect(opened.session.state.targets).toEqual(tiamat.targets);
    expect(opened.session.state.pins).toEqual(pins);
    expect(opened.session.state.form).toMatchObject({ hunterFortune: 145, safariFortune: 40, tiamatLevel: 2, kuudraTier: "t5", ironManView: true });
    expect(opened.session.meta).toBe("1x Tiamat · Ironman · shared 16 Dec 2026");
  });

  it("builds the link on the page's site when asked", () => {
    const model = ok(shareLinkFromCalculator({ ...tiamat, site: "http://localhost:5181/" }));
    expect(model.url).toBe(`http://localhost:5181/c/${model.code}`);
  });

  it("popover-rates: the result used 12 custom rates → on by default; off leaves them out", () => {
    const unset = shards.find((s) => !(s.id in ratesOf(12)))!.id;
    const source = { ...tiamat, customRates: { ...ratesOf(12), [unset]: undefined, NOT_A_SHARD: 5 }, used: { custom: true, inventory: false } };
    const on = ok(shareLinkFromCalculator(source));
    expect(on.options).toEqual([
      {
        key: "custom",
        label: "Include my custom rates (12)",
        hint: "This result used your own rates. Without them the link opens with the default rates, so its numbers differ from yours.",
        count: "12",
        on: true,
      },
    ]);
    expect(Object.keys(on.input.customRates ?? {})).toHaveLength(12);
    const decoded = decodeShare(on.code);
    expect(decoded.ok && Object.keys(decoded.input.customRates ?? {}).length).toBe(12);

    const off = ok(shareLinkFromCalculator(source, { ...DEFAULT_SHARE_OPTIONS, includeCustom: false }));
    expect(off.options[0].on).toBe(false);
    expect(off.input).not.toHaveProperty("customRates");
    expect(off.code.length).toBeLessThan(on.code.length);
  });

  it("offers custom values only when the shown result used them", () => {
    const model = ok(shareLinkFromCalculator({ ...tiamat, customRates: ratesOf(12), used: { custom: false, inventory: false } }));
    expect(model.options).toEqual([]);
    expect(model.input).not.toHaveProperty("customRates");
    // Used, but none left that a link can carry (unknown ids, unset values): nothing to offer.
    expect(ok(shareLinkFromCalculator({ ...tiamat, customRates: { NOT_A_SHARD: 5 }, used: { custom: true, inventory: false } })).options).toEqual([]);
  });

  it("popover-prices: Normal, 3 custom prices for its price source", () => {
    const normal: CalculatorShareSource = {
      ...tiamat,
      form: { ...DEFAULT_FORM, ironManView: false, instantBuyPrices: true, craftPenalty: 1000, crocodileLevel: 10 },
      targets: [{ shard: idOf("Leviathan"), quantity: 4 }],
      pins: [],
      customRates: ratesOf(5),
      customPrices: new Map([
        [idOf("Grove"), 1_200],
        [idOf("Verdant"), 950],
        [idOf("Sea Serpent"), 48_000],
      ]),
      used: { custom: true, inventory: false },
    };
    const model = ok(shareLinkFromCalculator(normal));
    expect(model.options.map((o) => [o.label, o.count, o.on])).toEqual([["Include my custom prices (3)", "3", true]]);
    expect(model.options[0].hint).toBe(
      "This result used your own Bazaar prices for some shards. Without them the link uses live Bazaar prices for every shard.",
    );
    expect(model.input).toMatchObject({ profile: "normal", instantBuyPrices: true, customPrices: { SHARD_GROVE: 1_200, SHARD_VERDANT: 950 } });
    // Normal never sends the Ironman rates.
    expect(model.input).not.toHaveProperty("customRates");
  });

  it("popover-inv / popover-inv-on: the result used the inventory → offered off; on, still a /c/ link", () => {
    const source = { ...tiamat, customRates: ratesOf(12), inventory: inventoryOf(240, 2_000, 120), used: { custom: true, inventory: true } };
    const off = ok(shareLinkFromCalculator(source));
    expect(off.options.map((o) => [o.key, o.label, o.count, o.on])).toEqual([
      ["custom", "Include my custom rates (12)", "12", true],
      ["inventory", "Include my inventory (240 types)", "240 types", false],
    ]);
    expect(off.options[1].hint).toBe("Off by default. Anyone with the link sees every shard you own and how many.");
    expect(off.input).not.toHaveProperty("inventory");

    const on = ok(shareLinkFromCalculator(source, { includeCustom: true, includeInventory: true }));
    expect(on.options[1].on).toBe(true);
    expect(on.long).toBe(false);
    expect(on.url).toBe(on.codeUrl);
    expect(on.length).toBeGreaterThan(500);
    expect(on.length).toBeLessThanOrEqual(1_900);
    // The receiver gets the inventory, its exclusions and attribute levels.
    const opened = openShare(on.code, shards, data.recipes, DATA_VERSION);
    if (!opened.ok) throw new Error(opened.error.reason);
    expect(opened.session.state.inventory).toEqual(source.inventory);
    expect(opened.session.inventoryMeta).toBe("Theirs · 240 types · 120 attributes");

    // Not used by the shown result: not offered, never sent.
    const unused = ok(shareLinkFromCalculator({ ...source, used: { custom: true, inventory: false } }, { includeCustom: true, includeInventory: true }));
    expect(unused.options.map((o) => o.key)).toEqual(["custom"]);
    expect(unused.input).not.toHaveProperty("inventory");
  });

  it("popover-long: a complete inventory + many rates is over 1,900 characters → waits for the /s/ link", () => {
    // The mockup's "collector" (+ 40 rates) lands right at ~1,900; 150 rates keep this one well past the limit.
    const source = {
      ...tiamat,
      customRates: ratesOf(150),
      inventory: inventoryOf(shards.length, 20_000, shards.length),
      used: { custom: true, inventory: true },
    };
    const model = ok(shareLinkFromCalculator(source, { includeCustom: true, includeInventory: true }));
    expect(model.long).toBe(true);
    expect(model.url).toBeNull();
    expect(model.length).toBeGreaterThan(1_900);
    expect(model.codeUrl).toBe(`https://skyshards.com/c/${model.code}`);
  });

  it("popover-many: 44 targets stay a short /c/ link", () => {
    const many = shards.filter((s, i) => i % 7 === 3 && s.name !== "Chameleon").slice(0, 44);
    const model = ok(
      shareLinkFromCalculator({ ...tiamat, pins: [], targets: many.map((s, i) => ({ shard: s.id, quantity: [1, 2, 4, 8, 16, 32, 64][i % 7] })) }),
    );
    expect(model.input.targets).toHaveLength(44);
    expect(model.long).toBe(false);
    expect(model.length).toBeLessThan(400);
  });

  it("leaves out targets and pins the loaded data doesn't know", () => {
    const model = ok(
      shareLinkFromCalculator({ ...tiamat, targets: [...tiamat.targets, { shard: "X999", quantity: 3 }], pins: [...pins, { shardId: "X999", recipe: null }] }),
    );
    expect(model.input.targets).toEqual([{ internalId: "SHARD_TIAMAT", quantity: 1 }]);
    expect(model.input.pins).toHaveLength(2);
  });
});

describe("customUsed", () => {
  it("reads the rates on Ironman and the price source's prices on Normal", () => {
    expect(customUsed({ ironManView: true }, { C1: 5 }, new Map())).toBe(true);
    expect(customUsed({ ironManView: true }, { C1: undefined }, new Map([["C1", 5]]))).toBe(false);
    expect(customUsed({ ironManView: false }, { C1: 5 }, new Map())).toBe(false);
    expect(customUsed({ ironManView: false }, {}, new Map([["C1", 5]]))).toBe(true);
  });
});
