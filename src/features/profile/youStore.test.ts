import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAllStorage,
  loadCustomPrices,
  loadCustomRates,
  loadDisabledShards,
  loadHypixelProfileMeta,
  loadInventory,
  loadOwnedAttributes,
  loadUseInventory,
  saveCustomRates,
  saveInventory,
} from "../../utilities/localStorage";
import type { YouState } from "./youStore";

/** In-memory `localStorage` (the vitest environment is `node`). */
class FakeStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  entries(): [string, string][] {
    return [...this.map];
  }
}

let storage: FakeStorage;
let warn: ReturnType<typeof vi.spyOn>;
const globals = globalThis as { localStorage?: unknown; window?: unknown };

beforeEach(() => {
  storage = new FakeStorage();
  globals.localStorage = storage;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
  delete globals.window;
});

/** A fresh store module per test: its state is module-level and read lazily. */
const freshStore = async () => {
  vi.resetModules();
  return import("./youStore");
};

const META = { username: "E2E_Player", profileName: "Banana", lastImportTime: 1764900000000 };

/** Every key the store owns, each with a value. */
const seedAll = () => {
  storage.setItem("inventory", JSON.stringify({ C11: 300, E33: 20 }));
  storage.setItem("owned_attributes", JSON.stringify({ C35: 34, C1: 96 }));
  storage.setItem("inventory_disabled_shards", JSON.stringify(["E33"]));
  storage.setItem("skyshards_use_inventory", "true");
  storage.setItem("customRates", JSON.stringify({ C11: 5000 }));
  storage.setItem("custom_prices_buy_order", JSON.stringify({ C11: 100 }));
  storage.setItem("custom_prices_instant_buy", JSON.stringify({ C11: 120, E33: 9000 }));
  storage.setItem("hypixel_profile_meta", JSON.stringify(META));
};

/** What each slot's own loader returns right now: the store must agree with it. */
const loadedState = (): YouState => ({
  inventory: loadInventory(),
  ownedAttributes: loadOwnedAttributes(),
  disabledShards: loadDisabledShards(),
  useInventory: loadUseInventory(),
  customRates: loadCustomRates(),
  customPrices: { buyOrder: loadCustomPrices(false), instantBuy: loadCustomPrices(true) },
  profileMeta: loadHypixelProfileMeta(),
});

const PARTS = ["inventory", "ownedAttributes", "disabledShards", "useInventory", "customRates", "customPrices", "profileMeta"] as const;

/** Parts whose identity differs between two snapshots. */
const changedParts = (before: YouState, after: YouState) => PARTS.filter((part) => before[part] !== after[part]);

describe("reading", () => {
  it("starts from the saved values, read through the slots' loaders, and writes nothing", async () => {
    seedAll();
    const before = storage.entries();
    const you = await freshStore();
    const state = you.getYouSnapshot();
    expect(state).toEqual(loadedState());
    expect(state.inventory).toEqual(
      new Map([
        ["C11", 300],
        ["E33", 20],
      ]),
    );
    expect(state.useInventory).toBe(true);
    expect(state.profileMeta).toEqual(META);
    expect(storage.entries()).toEqual(before);
    // The same object until something changes.
    expect(you.getYouSnapshot()).toBe(state);
  });

  it("starts empty on an empty storage, without creating keys", async () => {
    const you = await freshStore();
    expect(you.getYouSnapshot()).toEqual({
      inventory: new Map(),
      ownedAttributes: new Map(),
      disabledShards: new Set(),
      useInventory: false,
      customRates: {},
      customPrices: { buyOrder: new Map(), instantBuy: new Map() },
      profileMeta: null,
    });
    expect(storage.length).toBe(0);
  });

  // The saved-data fixtures of the keys the store owns (src/test/savedData, read-only here): old, hand-edited and corrupt blobs.
  const FIXTURE_DIR = fileURLToPath(new URL("../../test/savedData/", import.meta.url));
  const STORE_KEYS: Record<string, (state: YouState) => unknown> = {
    inventory: (state) => state.inventory,
    owned_attributes: (state) => state.ownedAttributes,
    inventory_disabled_shards: (state) => state.disabledShards,
    skyshards_use_inventory: (state) => state.useInventory,
    customRates: (state) => state.customRates,
    custom_prices_buy_order: (state) => state.customPrices.buyOrder,
    custom_prices_instant_buy: (state) => state.customPrices.instantBuy,
    hypixel_profile_meta: (state) => state.profileMeta,
  };
  const fixtures = readdirSync(FIXTURE_DIR)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => ({ file, ...(JSON.parse(readFileSync(FIXTURE_DIR + file, "utf8")) as { key: string; raw?: string; value?: unknown }) }))
    .filter((fixture) => fixture.key in STORE_KEYS);

  it("covers a fixture of every key it owns", () => {
    expect(new Set(fixtures.map((fixture) => fixture.key))).toEqual(new Set(Object.keys(STORE_KEYS)));
  });

  it.each(fixtures.map((fixture) => [fixture.file, fixture] as const))("loads %s like the slot does, without writing", async (_file, fixture) => {
    const raw = fixture.raw ?? JSON.stringify(fixture.value);
    storage.setItem(fixture.key, raw);
    const you = await freshStore();
    const part = STORE_KEYS[fixture.key](you.getYouSnapshot());
    expect(part).toEqual(STORE_KEYS[fixture.key](loadedState()));
    expect(storage.entries()).toEqual([[fixture.key, raw]]);
  });
});

describe("actions persist through the slots (same key, same shape)", () => {
  it("setInventory / setOwnedAttributes / setDisabledShards / setUseInventory", async () => {
    const you = await freshStore();
    const inventory = new Map([
      ["C1", 5],
      ["C10", 7],
    ]);
    you.setInventory(inventory);
    expect(storage.getItem("inventory")).toBe(JSON.stringify({ C1: 5, C10: 7 }));
    expect(loadInventory()).toEqual(inventory);
    expect(you.getYouSnapshot().inventory).toBe(inventory);

    you.setOwnedAttributes(new Map([["C35", 34]]));
    expect(storage.getItem("owned_attributes")).toBe(JSON.stringify({ C35: 34 }));
    expect(loadOwnedAttributes()).toEqual(new Map([["C35", 34]]));

    you.setDisabledShards(new Set(["C10"]));
    expect(storage.getItem("inventory_disabled_shards")).toBe(JSON.stringify(["C10"]));
    expect(loadDisabledShards()).toEqual(new Set(["C10"]));

    you.setUseInventory(true);
    expect(storage.getItem("skyshards_use_inventory")).toBe("true");
    you.setUseInventory((previous) => !previous);
    expect(storage.getItem("skyshards_use_inventory")).toBe("false");
    expect(you.getYouSnapshot().useInventory).toBe(false);

    // A cleared inventory is saved as "{}", like the page state's effect did (Manage Inventory's trash).
    you.setInventory(new Map());
    expect(storage.getItem("inventory")).toBe("{}");
  });

  it("setInventory takes an updater, like setState", async () => {
    const you = await freshStore();
    you.setInventory(new Map([["C1", 5]]));
    you.setInventory((previous) => new Map([...previous, ["C2", 1]]));
    expect(loadInventory()).toEqual(
      new Map([
        ["C1", 5],
        ["C2", 1],
      ]),
    );
  });

  it("setShardDisabled toggles one shard", async () => {
    storage.setItem("inventory_disabled_shards", JSON.stringify(["E33"]));
    const you = await freshStore();
    you.setShardDisabled("C11", true);
    expect(loadDisabledShards()).toEqual(new Set(["E33", "C11"]));
    you.setShardDisabled("E33", false);
    expect(storage.getItem("inventory_disabled_shards")).toBe(JSON.stringify(["C11"]));
  });

  it("setCustomPrice / resetCustomPrices write only their own source; an empty source removes the key", async () => {
    const you = await freshStore();
    you.setCustomPrice("instantBuy", "C11", 120);
    you.setCustomPrice("buyOrder", "C11", 100);
    expect(storage.getItem("custom_prices_instant_buy")).toBe(JSON.stringify({ C11: 120 }));
    expect(storage.getItem("custom_prices_buy_order")).toBe(JSON.stringify({ C11: 100 }));
    expect(loadCustomPrices(true)).toEqual(new Map([["C11", 120]]));

    you.setCustomPrice("instantBuy", "C11", undefined);
    expect(storage.getItem("custom_prices_instant_buy")).toBeNull();
    expect(storage.getItem("custom_prices_buy_order")).toBe(JSON.stringify({ C11: 100 }));

    you.resetCustomPrices("buyOrder");
    expect(storage.getItem("custom_prices_buy_order")).toBeNull();
    expect(you.getYouSnapshot().customPrices).toEqual({ buyOrder: new Map(), instantBuy: new Map() });
  });

  it("setProfileMeta saves and forgets hypixel_profile_meta", async () => {
    const you = await freshStore();
    you.setProfileMeta(META);
    expect(loadHypixelProfileMeta()).toEqual(META);
    expect(you.getYouSnapshot().profileMeta).toEqual(META);
    you.setProfileMeta(null);
    expect(storage.getItem("hypixel_profile_meta")).toBeNull();
    expect(you.getYouSnapshot().profileMeta).toBeNull();
  });
});

describe("custom rates keep today's rule: only defined values that differ from the defaults are saved", () => {
  const DEFAULTS = { C11: 300, E33: 20 };

  it("keeps a changed rate, drops one equal to its default or undefined, and clears the key when none is left", async () => {
    const you = await freshStore();
    you.setCustomRate("C11", 5000, DEFAULTS);
    expect(storage.getItem("customRates")).toBe(JSON.stringify({ C11: 5000 }));
    expect(loadCustomRates()).toEqual({ C11: 5000 });

    you.setCustomRate("E33", 20, DEFAULTS);
    expect(you.getYouSnapshot().customRates).toEqual({ C11: 5000 });
    you.setCustomRate("E33", 0, DEFAULTS);
    expect(loadCustomRates()).toEqual({ C11: 5000, E33: 0 });
    you.setCustomRate("E33", undefined, DEFAULTS);
    expect(loadCustomRates()).toEqual({ C11: 5000 });

    you.setCustomRate("C11", 300, DEFAULTS);
    expect(storage.getItem("customRates")).toBeNull();
    expect(you.getYouSnapshot().customRates).toEqual({});
  });

  it("a shard without a default keeps any defined rate; while the defaults load ({}) every defined rate is kept", async () => {
    const you = await freshStore();
    you.setCustomRate("L4", 2, DEFAULTS);
    you.setCustomRate("C11", 300, {});
    expect(loadCustomRates()).toEqual({ L4: 2, C11: 300 });
  });

  it("re-checks the whole record on every edit (a saved rate equal to today's default is dropped then)", async () => {
    storage.setItem("customRates", JSON.stringify({ C11: 300, E33: 5 }));
    const you = await freshStore();
    expect(you.getYouSnapshot().customRates).toEqual({ C11: 300, E33: 5 });
    you.setCustomRate("E33", 6, DEFAULTS);
    expect(loadCustomRates()).toEqual({ E33: 6 });
  });

  it("resetCustomRates removes the key", async () => {
    saveCustomRates({ C11: 5000 });
    const you = await freshStore();
    you.resetCustomRates();
    expect(storage.getItem("customRates")).toBeNull();
    expect(you.getYouSnapshot().customRates).toEqual({});
  });
});

describe("identity and notifications", () => {
  it("a change replaces only its own part; subscribers hear every change, and stop after unsubscribing", async () => {
    seedAll();
    const you = await freshStore();
    const listener = vi.fn();
    const unsubscribe = you.subscribeYou(listener);
    const before = you.getYouSnapshot();

    you.setShardDisabled("C11", true);
    const after = you.getYouSnapshot();
    expect(after).not.toBe(before);
    expect(changedParts(before, after)).toEqual(["disabledShards"]);
    expect(listener).toHaveBeenCalledTimes(1);

    you.setCustomPrice("instantBuy", "E33", 1);
    const prices = you.getYouSnapshot();
    expect(changedParts(after, prices)).toEqual(["customPrices"]);
    expect(prices.customPrices.buyOrder).toBe(after.customPrices.buyOrder);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    you.setUseInventory(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("no-ops keep the snapshot, notify nobody and write nothing", async () => {
    seedAll();
    const you = await freshStore();
    const state = you.getYouSnapshot();
    const listener = vi.fn();
    you.subscribeYou(listener);
    const before = storage.entries();

    you.setInventory(state.inventory);
    you.setInventory((previous) => previous);
    you.setUseInventory(true);
    you.setShardDisabled("E33", true);
    you.setShardDisabled("C1", false);
    you.setCustomRate("C11", 5000, {});
    you.setCustomRate("U8", undefined, {});
    you.setCustomPrice("buyOrder", "C11", 100);
    you.setCustomPrice("buyOrder", "E33", undefined);
    you.setProfileMeta({ ...META });

    expect(you.getYouSnapshot()).toBe(state);
    expect(listener).not.toHaveBeenCalled();
    // setProfileMeta saves what it is given, like the import always did: the same value here.
    expect(storage.entries()).toEqual(before);
  });

  it("whole-value setters follow setState: a new object is a change even with the same content", async () => {
    seedAll();
    const you = await freshStore();
    const state = you.getYouSnapshot();
    you.setDisabledShards(new Set(state.disabledShards));
    expect(you.getYouSnapshot().disabledShards).not.toBe(state.disabledShards);
    expect(changedParts(state, you.getYouSnapshot())).toEqual(["disabledShards"]);
  });
});

describe("storage changed elsewhere", () => {
  /** A `window` that is only an event target, so the store can listen for other tabs' writes. */
  const fakeWindow = () => {
    const target = new EventTarget();
    globals.window = target;
    return target;
  };
  const storageEvent = (key: string | null, storageArea: unknown = storage) => Object.assign(new Event("storage"), { key, storageArea });

  it("another tab's write is re-read; only that part changes, once", async () => {
    seedAll();
    const otherTabs = fakeWindow();
    const you = await freshStore();
    const before = you.getYouSnapshot();
    const listener = vi.fn();
    you.subscribeYou(listener);

    // What the other tab's saveInventory wrote.
    saveInventory(new Map([["C9", 3]]));
    otherTabs.dispatchEvent(storageEvent("inventory"));
    const after = you.getYouSnapshot();
    expect(after.inventory).toEqual(new Map([["C9", 3]]));
    expect(changedParts(before, after)).toEqual(["inventory"]);
    expect(listener).toHaveBeenCalledTimes(1);

    storage.setItem("custom_prices_buy_order", JSON.stringify({ C11: 1 }));
    otherTabs.dispatchEvent(storageEvent("custom_prices_buy_order"));
    expect(you.getYouSnapshot().customPrices.buyOrder).toEqual(new Map([["C11", 1]]));
    expect(you.getYouSnapshot().customPrices.instantBuy).toBe(before.customPrices.instantBuy);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("ignores writes that change none of its values, and session storage", async () => {
    seedAll();
    const otherTabs = fakeWindow();
    const you = await freshStore();
    const state = you.getYouSnapshot();
    const listener = vi.fn();
    you.subscribeYou(listener);

    storage.setItem("calculator_data", JSON.stringify({ hunterFortune: 100 }));
    otherTabs.dispatchEvent(storageEvent("calculator_data"));
    storage.setItem("customRates", JSON.stringify({ C11: 1 }));
    otherTabs.dispatchEvent(storageEvent("customRates", { sessionStorage: true }));

    expect(you.getYouSnapshot()).toBe(state);
    expect(listener).not.toHaveBeenCalled();
  });

  it("another tab's clear (key null) empties everything", async () => {
    seedAll();
    const otherTabs = fakeWindow();
    const you = await freshStore();
    you.getYouSnapshot();
    storage.clear();
    otherTabs.dispatchEvent(storageEvent(null));
    expect(you.getYouSnapshot()).toEqual(loadedState());
    expect(you.getYouSnapshot().inventory.size).toBe(0);
  });

  it("reloadYou after clearAllStorage (Reset Everything): the cleared state, nothing written back", async () => {
    seedAll();
    const you = await freshStore();
    const before = you.getYouSnapshot();
    const listener = vi.fn();
    you.subscribeYou(listener);

    clearAllStorage();
    you.reloadYou();
    const after = you.getYouSnapshot();
    expect(after).toEqual({
      inventory: new Map(),
      ownedAttributes: new Map(),
      disabledShards: new Set(),
      useInventory: false,
      customRates: {},
      customPrices: { buyOrder: new Map(), instantBuy: new Map() },
      profileMeta: null,
    });
    expect(changedParts(before, after)).toEqual([...PARTS]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(storage.length).toBe(0);

    // Nothing changed since: no new snapshot.
    you.reloadYou();
    expect(you.getYouSnapshot()).toBe(after);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("reloadYou before the first read reads nothing", async () => {
    seedAll();
    const you = await freshStore();
    const getItem = vi.spyOn(storage, "getItem");
    you.reloadYou();
    expect(getItem).not.toHaveBeenCalled();
  });
});
