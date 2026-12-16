import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../constants";
import { DEFAULT_FORM } from "../context/initialForm";
import { moneySet as appMoneySet } from "../features/calculator/settings/values";
import { buildData } from "../services/shardData";
import { loadDefaultRates, loadFusionJson } from "../test/fixtures";
import { shareInputFromState, shareSettingsOf, stateFromShareInput, type ShareableState } from "./appState";
import { decodeShare, encodeShare } from "./codec";

const fusion = loadFusionJson();
const data = buildData(fusion, loadDefaultRates(), DEFAULT_CALCULATION_PARAMS);
const shards = Object.values(data.shards);
const NOW = Date.UTC(2026, 11, 16, 16, 30, 45);
describe("shareSettingsOf", () => {
  it("is empty for the defaults, on both profiles", () => {
    expect(shareSettingsOf(DEFAULT_FORM)).toEqual({});
    expect(shareSettingsOf({ ...DEFAULT_FORM, ironManView: false, craftPenalty: 1000, instantBuyPrices: true })).toEqual({});
    // Older saves: null / 0 money and an unset kuudra time mean "not set".
    expect(shareSettingsOf({ ...DEFAULT_FORM, moneyPerHour: null })).toEqual({});
    expect(shareSettingsOf({ ...DEFAULT_FORM, moneyPerHour: 0, kuudraTimeSeconds: null })).toEqual({});
  });

  it("keeps what differs", () => {
    expect(
      shareSettingsOf({
        ...DEFAULT_FORM,
        hunterFortune: 153,
        tiamatLevel: 10,
        crocodileLevel: 4,
        kuudraTier: "t5",
        moneyPerHour: 2_500_000,
        customKuudraTime: true,
        kuudraTimeSeconds: 300,
        frogBonus: true,
        craftPenalty: 1000,
      }),
    ).toEqual({
      hunterFortune: 153,
      tiamatLevel: 10,
      crocodileLevel: 4,
      kuudraTier: "t5",
      moneyPerHour: 2_500_000,
      customKuudraTime: true,
      kuudraTimeSeconds: 300,
      frogBonus: true,
      craftPenalty: 1000,
    });
  });

  it("reads Money per Hour like the settings column does", () => {
    for (const money of [Infinity, -Infinity, null, 0, -5, 1, 2.5e6, NaN]) {
      expect(shareSettingsOf({ ...DEFAULT_FORM, moneyPerHour: money }).moneyPerHour !== undefined, String(money)).toBe(appMoneySet(money));
    }
  });
});

describe("shareInputFromState ↔ stateFromShareInput", () => {
  const tiamatRecipe = data.recipes.L6[0];
  const cobraRecipe = data.recipes.R54.find((recipe) => recipe.outputQuantity === 2) ?? data.recipes.R54[0];
  const state: ShareableState = {
    form: { ...DEFAULT_FORM, hunterFortune: 153, safariFortune: 30, pythonLevel: 10, tiamatLevel: 7, kuudraTier: "t4", noWoodenBait: true },
    targets: [
      { shard: "L6", quantity: 2 },
      { shard: "R54", quantity: 64 },
      { shard: "C1", quantity: 1 },
    ],
    pins: [
      { shardId: "L6", recipe: tiamatRecipe },
      { shardId: "R54", recipe: cobraRecipe },
      { shardId: "C1", recipe: null },
    ],
    shards,
    dataVersion: "0a1b2c",
    now: NOW,
    customRates: { C1: 12.5, L6: 0.25 },
    customPrices: new Map([["R9", 1004.3]]),
    inventory: {
      owned: new Map([
        ["C1", 640],
        ["C2", 3],
      ]),
      disabled: new Set(["C2"]),
      attributes: new Map([["L6", 96]]),
    },
  };

  it("writes internal ids, the non-default settings and the time in minutes", () => {
    const input = shareInputFromState(state);
    expect(input).toEqual({
      v: 1,
      kind: "calc",
      targets: [
        { internalId: "SHARD_TIAMAT", quantity: 2 },
        { internalId: "SHARD_KING_COBRA", quantity: 64 },
        { internalId: "SHARD_GROVE", quantity: 1 },
      ],
      profile: "ironman",
      instantBuyPrices: false,
      settings: { hunterFortune: 153, safariFortune: 30, pythonLevel: 10, tiamatLevel: 7, kuudraTier: "t4", noWoodenBait: true },
      pins: [
        {
          out: "SHARD_TIAMAT",
          recipe: {
            a: fusion.shards[tiamatRecipe.inputs[0]].internal_id,
            b: fusion.shards[tiamatRecipe.inputs[1]].internal_id,
            outputQuantity: tiamatRecipe.outputQuantity,
          },
        },
        {
          out: "SHARD_KING_COBRA",
          recipe: {
            a: fusion.shards[cobraRecipe.inputs[0]].internal_id,
            b: fusion.shards[cobraRecipe.inputs[1]].internal_id,
            outputQuantity: cobraRecipe.outputQuantity,
          },
        },
        { out: "SHARD_GROVE", recipe: null },
      ],
      customRates: { SHARD_GROVE: 12.5, SHARD_TIAMAT: 0.25 },
      customPrices: { SHARD_PYTHON: 1004.3 },
      inventory: { owned: { SHARD_GROVE: 640, SHARD_MIST: 3 }, disabled: ["SHARD_MIST"], attributes: { SHARD_TIAMAT: 96 } },
      dataVersion: "0a1b2c",
      sharedAt: Math.floor(NOW / 60_000),
    });
  });

  it("comes back as the same calculator state through a code", () => {
    const decoded = decodeShare(encodeShare(shareInputFromState(state)));
    if (!decoded.ok) throw new Error(decoded.reason);
    const back = stateFromShareInput(decoded.input, shards, data.recipes);
    expect(back.form).toEqual(state.form);
    expect(back.targets).toEqual(state.targets);
    expect(back.pins).toEqual(state.pins);
    expect(back.pins[0].recipe).toBe(tiamatRecipe); // the loaded recipe object, as the calculator's own pins hold
    expect(back.customRates).toEqual(state.customRates);
    expect(back.customPrices).toEqual(state.customPrices);
    expect(back.inventory).toEqual(state.inventory);
    expect(back.unknownShards).toEqual([]);
    expect(back.droppedPins).toBe(0);
  });

  it("brings a Normal profile's price source and craft penalty", () => {
    const normal = { ...state, form: { ...DEFAULT_FORM, ironManView: false, instantBuyPrices: true, craftPenalty: 1000 } };
    const input = shareInputFromState({ ...normal, customRates: null, customPrices: null, inventory: null });
    expect(input).toMatchObject({ profile: "normal", instantBuyPrices: true, settings: {} });
    expect(input).not.toHaveProperty("customRates");
    expect(input).not.toHaveProperty("inventory");
    expect(stateFromShareInput(input, shards, data.recipes).form).toEqual(normal.form);
    // Ironman ignores the price source: a link never carries the hidden switch.
    expect(shareInputFromState({ ...state, form: { ...state.form, instantBuyPrices: true } }).instantBuyPrices).toBe(false);
  });

  it("leaves out and reports shards and recipes the loaded data doesn't have", () => {
    const input = shareInputFromState(state);
    input.targets.push({ internalId: "SHARD_GONE", quantity: 5 });
    input.pins = [
      { out: "SHARD_GONE", recipe: null }, // its shard is gone: dropped
      { out: "SHARD_TIAMAT", recipe: { a: "SHARD_GROVE", b: "SHARD_GROVE", outputQuantity: 2 } }, // no such recipe: dropped
      { out: "SHARD_PYTHON", recipe: { a: "SHARD_GONE", b: "SHARD_GROVE", outputQuantity: 1 } }, // an input is gone: dropped
      { out: "SHARD_TIAMAT", recipe: null }, // the first pin per shard that resolves wins
      { out: "SHARD_TIAMAT", recipe: { a: "SHARD_GROVE", b: "SHARD_MIST", outputQuantity: 1 } }, // a second one: not counted
    ];
    input.customRates = { SHARD_GONE: 1 };
    const back = stateFromShareInput(input, shards, data.recipes);
    expect(back.targets.map((t) => t.shard)).toEqual(["L6", "R54", "C1"]);
    expect(back.pins).toEqual([{ shardId: "L6", recipe: null }]);
    expect(back.customRates).toEqual({});
    expect(back.unknownShards).toEqual(["SHARD_GONE"]);
    expect(back.droppedPins).toBe(3);
  });

  it("leaves the form's target fields to the calculator's projection", () => {
    const back = stateFromShareInput(shareInputFromState(state), shards, data.recipes);
    expect(back.form).toMatchObject({ shard: "", quantity: 1, materialsOnly: false, selectedShardKeys: [], shardQuantities: [] });
  });
});
