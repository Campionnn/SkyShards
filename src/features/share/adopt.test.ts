import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { DEFAULT_FORM } from "../../context/initialForm";
import { buildData } from "../../services/shardData";
import { encodeShare } from "../../share/codec";
import type { ShareInput, SharePin } from "../../share/types";
import { loadDefaultRates, loadFusionJson } from "../../test/fixtures";
import type { RecipeOverride } from "../../types/types";
import { adoptPlan, PROFILE_KEYS, SETTING_KEYS, TARGET_FIELD_KEYS, takeCustomOffer, type CalculatorWrite, type OwnCalculator } from "./adopt";
import { openShare, type SharedSession } from "./sharedSession";

// "Use in my calculator" (the mockup's shared-extras → shared-used): what is written, what Undo writes back, the toast.

const fusion = loadFusionJson();
const data = buildData(fusion, loadDefaultRates(), DEFAULT_CALCULATION_PARAMS);
const shards = Object.values(data.shards);
const byName = new Map(shards.map((s) => [s.name, s]));
const iid = (name: string): string => byName.get(name)!.internal_id;
const idOf = (name: string): string => byName.get(name)!.id;
const SHARED_AT = Math.floor(Date.UTC(2026, 11, 16, 10, 12) / 60_000);

const pinOf = (name: string): SharePin => {
  const recipe = data.recipes[idOf(name)][0];
  return {
    out: iid(name),
    recipe: { a: data.shards[recipe.inputs[0]].internal_id, b: data.shards[recipe.inputs[1]].internal_id, outputQuantity: recipe.outputQuantity === 2 ? 2 : 1 },
  };
};

const rates = (n: number, factor: number): Record<string, number> =>
  Object.fromEntries(
    shards
      .filter((s) => s.rate > 0)
      .slice(0, n)
      .map((s) => [s.internal_id, Math.round(s.rate * factor) / 100]),
  );

const tiamatLink: ShareInput = {
  v: 1,
  kind: "calc",
  targets: [{ internalId: iid("Tiamat"), quantity: 1 }],
  profile: "ironman",
  instantBuyPrices: false,
  settings: { hunterFortune: 145, safariFortune: 40, tiamatLevel: 2, crocodileLevel: 10, kuudraTier: "t5", noWoodenBait: true },
  pins: [pinOf("Tiamat"), pinOf("Leviathan")],
  dataVersion: "40a6d1",
  sharedAt: SHARED_AT,
};

const sessionOf = (input: ShareInput): SharedSession => {
  const opened = openShare(encodeShare(input), shards, data.recipes, "40a6d1");
  if (!opened.ok) throw new Error(opened.error.reason);
  return opened.session;
};

const ownPins: RecipeOverride[] = [
  { shardId: idOf("Python"), recipe: null },
  { shardId: idOf("King Cobra"), recipe: data.recipes[idOf("King Cobra")][0] },
];

/** A Normal player on Instant Buy with 2 targets, 2 pins, 4 custom rates and 2 custom prices per source. */
const own: OwnCalculator = {
  form: {
    ...DEFAULT_FORM,
    ironManView: false,
    instantBuyPrices: true,
    craftPenalty: 1000,
    hunterFortune: 300,
    pythonLevel: 10,
    frogBonus: true,
    moneyPerHour: 2_500_000,
    materialsOnly: true,
    selectedShardKeys: [idOf("Python"), idOf("King Cobra")],
    shardQuantities: [
      { shard: { id: idOf("Python") }, quantity: 64 },
      { shard: { id: idOf("King Cobra") }, quantity: 2 },
    ],
  },
  targets: [
    { shard: idOf("Python"), quantity: 64 },
    { shard: idOf("King Cobra"), quantity: 2 },
  ],
  pins: ownPins,
  customRates: { [idOf("Grove")]: 99, [idOf("Mist")]: 12, [idOf("Flash")]: 1.5, [idOf("Cod")]: 7, [idOf("Verdant")]: undefined },
  customPrices: {
    buyOrder: new Map([
      [idOf("Grove"), 10],
      [idOf("Mist"), 20],
    ]),
    instantBuy: new Map([
      [idOf("Grove"), 11],
      [idOf("Mist"), 21],
    ]),
  },
};

/** The calculator after a write (how share-ui applies it). */
const apply = (state: OwnCalculator, write: CalculatorWrite): OwnCalculator => ({
  form: { ...state.form, ...write.form },
  targets: write.targets,
  pins: write.pins,
  customRates: write.customRates ?? state.customRates,
  customPrices: write.customPrices ? { ...state.customPrices, [write.customPrices.source]: write.customPrices.prices } : state.customPrices,
});

const withoutTargetFields = (form: OwnCalculator["form"]) =>
  Object.fromEntries(Object.entries(form).filter(([key]) => !(TARGET_FIELD_KEYS as readonly string[]).includes(key)));

describe("the form's fields", () => {
  it("are each a setting, the profile or a target field (a new form field must be placed here)", () => {
    const placed = [...SETTING_KEYS, ...PROFILE_KEYS, ...TARGET_FIELD_KEYS].sort();
    expect(placed).toEqual(Object.keys(DEFAULT_FORM).sort());
    expect(new Set(placed).size).toBe(placed.length);
  });
});

describe("adoptPlan", () => {
  it("shared-used: replaces the targets, every setting, the profile and the pins; Undo puts them back", () => {
    const session = sessionOf(tiamatLink);
    const plan = adoptPlan(session, own, false);

    expect(plan.write.targets).toEqual([{ shard: idOf("Tiamat"), quantity: 1 }]);
    expect(plan.write.pins).toEqual(session.state.pins);
    expect(plan.write.pins.map((p) => p.shardId)).toEqual([idOf("Tiamat"), idOf("Leviathan")]);
    // Every setting, defaults included (Python level back to 0, Frog bonus off, Money per Hour unset).
    expect(Object.keys(plan.write.form).sort()).toEqual([...SETTING_KEYS, "ironManView"].sort());
    expect(plan.write.form).toMatchObject({
      ironManView: true,
      hunterFortune: 145,
      pythonLevel: 0,
      frogBonus: false,
      moneyPerHour: Infinity,
      craftPenalty: 0.8,
    });

    const after = apply(own, plan.write);
    // The result's settings equal the link's; the target fields stay for the calculator's projection; an Ironman link
    // carries no price source, so the player's Instant Buy stays.
    expect(withoutTargetFields({ ...after.form, instantBuyPrices: false })).toEqual(withoutTargetFields(session.state.form));
    expect(after.form.instantBuyPrices).toBe(true);
    expect(after.form.selectedShardKeys).toEqual(own.form.selectedShardKeys);
    // Custom rates / prices untouched without the tick.
    expect(plan.write).not.toHaveProperty("customRates");
    expect(plan.write).not.toHaveProperty("customPrices");
    expect(after.customRates).toBe(own.customRates);

    expect(plan.toast).toEqual({ title: "Now using the shared calculation", description: "It replaced your targets, settings and 2 pinned recipes." });

    const undone = apply(after, plan.undo);
    expect(undone).toEqual(own);
    expect(plan.undo.pins[1].recipe).toBe(ownPins[1].recipe);
  });

  it("writes nothing but targets, form, pins and (with the tick) custom values: never the inventory", () => {
    const session = sessionOf({ ...tiamatLink, customRates: rates(12, 150), inventory: { owned: { [iid("Grove")]: 640 }, disabled: [], attributes: {} } });
    expect(session.useInventory).toBe(true);
    const plan = adoptPlan(session, own, true);
    expect(Object.keys(plan.write).sort()).toEqual(["customRates", "form", "pins", "targets"]);
    expect(Object.keys(plan.undo).sort()).toEqual(["customRates", "form", "pins", "targets"]);
  });

  it("shared-extras with the tick: their 12 custom rates replace your 4 (Ironman)", () => {
    const session = sessionOf({ ...tiamatLink, customRates: rates(12, 150) });
    expect(takeCustomOffer(session, own)).toEqual({ kind: "rates", theirs: 12, yours: 4, label: "Also take their 12 custom rates (replaces your 4)" });

    const plan = adoptPlan(session, own, true);
    expect(plan.write.customRates).toEqual(session.state.customRates);
    expect(Object.keys(plan.write.customRates ?? {})).toHaveLength(12);
    expect(plan.undo.customRates).toEqual({ [idOf("Grove")]: 99, [idOf("Mist")]: 12, [idOf("Flash")]: 1.5, [idOf("Cod")]: 7 });
    expect(plan.toast.description).toBe("It replaced your targets, settings, 2 pinned recipes and 4 custom rates.");
    // A copy: the session's own object stays the session's.
    expect(plan.write.customRates).not.toBe(session.state.customRates);

    // Without the tick the same link leaves them.
    expect(adoptPlan(session, own, false).write).not.toHaveProperty("customRates");
  });

  it("a Normal link: its price source, and with the tick its prices for that source only", () => {
    const normal: ShareInput = {
      ...tiamatLink,
      targets: [{ internalId: iid("Leviathan"), quantity: 4 }],
      profile: "normal",
      instantBuyPrices: false,
      settings: { crocodileLevel: 10, craftPenalty: 2500 },
      pins: [],
      customPrices: { [iid("Sea Serpent")]: 48_000, [iid("Verdant")]: 950, [iid("Grove")]: 1_200 },
    };
    const session = sessionOf(normal);
    expect(takeCustomOffer(session, own)).toEqual({ kind: "prices", theirs: 3, yours: 2, label: "Also take their 3 custom prices (replaces your 2)" });

    const plan = adoptPlan(session, own, true);
    expect(plan.write.form).toMatchObject({ ironManView: false, instantBuyPrices: false, crocodileLevel: 10, craftPenalty: 2500, hunterFortune: 0 });
    expect(plan.write.customPrices).toEqual({
      source: "buyOrder",
      prices: new Map([
        [idOf("Sea Serpent"), 48_000],
        [idOf("Verdant"), 950],
        [idOf("Grove"), 1_200],
      ]),
    });
    expect(plan.undo.customPrices).toEqual({ source: "buyOrder", prices: new Map(own.customPrices.buyOrder) });
    expect(plan.toast.description).toBe("It replaced your targets, settings, 2 pinned recipes and 2 custom prices.");

    const after = apply(own, plan.write);
    expect(after.customPrices.instantBuy).toBe(own.customPrices.instantBuy);
    expect(withoutTargetFields(after.form)).toEqual(withoutTargetFields(session.state.form));
    expect(apply(after, plan.undo)).toEqual(own);
  });

  it("offers no tick and writes no custom values when the link has none", () => {
    const session = sessionOf(tiamatLink);
    expect(takeCustomOffer(session, own)).toBeNull();
    expect(adoptPlan(session, own, true).write).not.toHaveProperty("customRates");
    // Rates in a Normal link aren't read there: no offer either.
    expect(takeCustomOffer(sessionOf({ ...tiamatLink, profile: "normal", settings: {}, customRates: rates(3, 150) }), own)).toBeNull();
  });

  it("says nothing about pins or custom values the player didn't have", () => {
    const fresh: OwnCalculator = { form: DEFAULT_FORM, targets: [], pins: [], customRates: {}, customPrices: { buyOrder: new Map(), instantBuy: new Map() } };
    const session = sessionOf({ ...tiamatLink, customRates: rates(12, 150) });
    expect(takeCustomOffer(session, fresh)?.label).toBe("Also take their 12 custom rates");
    const plan = adoptPlan(session, fresh, true);
    expect(plan.toast.description).toBe("It replaced your targets and settings.");
    expect(plan.undo).toMatchObject({ targets: [], pins: [], customRates: {} });
  });

  it("applies the target list's rules to a link's list (duplicates, Chameleon single-only)", () => {
    const crafted = sessionOf({
      ...tiamatLink,
      targets: [
        { internalId: iid("Tiamat"), quantity: 1 },
        { internalId: iid("Chameleon"), quantity: 1 },
        { internalId: iid("Tiamat"), quantity: 5 },
      ],
    });
    expect(adoptPlan(crafted, own, false).write.targets).toEqual([{ shard: idOf("Tiamat"), quantity: 1 }]);
  });
});
