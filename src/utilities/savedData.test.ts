import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSettings as loadProfitPageSettings, saveSettings as saveProfitPageSettings, type ProfitSettings } from "../components/profit/profitSettings";
import type { CalculationFormData } from "../schemas";
import type { RecipeOverride, TreeExportOptions } from "../types/types";
import type { ShardIdMap } from "./idMap";
import {
  dismissGreenhousePromo,
  getSaveEnabled,
  isFirstVisit,
  isGreenhousePromoDismissed,
  loadCustomPrices,
  loadCustomRates,
  loadDisabledShards,
  loadFormData,
  loadGreenhousePromoSeen,
  loadHypixelProfileMeta,
  loadInventory,
  loadManualSourceChoices,
  loadOptimizerSettings,
  loadOwnedAttributes,
  loadRecipeOverrides,
  loadShardIdMap,
  loadSpareValuePercent,
  loadTreeExportOptions,
  loadUseInventory,
  pruneUnknownStorageKeys,
  saveCustomPrices,
  saveCustomRates,
  saveDisabledShards,
  saveFormData,
  saveHypixelProfileMeta,
  saveInventory,
  saveManualSourceChoices,
  saveOptimizerSettings,
  saveOwnedAttributes,
  saveProfileType,
  saveRecipeOverrides,
  saveShardIdMap,
  saveSpareValuePercent,
  saveTreeExportOptions,
  saveUseInventory,
  setSaveEnabled,
  type HypixelProfileMeta,
  type ManualSourceChoices,
  type OptimizerSettings,
} from "./localStorage";

/**
 * Saved-data compatibility: every localStorage key the app keeps, seeded with blobs the way
 * older builds wrote them (src/test/savedData, one file per scenario, each naming the commit
 * it comes from), then read through the app's real load helpers. Players never clear their
 * storage, so a blob from the first auto-save build (July 2025) still has to load today.
 *
 * For each fixture: the startup prune keeps it untouched, loading doesn't write, the loaded
 * state is pinned in a snapshot, and save -> load -> save is a fixpoint.
 */

/** In-memory `localStorage` (the vitest environment is `node`). Insertion-ordered like a browser's. */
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
  keys(): string[] {
    return [...this.map.keys()];
  }
}

let storage: FakeStorage;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  storage = new FakeStorage();
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  // Unreadable entries warn by design; count the warnings instead of printing them.
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

// ─── Fixtures ───

interface SavedDataFixture {
  file: string;
  key: string;
  build: string;
  notes: string;
  /** Exactly what is in localStorage. Fixtures give either `raw` or a JSON `value`. */
  raw: string;
}

const FIXTURE_DIR = fileURLToPath(new URL("../test/savedData/", import.meta.url));

const FIXTURES: SavedDataFixture[] = readdirSync(FIXTURE_DIR)
  .filter((file) => file.endsWith(".json"))
  .sort()
  .map((file) => {
    const json = JSON.parse(readFileSync(FIXTURE_DIR + file, "utf8")) as { key: string; build: string; notes: string; raw?: string; value?: unknown };
    // Every build wrote JSON values with JSON.stringify, so that is how they are stored here.
    const raw = json.raw ?? JSON.stringify(json.value);
    return { file, key: json.key, build: json.build, notes: json.notes, raw };
  });

/**
 * KNOWN_KEYS, read from the source: it isn't exported, and a key added there without a
 * fixture and an adapter below should fail this suite. The prune test checks the parse.
 */
const KNOWN_KEYS: string[] = (() => {
  const source = readFileSync(fileURLToPath(new URL("./localStorage.ts", import.meta.url)), "utf8");
  const block = /const KNOWN_KEYS[^=]*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(source);
  if (!block) throw new Error("KNOWN_KEYS not found in localStorage.ts");
  return [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
})();

// ─── How the app reads and writes each key ───

interface Adapter {
  /** What the app gets at startup, through the exported load helpers. */
  load: () => unknown;
  /** How the app writes that state back; leave out values the app never writes (e.g. null). */
  save: (loaded: unknown) => void;
}

const INDEX_HTML = readFileSync(fileURLToPath(new URL("../../index.html", import.meta.url)), "utf8");

const ADAPTERS: Record<string, Adapter> = {
  // The context spreads this over DEFAULT_FORM; a null load means "use the defaults".
  calculator_data: {
    load: loadFormData,
    save: (form) => {
      if (form !== null) saveFormData(form as CalculationFormData);
    },
  },
  calculator_save_enabled: {
    load: () => ({ saveEnabled: getSaveEnabled(), firstVisit: isFirstVisit() }),
    save: (state) => setSaveEnabled((state as { saveEnabled: boolean }).saveEnabled),
  },
  customRates: { load: loadCustomRates, save: (rates) => saveCustomRates(rates as Record<string, number>) },
  // Write-only: the welcome modal stores it and nothing reads it back, so "loaded" is the stored string.
  skyshards_profile_type: {
    load: () => localStorage.getItem("skyshards_profile_type"),
    save: (type) => {
      if (type === "ironman" || type === "normal") saveProfileType(type);
    },
  },
  skyshards_use_inventory: { load: loadUseInventory, save: (enabled) => saveUseInventory(enabled as boolean) },
  inventory: { load: loadInventory, save: (inventory) => saveInventory(inventory as Map<string, number>) },
  owned_attributes: { load: loadOwnedAttributes, save: (attributes) => saveOwnedAttributes(attributes as Map<string, number>) },
  hypixel_profile_meta: {
    load: loadHypixelProfileMeta,
    save: (meta) => {
      if (meta !== null) saveHypixelProfileMeta(meta as HypixelProfileMeta);
    },
  },
  // Import v2's manual sources (features/import/manualSources.ts); an empty record clears the entry.
  hunting_manual_sources: { load: loadManualSourceChoices, save: (choices) => saveManualSourceChoices(choices as ManualSourceChoices) },
  inventory_disabled_shards: { load: loadDisabledShards, save: (disabled) => saveDisabledShards(disabled as Set<string>) },
  inventory_spare_value_percent: { load: loadSpareValuePercent, save: (percent) => saveSpareValuePercent(percent as number) },
  recipe_overrides: { load: loadRecipeOverrides, save: (overrides) => saveRecipeOverrides(overrides as RecipeOverride[]) },
  shard_id_map: { load: loadShardIdMap, save: (map) => saveShardIdMap(map as ShardIdMap | null) },
  custom_prices_buy_order: { load: () => loadCustomPrices(false), save: (prices) => saveCustomPrices(false, prices as Map<string, number>) },
  custom_prices_instant_buy: { load: () => loadCustomPrices(true), save: (prices) => saveCustomPrices(true, prices as Map<string, number>) },
  // The promo version that was closed ("true" = the 2026-02 modal: an older promo, so the callout shows again). The app
  // only ever writes the current version.
  greenhouse_modal_seen: {
    load: () => ({ seen: loadGreenhousePromoSeen(), dismissed: isGreenhousePromoDismissed() }),
    save: (state) => {
      if ((state as { dismissed: boolean }).dismissed) dismissGreenhousePromo();
    },
  },
  tree_export_options: { load: loadTreeExportOptions, save: (options) => saveTreeExportOptions(options as TreeExportOptions) },
  // The Profits page validates its own settings on top of the slot (parseProfitSettings).
  profit_page_settings: { load: loadProfitPageSettings, save: (settings) => saveProfitPageSettings(settings as ProfitSettings) },
  optimizer_settings: { load: loadOptimizerSettings, save: (settings) => saveOptimizerSettings(settings as OptimizerSettings) },
  // Owned by the inline script in index.html; this mirrors its two lines (asserted below).
  ss_ads_blocked: {
    load: () => localStorage.getItem("ss_ads_blocked") === "1",
    save: (blocked) => (blocked ? localStorage.setItem("ss_ads_blocked", "1") : localStorage.removeItem("ss_ads_blocked")),
  },
};

/** State after one save + load: the same, except the per-session target that old forms carried. */
const afterSave = (key: string, loaded: unknown): unknown => {
  if (key !== "calculator_data" || loaded === null) return loaded;
  const rest = { ...(loaded as Record<string, unknown>) };
  delete rest.shard;
  delete rest.quantity;
  return rest;
};

describe("saved data fixtures", () => {
  it("cover every key in KNOWN_KEYS, and only those", () => {
    expect(KNOWN_KEYS.length).toBeGreaterThan(10);
    expect(Object.keys(ADAPTERS).sort()).toEqual([...KNOWN_KEYS].sort());
    for (const key of KNOWN_KEYS) {
      expect(
        FIXTURES.some((fixture) => fixture.key === key),
        `no fixture for ${key}`,
      ).toBe(true);
    }
    for (const fixture of FIXTURES) {
      expect(KNOWN_KEYS, fixture.file).toContain(fixture.key);
      expect(fixture.file.startsWith(`${fixture.key}.`), `${fixture.file} should be named <key>.<scenario>.json`).toBe(true);
      expect(fixture.build, fixture.file).toBeTruthy();
      expect(fixture.notes, fixture.file).toBeTruthy();
    }
  });

  it("match what index.html does with ss_ads_blocked", () => {
    expect(INDEX_HTML).toContain('var KEY = "ss_ads_blocked";');
    expect(INDEX_HTML).toContain('localStorage.getItem(KEY) === "1"');
    expect(INDEX_HTML).toContain('v ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY);');
  });

  // A plain loop rather than describe.each: each.* truncates long titles, and these name the snapshots.
  for (const fixture of FIXTURES) {
    describe(fixture.file, () => {
      const adapter = ADAPTERS[fixture.key];

      it("survives the startup prune and loads without writing", () => {
        storage.setItem(fixture.key, fixture.raw);
        pruneUnknownStorageKeys();
        expect(storage.getItem(fixture.key)).toBe(fixture.raw);

        const loaded = adapter.load();
        expect(storage.keys()).toEqual([fixture.key]);
        expect(storage.getItem(fixture.key)).toBe(fixture.raw);
        // Loading twice gives the same state: no hidden caching or mutation of the entry.
        expect(adapter.load()).toEqual(loaded);
        // Only unparseable JSON warns; every other bad value falls back silently.
        expect(warn.mock.calls.length > 0, "console.warn").toBe(fixture.file.includes(".corrupt"));

        expect(loaded).toMatchSnapshot();
      });

      it("is stable under save -> load -> save", () => {
        storage.setItem(fixture.key, fixture.raw);
        const loaded = adapter.load();

        adapter.save(loaded);
        const resaved = storage.getItem(fixture.key);
        const reloaded = adapter.load();
        expect(reloaded).toEqual(afterSave(fixture.key, loaded));

        adapter.save(reloaded);
        expect(storage.getItem(fixture.key)).toBe(resaved);
        expect(adapter.load()).toEqual(reloaded);
      });
    });
  }
});

describe("old calculator forms", () => {
  const load = (file: string) => {
    const fixture = FIXTURES.find((candidate) => candidate.file === file);
    if (!fixture) throw new Error(`missing fixture ${file}`);
    storage.setItem(fixture.key, fixture.raw);
    return loadFormData() as Record<string, unknown> | null;
  };

  it("keeps the target an old build saved until the next save drops it", () => {
    // The schema still has shard and quantity, so a pre-ca110b9 blob restores its target once.
    const loaded = load("calculator_data.v2025-07-11-first-autosave.json");
    expect(loaded).toMatchObject({ shard: "Tiamat", quantity: 4 });
    saveFormData(loaded as CalculationFormData);
    expect(loadFormData()).not.toHaveProperty("shard");
    expect(loadFormData()).not.toHaveProperty("quantity");
  });

  it("drops frogPet instead of reading it as frogBonus", () => {
    // BUG: frogPet (written 2025-07-11 to 2025-07-14, before 42bf483 renamed it) is not migrated
    // to frogBonus, so a Frog pet saved by those builds is lost. Low impact; pinned.
    const loaded = load("calculator_data.v2025-07-11-first-autosave.json");
    expect(loaded).not.toHaveProperty("frogPet");
    expect(loaded).not.toHaveProperty("frogBonus");
  });

  it("keeps moneyPerHour null (Infinity) as null", () => {
    expect(load("calculator_data.v2025-07-11-first-autosave.json")?.moneyPerHour).toBeNull();
    expect(load("calculator_data.v2025-07-29-coins-craft-penalty.json")?.moneyPerHour).toBeNull();
  });

  it("reduces whole Shard objects in shardQuantities to their id", () => {
    for (const file of ["calculator_data.v2025-10-12-materials-only-shard-objects.json", "calculator_data.v2026-07-27-shard-ids.json"]) {
      const quantities = load(file)?.shardQuantities as { shard: Record<string, unknown>; quantity: number }[];
      expect(quantities.length, file).toBeGreaterThan(0);
      for (const item of quantities) expect(Object.keys(item.shard), file).toEqual(["id"]);
    }
  });

  it("leaves fields a build didn't have to the defaults", () => {
    const loaded = load("calculator_data.v2025-07-22-kuudra-time.json");
    for (const field of ["ironManView", "instantBuyPrices", "craftPenalty", "materialsOnly", "selectedShardKeys", "shardQuantities"]) {
      expect(loaded, field).not.toHaveProperty(field);
    }
  });
});

describe("pruneUnknownStorageKeys", () => {
  /** Keys older builds wrote that are no longer used. */
  const LEFTOVERS: Record<string, string> = {
    // 08b6973 (2025-11-07) .. 81191cf (2026-02-28): the inventory "k" values.
    k_values: JSON.stringify({ C35: 1.2, U8: 0.8 }),
    // b7bbbfe (2026-10-14): one day before the split into buy order / instant buy.
    custom_prices: JSON.stringify({ C4: 1500 }),
    // Not app keys at all: case and prefix look-alikes, something hand-added.
    CustomRates: JSON.stringify({ C4: 1 }),
    calculator_data_backup: "{}",
    theme: "dark",
  };

  /** One blob per known key: the newest fixture for it. */
  const seedKnown = () => {
    const latest = new Map<string, string>();
    for (const fixture of FIXTURES) latest.set(fixture.key, fixture.raw);
    for (const [key, raw] of latest) storage.setItem(key, raw);
    return latest;
  };

  it("keeps every known key byte for byte and drops the rest", () => {
    for (const [key, raw] of Object.entries(LEFTOVERS)) storage.setItem(key, raw);
    const known = seedKnown();
    expect(known.size).toBe(KNOWN_KEYS.length);

    pruneUnknownStorageKeys();

    for (const [key, raw] of known) expect(storage.getItem(key), key).toBe(raw);
    for (const key of Object.keys(LEFTOVERS)) expect(storage.getItem(key), key).toBeNull();
    expect(storage.keys().sort()).toEqual([...KNOWN_KEYS].sort());
  });

  it("is idempotent and harmless on an empty store", () => {
    pruneUnknownStorageKeys();
    expect(storage.length).toBe(0);

    const known = seedKnown();
    pruneUnknownStorageKeys();
    pruneUnknownStorageKeys();
    expect(storage.length).toBe(known.size);
    expect(warn).not.toHaveBeenCalled();
  });
});
