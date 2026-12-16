import { describe, expect, it } from "vitest";
import { DEFAULT_FORM } from "../../context/initialForm";
import type { CalculationFormData } from "../../schemas";
import type { Shard } from "../../types/types";
import { customUsed as modelCustomUsed } from "./shareLinkFromCalculator";
import { customUsed, pricesFor, SHARE_PRODUCTION_SITE, shareAvailable, shareSiteFor, shareSourceOf, type ShareButtonState } from "./shareButtonModel";

// The Share button's light rules (S8 share-popover): availability, the links' site, the source read at the click.

const form: CalculationFormData = { ...DEFAULT_FORM, ironManView: true, instantBuyPrices: false };
const shards = [{ id: "L6", internal_id: "SHARD_TIAMAT", name: "Tiamat", rarity: "legendary" }] as unknown as Shard[];

const state: ShareButtonState = {
  form,
  targets: [{ shard: "L6", quantity: 1 }],
  overrides: [],
  shards,
  outcomeForm: form,
  outcomeUsedInventory: false,
  useInventory: false,
  inventoryTypes: 0,
  customRates: {},
  customPrices: { buyOrder: new Map(), instantBuy: new Map() },
};

describe("shareAvailable", () => {
  it("needs a target the loaded data knows", () => {
    const byId = new Map([["L6", {}]]);
    expect(shareAvailable([], byId)).toBe(false);
    expect(shareAvailable([{ shard: "L6" }], new Map())).toBe(false);
    expect(shareAvailable([{ shard: "X1" }], byId)).toBe(false);
    expect(shareAvailable([{ shard: "X1" }, { shard: "L6" }], byId)).toBe(true);
  });
});

describe("shareSiteFor", () => {
  it("points at skyshards.com there, else at the page's own origin and base", () => {
    expect(shareSiteFor({ origin: "https://skyshards.com", hostname: "skyshards.com" }, "/")).toBe(SHARE_PRODUCTION_SITE);
    expect(shareSiteFor({ origin: "https://www.skyshards.com", hostname: "www.skyshards.com" }, "/")).toBe("https://skyshards.com");
    expect(shareSiteFor({ origin: "http://localhost:5181", hostname: "localhost" }, "/")).toBe("http://localhost:5181");
    expect(shareSiteFor({ origin: "https://dev.skyshards.pages.dev", hostname: "dev.skyshards.pages.dev" }, "/")).toBe("https://dev.skyshards.pages.dev");
    expect(shareSiteFor({ origin: "https://x.github.io", hostname: "x.github.io" }, "/SkyShards/")).toBe("https://x.github.io/SkyShards");
  });
});

describe("shareSourceOf", () => {
  it("reads the live form, targets and pins, the price source's prices, the build's data version", () => {
    const prices = { buyOrder: new Map([["L6", 5]]), instantBuy: new Map([["L6", 9]]) };
    const source = shareSourceOf(
      { ...state, form: { ...form, ironManView: false, instantBuyPrices: true }, customPrices: prices },
      1_000,
      "http://localhost:5181",
    );
    expect(source.customPrices).toBe(prices.instantBuy);
    expect(source.targets).toBe(state.targets);
    expect(source.now).toBe(1_000);
    expect(source.site).toBe("http://localhost:5181");
    expect(source.dataVersion).toMatch(/^[0-9a-f]{6}$/);
    expect(shareSourceOf(state, 1_000)).not.toHaveProperty("site");
    expect(pricesFor({ instantBuyPrices: false }, prices)).toBe(prices.buyOrder);
  });

  it("says what the shown result used: custom values by its own form, the inventory when it used a non-empty one", () => {
    const rates = { L6: 120 };
    expect(shareSourceOf({ ...state, customRates: rates }, 0).used).toEqual({ custom: true, inventory: false });
    // The shown result is Normal (prices), the live form already Ironman: the result's form decides.
    const normal = { ...form, ironManView: false };
    expect(shareSourceOf({ ...state, customRates: rates, outcomeForm: normal }, 0).used.custom).toBe(false);
    expect(shareSourceOf({ ...state, outcomeUsedInventory: true, inventoryTypes: 240 }, 0).used.inventory).toBe(true);
    expect(shareSourceOf({ ...state, outcomeUsedInventory: true, inventoryTypes: 0 }, 0).used.inventory).toBe(false);
    // Nothing shown yet: the live form and Use Inventory say what the coming result uses.
    expect(shareSourceOf({ ...state, outcomeForm: null, useInventory: true, inventoryTypes: 3, customRates: rates }, 0).used).toEqual({
      custom: true,
      inventory: true,
    });
  });

  it("is the model's customUsed (one copy)", () => {
    expect(modelCustomUsed).toBe(customUsed);
  });
});
