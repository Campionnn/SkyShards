import { calculationSchema, type CalculationFormData } from "../schemas";
import { DEFAULT_TREE_EXPORT_OPTIONS } from "../constants";
import type { Recipe, RecipeOverride, Shard, TreeExportOptions } from "../types/types";

/**
 * One persisted value. Every slot needs the same three things — a key, a way in and
 * out of a string, and something to return when the entry is missing or unreadable —
 * and the same `try/catch`, because `localStorage` throws on quota exhaustion and in
 * private-mode Safari, and `JSON.parse` throws on anything hand-edited.
 *
 * Slots stay declared at module scope so the key strings have exactly one definition.
 */
interface SlotConfig<T> {
  /** Human-readable name for the console warning when access fails. */
  label: string;
  fallback: () => T;
  /** Defaults to `JSON.stringify`. */
  serialize?: (value: T) => string;
  /** Defaults to `JSON.parse`. Only called with a non-null raw string. */
  deserialize?: (raw: string) => T;
}

interface StorageSlot<T> {
  read: () => T;
  write: (value: T) => void;
  clear: () => void;
  /** True when nothing has ever been written — distinct from "holds a default". */
  isUnset: () => boolean;
}

const createStorageSlot = <T>(key: string, { label, fallback, serialize = JSON.stringify, deserialize = JSON.parse }: SlotConfig<T>): StorageSlot<T> => ({
  read: () => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback() : deserialize(raw);
    } catch (error) {
      console.warn(`Failed to load ${label} from localStorage:`, error);
      return fallback();
    }
  },

  write: (value: T) => {
    try {
      localStorage.setItem(key, serialize(value));
    } catch (error) {
      console.warn(`Failed to save ${label} to localStorage:`, error);
    }
  },

  clear: () => {
    try {
      localStorage.removeItem(key);
    } catch (error) {
      console.warn(`Failed to clear ${label} from localStorage:`, error);
    }
  },

  isUnset: () => {
    try {
      return localStorage.getItem(key) === null;
    } catch {
      return true;
    }
  },
});

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `Map<string, number>` <-> plain object, for the shard-keyed number slots.
 *
 * Entries that don't parse to a finite number are dropped rather than stored as
 * `NaN` — `Number("")` is 0 and `Number("abc")` is `NaN`, and a `NaN` count
 * propagates silently through every cost calculation downstream.
 */
const countMapSlot = (key: string, label: string): StorageSlot<Map<string, number>> =>
  createStorageSlot(key, {
    label,
    fallback: () => new Map(),
    serialize: (map) => JSON.stringify(Object.fromEntries(map)),
    deserialize: (raw) => {
      const parsed: unknown = JSON.parse(raw);
      if (!isPlainObject(parsed)) return new Map();
      const entries: [string, number][] = [];
      for (const [shardId, count] of Object.entries(parsed)) {
        const amount = Number(count);
        if (Number.isFinite(amount)) entries.push([shardId, amount]);
      }
      return new Map(entries);
    },
  });

// ─── Form data ───

const EXCLUDED_FIELDS = ["shard", "quantity"] as const;

/** The target shard and its quantity are per-session, not settings — don't persist them. */
const filterFormDataForSave = (data: CalculationFormData): Partial<CalculationFormData> => {
  const result: Partial<CalculationFormData> = {};

  for (const [key, value] of Object.entries(data)) {
    if (!EXCLUDED_FIELDS.includes(key as (typeof EXCLUDED_FIELDS)[number])) {
      (result as Record<string, unknown>)[key] = value;
    }
  }

  return result;
};

/**
 * Validate a saved form field-by-field rather than all-or-nothing.
 *
 * The consumer spreads this over the defaults (`{...defaultForm, ...savedData}`), so a
 * dropped field simply falls back to its default. That makes per-field validation the
 * natural fit: one corrupted entry costs you one setting, not every setting.
 *
 * A whole-object `calculationSchema.parse` will not work here: `filterFormDataForSave`
 * strips `shard` and `quantity`, both of which the schema requires.
 */
const formFields = calculationSchema.shape;

const sanitizeFormData = (raw: unknown): Partial<CalculationFormData> | null => {
  if (!isPlainObject(raw)) return null;

  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = formFields[key as keyof typeof formFields];
    // Unknown keys are dropped: they're either from an older build or hand-added.
    if (!field) continue;
    const result = field.safeParse(value);
    if (result.success) clean[key] = result.data;
  }
  return clean as Partial<CalculationFormData>;
};

const formDataSlot = createStorageSlot<CalculationFormData | null>("calculator_data", {
  label: "form data",
  fallback: () => null,
  serialize: (data) => JSON.stringify(data === null ? null : filterFormDataForSave(data)),
  deserialize: (raw) => sanitizeFormData(JSON.parse(raw)) as CalculationFormData | null,
});

export const saveFormData = (data: CalculationFormData): void => formDataSlot.write(data);
export const loadFormData = (): CalculationFormData | null => formDataSlot.read();
export const clearFormData = (): void => formDataSlot.clear();

// ─── Auto-save toggle ───

/** Stored as a bare "true"/"false", not JSON, and defaults to enabled when absent. */
const saveEnabledSlot = createStorageSlot<boolean>("calculator_save_enabled", {
  label: "save enabled state",
  fallback: () => true,
  serialize: (enabled) => (enabled ? "true" : "false"),
  deserialize: (raw) => raw === "true",
});

export const getSaveEnabled = (): boolean => saveEnabledSlot.read();
export const setSaveEnabled = (enabled: boolean): void => saveEnabledSlot.write(enabled);

/** Nothing has written the auto-save preference yet, so this is a brand-new visitor. */
export const isFirstVisit = (): boolean => saveEnabledSlot.isUnset();

// ─── Inventory, attributes, and prices ───

const inventorySlot = countMapSlot("inventory", "inventory");
const ownedAttributesSlot = countMapSlot("owned_attributes", "owned attributes");
/** Price overrides, stored separately per Bazaar price source. */
const customPriceSlots = {
  buyOrder: countMapSlot("custom_prices_buy_order", "custom buy order prices"),
  instantBuy: countMapSlot("custom_prices_instant_buy", "custom instant buy prices"),
};
const customPriceSlot = (instantBuy: boolean) => (instantBuy ? customPriceSlots.instantBuy : customPriceSlots.buyOrder);

export const saveInventory = (inventory: Map<string, number>): void => inventorySlot.write(inventory);
export const loadInventory = (): Map<string, number> => inventorySlot.read();

export const saveOwnedAttributes = (attributes: Map<string, number>): void => ownedAttributesSlot.write(attributes);
export const loadOwnedAttributes = (): Map<string, number> => ownedAttributesSlot.read();

/** An empty map clears the entry. */
export const saveCustomPrices = (instantBuy: boolean, prices: Map<string, number>): void => {
  const slot = customPriceSlot(instantBuy);
  if (prices.size === 0) slot.clear();
  else slot.write(prices);
};
export const loadCustomPrices = (instantBuy: boolean): Map<string, number> => customPriceSlot(instantBuy).read();

// ─── Hypixel profile metadata ───

export interface HypixelProfileMeta {
  username: string;
  profileName: string;
  lastImportTime: number;
}

const profileMetaSlot = createStorageSlot<HypixelProfileMeta | null>("hypixel_profile_meta", {
  label: "Hypixel profile meta",
  fallback: () => null,
  deserialize: (raw) => {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    const { username, profileName, lastImportTime } = parsed;
    // All three are rendered directly in the inventory modal's header; a partial
    // record would show "undefined" and an Invalid Date.
    if (typeof username !== "string" || typeof profileName !== "string" || typeof lastImportTime !== "number" || !Number.isFinite(lastImportTime)) {
      return null;
    }
    return { username, profileName, lastImportTime };
  },
});

export const saveHypixelProfileMeta = (meta: HypixelProfileMeta): void => profileMetaSlot.write(meta);
export const loadHypixelProfileMeta = (): HypixelProfileMeta | null => profileMetaSlot.read();
export const clearHypixelProfileMeta = (): void => profileMetaSlot.clear();

// ─── Disabled shards ───

const disabledShardsSlot = createStorageSlot<Set<string>>("inventory_disabled_shards", {
  label: "disabled shards",
  fallback: () => new Set(),
  serialize: (disabled) => JSON.stringify([...disabled]),
  deserialize: (raw) => {
    const parsed: unknown = JSON.parse(raw);
    // Non-strings would silently never match a shard id, which looks like the
    // disable simply not working.
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  },
});

export const saveDisabledShards = (disabled: Set<string>): void => disabledShardsSlot.write(disabled);
export const loadDisabledShards = (): Set<string> => disabledShardsSlot.read();
export const clearDisabledShards = (): void => disabledShardsSlot.clear();

// ─── Custom acquisition rates (ironman) ───

/** Only rates that differ from rates.json are stored. */
const customRatesSlot = createStorageSlot<Record<string, number>>("customRates", {
  label: "custom rates",
  fallback: () => ({}),
  deserialize: (raw) => {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])));
  },
});

export const loadCustomRates = (): Record<string, number> => customRatesSlot.read();
/** An empty record clears the entry. */
export const saveCustomRates = (rates: Record<string, number>): void => {
  if (Object.keys(rates).length === 0) customRatesSlot.clear();
  else customRatesSlot.write(rates);
};

// ─── Flags ───

const booleanSlot = (key: string, label: string) =>
  createStorageSlot<boolean>(key, {
    label,
    fallback: () => false,
    serialize: (value) => String(value),
    deserialize: (raw) => raw === "true",
  });

const useInventorySlot = booleanSlot("skyshards_use_inventory", "use inventory toggle");
export const loadUseInventory = (): boolean => useInventorySlot.read();
export const saveUseInventory = (enabled: boolean): void => useInventorySlot.write(enabled);

/** "Value of spare shards" under Use Inventory (decision D5): what an owned shard is worth kept, in % of its farming cost. */
export const DEFAULT_SPARE_VALUE_PERCENT = 25;

/** A whole number in 0–100; anything else (hand-edited, empty) falls back to the default. */
export const sanitizeSpareValuePercent = (value: unknown): number => {
  const percent = typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? Number(value) : NaN;
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : DEFAULT_SPARE_VALUE_PERCENT;
};

const spareValueSlot = createStorageSlot<number>("inventory_spare_value_percent", {
  label: "spare shard value",
  fallback: () => DEFAULT_SPARE_VALUE_PERCENT,
  serialize: (percent) => String(percent),
  deserialize: (raw) => sanitizeSpareValuePercent(JSON.parse(raw)),
});
export const loadSpareValuePercent = (): number => spareValueSlot.read();
export const saveSpareValuePercent = (percent: number): void => spareValueSlot.write(sanitizeSpareValuePercent(percent));

const greenhouseSeenSlot = booleanSlot("greenhouse_modal_seen", "greenhouse modal seen");
export const hasSeenGreenhouseModal = (): boolean => greenhouseSeenSlot.read();
export const markGreenhouseModalSeen = (): void => greenhouseSeenSlot.write(true);

export type ProfileType = "ironman" | "normal";

const profileTypeSlot = createStorageSlot<ProfileType>("skyshards_profile_type", {
  label: "profile type",
  fallback: () => "ironman",
  serialize: (type) => type,
  deserialize: (raw) => (raw === "normal" ? "normal" : "ironman"),
});
export const saveProfileType = (type: ProfileType): void => profileTypeSlot.write(type);

// ─── Recipe overrides ───

const isRecipe = (value: unknown): value is Recipe =>
  isPlainObject(value) &&
  Array.isArray(value.inputs) &&
  value.inputs.length === 2 &&
  value.inputs.every((input) => typeof input === "string" && input !== "") &&
  typeof value.outputQuantity === "number" &&
  Number.isFinite(value.outputQuantity) &&
  value.outputQuantity > 0 &&
  typeof value.isReptile === "boolean";

/**
 * Pinned recipes ("Alternative Recipes"), in the order they were pinned: `recipe: null` pins
 * farming the shard. Malformed entries are dropped, and only the first per shard is kept (the
 * solver ignores later ones anyway). Whether a recipe still exists in the current data is
 * checked by the engine, which skips overrides it doesn't know.
 */
export const sanitizeRecipeOverrides = (value: unknown): RecipeOverride[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const overrides: RecipeOverride[] = [];
  for (const entry of value) {
    if (!isPlainObject(entry) || typeof entry.shardId !== "string" || entry.shardId === "" || seen.has(entry.shardId)) continue;
    if (entry.recipe !== null && !isRecipe(entry.recipe)) continue;
    seen.add(entry.shardId);
    const recipe =
      entry.recipe === null
        ? null
        : {
            inputs: [entry.recipe.inputs[0], entry.recipe.inputs[1]] as [string, string],
            outputQuantity: entry.recipe.outputQuantity,
            isReptile: entry.recipe.isReptile,
          };
    overrides.push({ shardId: entry.shardId, recipe });
  }
  return overrides;
};

const recipeOverridesSlot = createStorageSlot<RecipeOverride[]>("recipe_overrides", {
  label: "recipe overrides",
  fallback: () => [],
  deserialize: (raw) => sanitizeRecipeOverrides(JSON.parse(raw)),
});

export const loadRecipeOverrides = (): RecipeOverride[] => recipeOverridesSlot.read();
/** An empty list clears the entry. */
export const saveRecipeOverrides = (overrides: RecipeOverride[]): void => {
  const clean = sanitizeRecipeOverrides(overrides);
  if (clean.length === 0) recipeOverridesSlot.clear();
  else recipeOverridesSlot.write(clean);
};
// ─── Copy Tree dialog ───

/**
 * Merged over the defaults so an older or partial entry still loads; a field that isn't a
 * boolean (hand-edited, or from a future build) falls back to its default.
 */
const treeExportOptionsSlot = createStorageSlot<TreeExportOptions>("tree_export_options", {
  label: "export options",
  fallback: () => ({ ...DEFAULT_TREE_EXPORT_OPTIONS }),
  deserialize: (raw) => {
    const parsed: unknown = JSON.parse(raw);
    const options = { ...DEFAULT_TREE_EXPORT_OPTIONS };
    if (!isPlainObject(parsed)) return options;
    for (const key of Object.keys(options) as (keyof TreeExportOptions)[]) {
      const value = parsed[key];
      if (typeof value === "boolean") options[key] = value;
    }
    return options;
  },
});

export const loadTreeExportOptions = (): TreeExportOptions => treeExportOptionsSlot.read();
export const saveTreeExportOptions = (options: TreeExportOptions): void => treeExportOptionsSlot.write(options);

// ─── Profits page ───

/**
 * The Profits page's settings, kept as the raw object: the page owns its shape and
 * validates every field (see `parseProfitSettings`), so a stale or hand-edited entry
 * can't break it.
 */
const profitSettingsSlot = createStorageSlot<Record<string, unknown> | null>("profit_page_settings", {
  label: "profit page settings",
  fallback: () => null,
  deserialize: (raw) => {
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  },
});

export const loadProfitSettings = (): Record<string, unknown> | null => profitSettingsSlot.read();
export const saveProfitSettings = (settings: object): void => profitSettingsSlot.write({ ...settings });

// ─── Housekeeping ───

/**
 * Every key this app writes. Anything else is left over from an older build and is
 * removed on startup by `pruneUnknownStorageKeys` — so a new slot must be listed here.
 */
const KNOWN_KEYS: ReadonlySet<string> = new Set([
  "calculator_data",
  "calculator_save_enabled",
  "customRates",
  "skyshards_profile_type",
  "skyshards_use_inventory",
  "inventory",
  "owned_attributes",
  "hypixel_profile_meta",
  "inventory_disabled_shards",
  "inventory_spare_value_percent",
  "recipe_overrides",
  "custom_prices_buy_order",
  "custom_prices_instant_buy",
  "greenhouse_modal_seen",
  "tree_export_options",
  "profit_page_settings",
  "optimizer_settings",
  // Owned by the inline ad-block detector in index.html (first-paint cache), not by a slot here.
  "ss_ads_blocked",
]);

/** Wipes every key for this origin ("Reset Everything"). */
export const clearAllStorage = (): void => {
  try {
    localStorage.clear();
  } catch (error) {
    console.warn("Failed to clear localStorage:", error);
  }
};

export const pruneUnknownStorageKeys = (): void => {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key !== null && !KNOWN_KEYS.has(key)) localStorage.removeItem(key);
    }
  } catch (error) {
    console.warn("Failed to prune localStorage:", error);
  }
};

// ─── Inventory optimizer ───

type Rarity = Shard["rarity"];
const RARITIES: readonly Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];

/** The player's choices for "Optimize Inventory". */
export interface OptimizerSettings {
  /** Rarities to max, in order; a rarity left out is skipped. */
  rarityOrder: Rarity[];
  /** 0-100: how much of an attribute's normal cost the surplus must save before extra shards are farmed or bought for it. */
  minSavingsPercent: number;
}

export const DEFAULT_OPTIMIZER_SETTINGS: OptimizerSettings = { rarityOrder: [...RARITIES], minSavingsPercent: 25 };

/** Drops unknown or repeated rarities (an empty order means all of them) and clamps the percentage, so a hand-edited entry still loads. */
export const sanitizeOptimizerSettings = (value: Partial<OptimizerSettings> | null | undefined): OptimizerSettings => {
  const order = Array.isArray(value?.rarityOrder)
    ? value.rarityOrder.filter((rarity, index, all) => RARITIES.includes(rarity) && all.indexOf(rarity) === index)
    : null;
  const percent = Number(value?.minSavingsPercent);
  return {
    rarityOrder: order && order.length > 0 ? order : [...DEFAULT_OPTIMIZER_SETTINGS.rarityOrder],
    minSavingsPercent: Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : DEFAULT_OPTIMIZER_SETTINGS.minSavingsPercent,
  };
};

const optimizerSettingsSlot = createStorageSlot<OptimizerSettings>("optimizer_settings", {
  label: "optimizer settings",
  fallback: () => sanitizeOptimizerSettings(DEFAULT_OPTIMIZER_SETTINGS),
  deserialize: (raw) => sanitizeOptimizerSettings(JSON.parse(raw)),
});

export const loadOptimizerSettings = (): OptimizerSettings => optimizerSettingsSlot.read();
export const saveOptimizerSettings = (settings: OptimizerSettings): void => optimizerSettingsSlot.write(settings);
