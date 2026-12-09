import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadFusionJson } from "../test/fixtures";
import { SHARD_DATA_VERSION, currentShardIdMap, idOfInternal, idTranslator, internalIdOf } from "./idMap";
import {
  loadCalculatorTargets,
  loadCustomRates,
  loadDisabledShards,
  loadFormData,
  loadInventory,
  loadOwnedAttributes,
  loadRecipeOverrides,
  loadShardIdMap,
  rememberShardNumberingIfUnset,
  saveInventory,
} from "./localStorage";
import { SHARD_INTERNAL_IDS } from "./shardIds.generated";

describe("shardIds.generated.ts", () => {
  it("matches public/fusion-data.json (run `pnpm tsx scripts/generate-shard-ids.ts` after a data update)", () => {
    const { shards } = loadFusionJson();
    expect(SHARD_INTERNAL_IDS).toEqual(Object.fromEntries(Object.entries(shards).map(([id, shard]) => [id, shard.internal_id])));
  });

  it("maps every internal id to exactly one display id", () => {
    const internalIds = Object.values(SHARD_INTERNAL_IDS);
    expect(new Set(internalIds).size).toBe(internalIds.length);
    for (const [id, internalId] of Object.entries(SHARD_INTERNAL_IDS)) expect(idOfInternal(internalId)).toBe(id);
    expect(internalIdOf("C1")).toBe("SHARD_GROVE");
    expect(SHARD_DATA_VERSION).toMatch(/^[0-9a-f]{8}$/);
  });
});

/**
 * An older numbering for the tests: Grove was C9 and Lapis Zombie (today C9) C1, Verdant was
 * C12 (today Mist's id is C2, Verdant's C11), and SHARD_GONE (old C4) no longer exists.
 */
const OLD_IDS: Record<string, string> = {
  ...SHARD_INTERNAL_IDS,
  C9: "SHARD_GROVE",
  C1: "SHARD_LAPIS_ZOMBIE",
  C12: "SHARD_VERDANT",
  C11: "SHARD_MIST",
  C2: "SHARD_GONE_TOO",
  C4: "SHARD_GONE",
};
const OLD_MAP = { version: "00000000", ids: OLD_IDS };

describe("idTranslator", () => {
  it("translates old ids through their internal ids, and drops shards the data no longer has", () => {
    const translate = idTranslator(OLD_MAP);
    expect(translate("C9")).toBe("C1");
    expect(translate("C1")).toBe("C9");
    expect(translate("C12")).toBe("C11");
    expect(translate("C4")).toBeUndefined();
    expect(translate("Z9")).toBeUndefined();
    expect(translate("L6")).toBe("L6");
  });
});

describe("saved shard ids across a renumbering", () => {
  let store: Map<string, string>;
  let info: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    store = new Map();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    };
    info = vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    info.mockRestore();
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("records the numbering when shard ids are saved, without changing the saved shape", () => {
    saveInventory(
      new Map([
        ["C1", 64],
        ["L6", 2],
      ]),
    );
    expect(store.get("inventory")).toBe('{"C1":64,"L6":2}');
    expect(loadShardIdMap()).toEqual(currentShardIdMap());
    expect(store.get("shard_id_map")!.startsWith(`{"version":"${SHARD_DATA_VERSION}",`)).toBe(true);
  });

  it("assumes the current numbering when none is recorded (data from before P3.4)", () => {
    store.set("inventory", '{"C9":5,"C4":1}');
    expect([...loadInventory()]).toEqual([
      ["C9", 5],
      ["C4", 1],
    ]);
    expect(store.has("shard_id_map")).toBe(false);
  });

  describe("rememberShardNumberingIfUnset (startup)", () => {
    it("records the current numbering when shard ids are saved without one, leaving them as they are", () => {
      store.set("inventory", '{"C9":5,"C4":1}');
      store.set("greenhouse_modal_seen", "true");
      rememberShardNumberingIfUnset();
      expect(loadShardIdMap()).toEqual(currentShardIdMap());
      expect(store.get("inventory")).toBe('{"C9":5,"C4":1}');
      expect([...store.keys()].sort()).toEqual(["greenhouse_modal_seen", "inventory", "shard_id_map"]);
    });

    it.each([
      "owned_attributes",
      "customRates",
      "custom_prices_buy_order",
      "custom_prices_instant_buy",
      "inventory_disabled_shards",
      "recipe_overrides",
      "calculator_data",
    ])("counts %s as saved shard ids", (key) => {
      store.set(key, "{}");
      rememberShardNumberingIfUnset();
      expect(loadShardIdMap()?.version).toBe(SHARD_DATA_VERSION);
    });

    it("writes nothing when no shard-keyed key holds a value", () => {
      rememberShardNumberingIfUnset();
      expect(store.size).toBe(0);
      store.set("greenhouse_modal_seen", "true");
      store.set("calculator_save_enabled", "false");
      store.set("skyshards_use_inventory", "true");
      rememberShardNumberingIfUnset();
      expect([...store.keys()].sort()).toEqual(["calculator_save_enabled", "greenhouse_modal_seen", "skyshards_use_inventory"]);
    });

    it("leaves a recorded numbering alone: an older one is still translated on read", () => {
      const old = JSON.stringify(OLD_MAP);
      store.set("shard_id_map", old);
      store.set("inventory", '{"C9":120}');
      rememberShardNumberingIfUnset();
      expect(store.get("shard_id_map")).toBe(old);
      expect(store.get("inventory")).toBe('{"C9":120}');
      expect([...loadInventory()]).toEqual([["C1", 120]]);
      expect(loadShardIdMap()?.version).toBe(SHARD_DATA_VERSION);
    });

    it("leaves the current numbering byte for byte", () => {
      saveInventory(new Map([["C1", 64]]));
      const recorded = store.get("shard_id_map");
      rememberShardNumberingIfUnset();
      expect(store.get("shard_id_map")).toBe(recorded);
    });
  });

  it("moves every key's ids to the new numbering once, before anything reads them", () => {
    store.set("shard_id_map", JSON.stringify(OLD_MAP));
    store.set("inventory", JSON.stringify({ C9: 120, C1: 7, C4: 30, L6: 1 }));
    store.set("owned_attributes", JSON.stringify({ C9: 96, C12: 10 }));
    store.set("customRates", JSON.stringify({ C12: 250, C4: 3 }));
    store.set("inventory_disabled_shards", JSON.stringify(["C12", "C4", "L6", 7]));
    store.set(
      "recipe_overrides",
      JSON.stringify([
        { shardId: "R45", recipe: { inputs: ["C9", "R42"], outputQuantity: 1, isReptile: false } },
        { shardId: "C12", recipe: null },
        { shardId: "L6", recipe: { inputs: ["C4", "E33"], outputQuantity: 2, isReptile: true } },
      ]),
    );
    store.set(
      "calculator_targets",
      JSON.stringify([
        { shard: "C9", quantity: 30 },
        { shard: "C4", quantity: 5 },
        { shard: "C12", quantity: 2 },
      ]),
    );
    store.set(
      "calculator_data",
      JSON.stringify({
        ironManView: true,
        materialsOnly: true,
        selectedShardKeys: ["C9", "C4"],
        shardQuantities: [
          { shard: { id: "C9" }, quantity: 30 },
          { shard: { id: "C4" }, quantity: 5 },
        ],
      }),
    );

    expect([...loadInventory()]).toEqual([
      ["C1", 120],
      ["C9", 7],
      ["L6", 1],
    ]);
    // The other keys were moved in the same pass, keeping their shapes.
    expect(store.get("owned_attributes")).toBe('{"C1":96,"C11":10}');
    expect(store.get("inventory_disabled_shards")).toBe('["C11","L6",7]');
    expect([...loadOwnedAttributes()]).toEqual([
      ["C1", 96],
      ["C11", 10],
    ]);
    expect(loadCustomRates()).toEqual({ C11: 250 });
    expect([...loadDisabledShards()]).toEqual(["C11", "L6"]);
    expect(loadRecipeOverrides()).toEqual([
      { shardId: "R45", recipe: { inputs: ["C1", "R42"], outputQuantity: 1, isReptile: false } },
      { shardId: "C11", recipe: null },
    ]);
    expect(loadFormData()).toMatchObject({ selectedShardKeys: ["C1"], shardQuantities: [{ shard: { id: "C1" }, quantity: 30 }] });
    expect(loadCalculatorTargets()).toEqual([
      { shard: "C1", quantity: 30 },
      { shard: "C11", quantity: 2 },
    ]);
    expect(loadShardIdMap()?.version).toBe(SHARD_DATA_VERSION);
    expect(info).toHaveBeenCalledTimes(1);
    expect(String(info.mock.calls[0][0])).toContain("inventory:C4");

    // Done once: reading again changes nothing.
    const after = new Map(store);
    loadInventory();
    loadCustomRates();
    expect(store).toEqual(after);
  });

  it("puts everything back if a rewrite fails, and reads the old ids as they are", () => {
    store.set("shard_id_map", JSON.stringify(OLD_MAP));
    store.set("inventory", '{"C9":120}');
    store.set("owned_attributes", '{"C9":96}');
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const setItem = (globalThis as unknown as { localStorage: { setItem: (key: string, value: string) => void } }).localStorage;
    let writes = 0;
    const original = setItem.setItem;
    setItem.setItem = (key, value) => {
      if (++writes === 2) throw new Error("QuotaExceededError");
      original(key, value);
    };

    expect([...loadInventory()]).toEqual([["C9", 120]]);
    expect(store.get("inventory")).toBe('{"C9":120}');
    expect(store.get("owned_attributes")).toBe('{"C9":96}');
    expect(loadShardIdMap()?.version).toBe("00000000");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
