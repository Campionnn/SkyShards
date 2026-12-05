import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { buildCalculationParams } from "./calculationParams";
import { DataService } from "./dataService";
import { DEFAULT_CALCULATION_PARAMS } from "../constants";
import { FakeStorage, makeForm } from "../test/fixtures";

/**
 * `buildCalculationParams` is the only form -> CalculationParams mapping (revamp plan
 * P1.4). Ironman prices shards by farm rate (rates.json + the user's custom rates);
 * a Normal profile by the Bazaar, overlaid with the user's price overrides for the
 * selected price source. The Bazaar is stubbed; overrides live in a fake localStorage.
 */

/** Frozen like the real cache should be treated: DataService hands out the same object on every call. */
const BAZAAR = {
  buyOrder: Object.freeze({ C1: 100, C2: 200, R8: 5000 }),
  instantBuy: Object.freeze({ C1: 120, C2: 230, R8: 5600 }),
};

let storage: FakeStorage;
let bazaarSpy: MockInstance<DataService["loadShardCosts"]>;
const loadShardCosts = () => bazaarSpy;

beforeEach(() => {
  storage = FakeStorage.install();
  bazaarSpy = vi
    .spyOn(DataService.getInstance(), "loadShardCosts")
    .mockImplementation(async (instantBuy) => (instantBuy ? BAZAAR.instantBuy : BAZAAR.buyOrder));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Every setting changed from its default, so a field mapped from the wrong place shows. */
const CUSTOMISED = makeForm({
  shard: "Lizard King",
  quantity: 18,
  hunterFortune: 123.5,
  safariFortune: 21.5,
  excludeChameleon: true,
  frogBonus: true,
  newtLevel: 1,
  salamanderLevel: 2,
  lizardKingLevel: 3,
  leviathanLevel: 4,
  pythonLevel: 5,
  kingCobraLevel: 6,
  seaSerpentLevel: 7,
  tiamatLevel: 8,
  crocodileLevel: 9,
  kuudraTier: "t4",
  moneyPerHour: 2_500_000,
  customKuudraTime: true,
  kuudraTimeSeconds: 75,
  noWoodenBait: true,
  instantBuyPrices: true,
  craftPenalty: 1.5,
  materialsOnly: true,
  selectedShardKeys: ["R8"],
  shardQuantities: [{ shard: { id: "R8" }, quantity: 18 }],
});

const SETTINGS = {
  hunterFortune: 123.5,
  safariFortune: 21.5,
  excludeChameleon: true,
  frogBonus: true,
  newtLevel: 1,
  salamanderLevel: 2,
  lizardKingLevel: 3,
  leviathanLevel: 4,
  pythonLevel: 5,
  kingCobraLevel: 6,
  seaSerpentLevel: 7,
  tiamatLevel: 8,
  crocodileLevel: 9,
  kuudraTier: "t4",
  moneyPerHour: 2_500_000,
  customKuudraTime: true,
  kuudraTimeSeconds: 75,
  noWoodenBait: true,
  craftPenalty: 1.5,
} as const;

describe("buildCalculationParams — settings", () => {
  it("maps every setting to the same-named param, and nothing else (Ironman)", async () => {
    const params = await buildCalculationParams(CUSTOMISED, { C1: 10 });

    expect(params).toStrictEqual({ ...SETTINGS, customRates: { C1: 10 }, rateAsCoinValue: false });
    // Exactly the CalculationParams fields: the target, quantity, profile switch, price
    // source and multi-shard selection stay on the form.
    expect(Object.keys(params).sort()).toEqual(Object.keys(DEFAULT_CALCULATION_PARAMS).sort());
  });

  it("maps the same settings on a Normal profile; only the prices and the cost mode differ", async () => {
    const params = await buildCalculationParams({ ...CUSTOMISED, ironManView: false }, { C1: 10 });

    expect(params).toStrictEqual({ ...SETTINGS, customRates: { ...BAZAAR.instantBuy }, rateAsCoinValue: true });
  });

  it("reads a form saved before Safari Hunting Fortune existed as 0", async () => {
    const older = { ...CUSTOMISED };
    delete older.safariFortune;
    expect((await buildCalculationParams(older, {})).safariFortune).toBe(0);
  });

  it("passes craft penalty and money per hour through untouched", async () => {
    // Seconds stay seconds (calculateMultipliers converts them to hours); Infinity
    // ("Empty = ignore key cost") and null (older saved forms) both reach shardData as-is.
    for (const moneyPerHour of [Infinity, null, 0]) {
      const params = await buildCalculationParams(makeForm({ moneyPerHour, craftPenalty: 0.8 }), {});
      expect(params.moneyPerHour).toBe(moneyPerHour);
      expect(params.craftPenalty).toBe(0.8);
    }
    expect((await buildCalculationParams(makeForm({ ironManView: false, craftPenalty: 1000 }), {})).craftPenalty).toBe(1000);
  });
});

describe("buildCalculationParams — Ironman rates", () => {
  it("drops rates the user cleared (undefined) but keeps an explicit 0", async () => {
    const customRates = { C1: undefined, C2: 0, C3: 7.5 };
    const params = await buildCalculationParams(makeForm(), customRates);

    expect(params.customRates).toStrictEqual({ C2: 0, C3: 7.5 });
    expect(customRates).toStrictEqual({ C1: undefined, C2: 0, C3: 7.5 });
  });

  it("never touches the Bazaar or the stored price overrides", async () => {
    storage.setItem("custom_prices_buy_order", JSON.stringify({ C1: 1 }));
    storage.setItem("custom_prices_instant_buy", JSON.stringify({ C2: 2 }));

    for (const instantBuyPrices of [false, true]) {
      const params = await buildCalculationParams(makeForm({ instantBuyPrices }), { C3: 7.5 });
      expect(params.customRates).toStrictEqual({ C3: 7.5 });
      expect(params.rateAsCoinValue).toBe(false);
    }
    expect(loadShardCosts()).not.toHaveBeenCalled();
  });
});

describe("buildCalculationParams — Normal profile prices", () => {
  beforeEach(() => {
    storage.setItem("custom_prices_buy_order", JSON.stringify({ C2: 150, U1: 999 }));
    storage.setItem("custom_prices_instant_buy", JSON.stringify({ C1: 1, R8: 0 }));
  });

  it("uses buy-order prices overlaid with the buy-order overrides, ignoring Ironman rates", async () => {
    const params = await buildCalculationParams(makeForm({ ironManView: false, instantBuyPrices: false }), { C1: 10, C3: 7.5 });

    // C2 is overridden, U1 isn't on the Bazaar at all but has an override.
    expect(params.customRates).toStrictEqual({ C1: 100, C2: 150, R8: 5000, U1: 999 });
    expect(loadShardCosts()).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("switches both the Bazaar side and the override set with Use Instant Buy Prices", async () => {
    const params = await buildCalculationParams(makeForm({ ironManView: false, instantBuyPrices: true }), {});

    // An override of 0 is kept: the shard is free.
    expect(params.customRates).toStrictEqual({ C1: 1, C2: 230, R8: 0 });
    expect(loadShardCosts()).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("takes explicit overrides instead of the stored ones when given", async () => {
    const params = await buildCalculationParams(makeForm({ ironManView: false }), {}, new Map([["C1", 42]]));

    expect(params.customRates).toStrictEqual({ C1: 42, C2: 200, R8: 5000 });
  });

  it("falls back to plain Bazaar prices when the stored overrides are unreadable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    storage.setItem("custom_prices_buy_order", "{not json");

    const params = await buildCalculationParams(makeForm({ ironManView: false }), {});

    expect(params.customRates).toStrictEqual({ ...BAZAAR.buyOrder });
  });

  it("returns a fresh prices object, leaving the cached Bazaar snapshot alone", async () => {
    const params = await buildCalculationParams(makeForm({ ironManView: false }), {});

    expect(params.customRates).not.toBe(BAZAAR.buyOrder);
    expect(BAZAAR.buyOrder).toStrictEqual({ C1: 100, C2: 200, R8: 5000 });
  });
});
