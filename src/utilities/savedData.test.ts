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
  loadAuthToken,
  loadCalculatorTargets,
  loadClosedSettings,
  loadCustomPrices,
  loadCustomRates,
  loadDisabledShards,
  loadFormData,
  loadGreenhousePromoSeen,
  loadHypixelProfileMeta,
  loadInventory,
  loadManualSourceChoices,
  loadMaterialsSort,
  loadOptimizerSettings,
  loadOwnedAttributes,
  loadRecipeOverrides,
  loadShardIdMap,
  loadTargetSort,
  loadSpareValuePercent,
  loadTreeExportOptions,
  loadTreeView,
  loadUseInventory,
  saveAuthToken,
  saveCalculatorTargets,
  saveClosedSettings,
  saveCustomPrices,
  saveCustomRates,
  saveDisabledShards,
  saveFormData,
  saveHypixelProfileMeta,
  saveInventory,
  saveManualSourceChoices,
  saveMaterialsSort,
  saveOptimizerSettings,
  saveOwnedAttributes,
  saveProfileType,
  saveRecipeOverrides,
  saveShardIdMap,
  saveTargetSort,
  saveSpareValuePercent,
  saveTreeExportOptions,
  saveTreeView,
  saveUseInventory,
  setSaveEnabled,
  targetsFromSavedForm,
  type HypixelProfileMeta,
  type ManualSourceChoices,
  type MaterialsSort,
  type OptimizerSettings,
  type SavedTarget,
  type TargetSort,
  type TreeView,
} from "./localStorage";

/**
 * Saved-data compatibility: every localStorage key the app keeps, seeded with blobs the way
 * older builds wrote them (src/test/savedData, one file per scenario, each naming the commit
 * it comes from), then read through the app's real load helpers. Players never clear their
 * storage, so a blob from the first auto-save build (July 2025) still has to load today.
 *
 * For each fixture: loading doesn't write or touch other keys, the loaded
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
 * Every key the app keeps, found in the source (there is no allow-list any more: the startup cleanup went in S4): the
 * slots in localStorage.ts (createStorageSlot, countMapSlot and booleanSlot calls with a literal key, the shard id
 * map's constant) plus index.html's ad-block cache. A slot added without a fixture and an adapter below fails this suite.
 */
const STORED_KEYS: string[] = (() => {
  const source = readFileSync(fileURLToPath(new URL("./localStorage.ts", import.meta.url)), "utf8");
  const slots = [...source.matchAll(/(?:createStorageSlot(?:<[^(]*>)?|countMapSlot|booleanSlot)\("([^"]+)"/g)].map((match) => match[1]);
  const constants = [...source.matchAll(/const \w+_KEY = "([^"]+)"/g)].map((match) => match[1]);
  return [...new Set([...slots, ...constants, "ss_ads_blocked"])];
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
  // The target list (P5); null = nothing saved (the context then migrates an old Multi-Shard selection from calculator_data).
  calculator_targets: {
    load: loadCalculatorTargets,
    save: (targets) => {
      if (targets !== null) saveCalculatorTargets(targets as SavedTarget[]);
    },
  },
  calculator_tree_view: { load: loadTreeView, save: (view) => saveTreeView(view as TreeView) },
  calculator_materials_sort: { load: loadMaterialsSort, save: (sort) => saveMaterialsSort(sort as MaterialsSort) },
  calculator_target_sort: { load: loadTargetSort, save: (sort) => saveTargetSort(sort as TargetSort) },
  calculator_closed_settings: { load: loadClosedSettings, save: (ids) => saveClosedSettings(ids as string[]) },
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
  // The Discord login's token (features/auth, D16): the bare JWT; anything else loads as logged out (null, never written).
  skyshards_auth_token: {
    load: loadAuthToken,
    save: (token) => {
      if (typeof token === "string") saveAuthToken(token);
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
  it("cover every key the app stores, and only those", () => {
    expect(STORED_KEYS.length).toBeGreaterThan(10);
    expect(Object.keys(ADAPTERS).sort()).toEqual([...STORED_KEYS].sort());
    for (const key of STORED_KEYS) {
      expect(
        FIXTURES.some((fixture) => fixture.key === key),
        `no fixture for ${key}`,
      ).toBe(true);
    }
    for (const fixture of FIXTURES) {
      expect(STORED_KEYS, fixture.file).toContain(fixture.key);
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

      it("loads without writing", () => {
        storage.setItem(fixture.key, fixture.raw);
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

  it("seeds the target list from an old Multi-Shard selection, in its order", () => {
    // Before the list (P5), only Multi-Shard Mode saved its targets; a single target was never saved.
    expect(targetsFromSavedForm(load("calculator_data.v2026-07-27-shard-ids.json"))).toEqual([
      { shard: "U8", quantity: 64 },
      { shard: "C4", quantity: 10 },
    ]);
    expect(targetsFromSavedForm(load("calculator_data.v2026-12-05-current.json"))).toEqual([]);
    expect(targetsFromSavedForm(load("calculator_data.v2025-07-11-first-autosave.json"))).toEqual([]);
  });

  it("leaves fields a build didn't have to the defaults", () => {
    const loaded = load("calculator_data.v2025-07-22-kuudra-time.json");
    for (const field of ["ironManView", "instantBuyPrices", "craftPenalty", "materialsOnly", "selectedShardKeys", "shardQuantities"]) {
      expect(loaded, field).not.toHaveProperty(field);
    }
  });
});
