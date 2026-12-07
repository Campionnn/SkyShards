import { describe, expect, it } from "vitest";
import type { CalculationFormData } from "../../schemas";
import { summarizeProfile } from "./profileSummary";
import type { YouState } from "./youStore";

const FORM = {
  shard: "",
  quantity: 1,
  hunterFortune: 181,
  excludeChameleon: false,
  frogBonus: false,
  newtLevel: 10,
  salamanderLevel: 9,
  lizardKingLevel: 0,
  leviathanLevel: 0,
  pythonLevel: 5,
  kingCobraLevel: 0,
  seaSerpentLevel: 0,
  tiamatLevel: 7,
  crocodileLevel: 10,
  kuudraTier: "t5",
  moneyPerHour: null,
  customKuudraTime: false,
  kuudraTimeSeconds: null,
  noWoodenBait: false,
  ironManView: true,
  instantBuyPrices: false,
  craftPenalty: 0.8,
  materialsOnly: false,
} satisfies CalculationFormData;

const EMPTY: YouState = {
  inventory: new Map(),
  ownedAttributes: new Map(),
  disabledShards: new Set(),
  useInventory: false,
  customRates: {},
  customPrices: { buyOrder: new Map(), instantBuy: new Map() },
  profileMeta: null,
};

describe("summarizeProfile", () => {
  it("counts the player's data", () => {
    const summary = summarizeProfile(
      {
        ...EMPTY,
        inventory: new Map([
          ["C11", 300],
          ["E33", 20],
          ["R45", 6],
          // Hand-edited zero/negative counts aren't owned shards.
          ["C1", 0],
          ["U8", -2],
        ]),
        // Grove 96 (common cap), Salamander 63 (one short of 64), Tiamat 24 (legendary cap), Lunar Moth 40 (over the epic cap), and an id without a rarity.
        ownedAttributes: new Map([
          ["C1", 96],
          ["U8", 63],
          ["L6", 24],
          ["E13", 40],
          ["X1", 500],
          ["R9", 0],
        ]),
        // Ghost is owned; C1 has a zero count and C99 isn't in the inventory: not counted.
        disabledShards: new Set(["E33", "C1", "C99"]),
        customRates: { C11: 5000, E33: 1 },
        customPrices: {
          buyOrder: new Map([["C11", 100]]),
          instantBuy: new Map([
            ["C11", 120],
            ["E33", 9000],
            ["R45", 1],
          ]),
        },
        profileMeta: { username: "Ke5o", profileName: "Banana", lastImportTime: 1 },
      },
      FORM,
    );
    expect(summary).toEqual({
      profileType: "ironman",
      profileMeta: { username: "Ke5o", profileName: "Banana", lastImportTime: 1 },
      shardsOwned: 326,
      shardTypes: 3,
      attributes: 5,
      attributesMaxed: 3,
      excludedShards: 1,
      customRates: 2,
      customPrices: { buyOrder: 1, instantBuy: 3 },
      stats: {
        hunterFortune: 181,
        safariFortune: 0,
        levels: {
          newtLevel: 10,
          salamanderLevel: 9,
          lizardKingLevel: 0,
          leviathanLevel: 0,
          pythonLevel: 5,
          kingCobraLevel: 0,
          seaSerpentLevel: 0,
          tiamatLevel: 7,
          crocodileLevel: 10,
        },
        kuudraTier: "t5",
        instantBuyPrices: false,
      },
    });
  });

  it("a Normal profile, nothing saved", () => {
    const summary = summarizeProfile(EMPTY, { ...FORM, ironManView: false, instantBuyPrices: true, safariFortune: 34 });
    expect(summary).toMatchObject({
      profileType: "normal",
      profileMeta: null,
      shardsOwned: 0,
      shardTypes: 0,
      attributes: 0,
      attributesMaxed: 0,
      excludedShards: 0,
      customRates: 0,
      customPrices: { buyOrder: 0, instantBuy: 0 },
    });
    expect(summary.stats).toMatchObject({ safariFortune: 34, instantBuyPrices: true });
  });
});
