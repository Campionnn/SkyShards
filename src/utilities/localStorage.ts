import { calculationSchema, type CalculationFormData } from "../schemas";
import { DEFAULT_TREE_EXPORT_OPTIONS, LEVELED_SHARDS } from "../constants";
import type { Recipe, RecipeOverride, Shard, TreeExportOptions } from "../types/types";
import { SHARD_DATA_VERSION, currentShardIdMap, idTranslator, internalIdOf, type ShardIdMap } from "./idMap";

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
  /** Holds shard ids: kept in the current numbering (`shard_id_map`, P3.4). */
  shardKeyed?: boolean;
}

interface StorageSlot<T> {
  read: () => T;
  write: (value: T) => void;
  clear: () => void;
  /** True when nothing has ever been written — distinct from "holds a default". */
  isUnset: () => boolean;
}

const createStorageSlot = <T>(
  key: string,
  { label, fallback, serialize = JSON.stringify, deserialize = JSON.parse, shardKeyed = false }: SlotConfig<T>,
): StorageSlot<T> => ({
  read: () => {
    try {
      if (shardKeyed) ensureCurrentNumbering();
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
      if (shardKeyed) rememberNumbering();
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
    shardKeyed: true,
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
  shardKeyed: true,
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

/** The calculator form fields a Hypixel import can set (import v2 registry; the old import sets the 9 levels). */
export const IMPORTED_FORM_KEYS = [
  "ironManView",
  "hunterFortune",
  "safariFortune",
  ...LEVELED_SHARDS.map((shard) => shard.key),
  "kuudraTier",
] as const satisfies readonly (keyof CalculationFormData)[];

export type ImportedFormKey = (typeof IMPORTED_FORM_KEYS)[number];

/** Form values as last applied from Hypixel. */
export type ImportedFormFields = Partial<Pick<CalculationFormData, ImportedFormKey>>;

export interface HypixelProfileMeta {
  username: string;
  profileName: string;
  lastImportTime: number;
  /** Hypixel's profile id (import fixes 2026-12; older records have none). */
  profileId?: string;
  /** Hypixel's `game_mode`: null = normal, "ironman", "island" (Stranded), … */
  gameMode?: string | null;
  /**
   * The calculator form values last applied from this import. They persist with the import, not with Auto Save: with
   * Auto Save off the form starts from the defaults plus these (A10), and a form value that differs from its entry here
   * was edited after the import (the "Hypixel" / "edited" badges).
   */
  fields?: ImportedFormFields;
  /** Where the imported stats come from: stat → source label → points ("Hunting Level 42": 42). */
  breakdown?: Record<string, Record<string, number>>;
}

const MAX_META_TEXT = 120;
const MAX_BREAKDOWN_STATS = 16;
const MAX_BREAKDOWN_SOURCES = 50;

const isShortText = (value: unknown): value is string => typeof value === "string" && value !== "" && value.length <= MAX_META_TEXT;

/** Each known key checked against the form schema; invalid or unknown entries are dropped. */
export const sanitizeImportedFields = (value: unknown): ImportedFormFields => {
  const clean: Record<string, unknown> = {};
  if (!isPlainObject(value)) return clean;
  for (const key of IMPORTED_FORM_KEYS) {
    if (!Object.hasOwn(value, key)) continue;
    const result = formFields[key].safeParse(value[key]);
    if (result.success && result.data !== undefined) clean[key] = result.data;
  }
  return clean as ImportedFormFields;
};

/** stat → label → finite number, kept small; anything else is dropped. */
const sanitizeBreakdown = (value: unknown): Record<string, Record<string, number>> => {
  const clean: Record<string, Record<string, number>> = {};
  if (!isPlainObject(value)) return clean;
  for (const [stat, sources] of Object.entries(value).slice(0, MAX_BREAKDOWN_STATS)) {
    if (!isShortText(stat) || !isPlainObject(sources)) continue;
    const entries = Object.entries(sources)
      .filter((entry): entry is [string, number] => isShortText(entry[0]) && typeof entry[1] === "number" && Number.isFinite(entry[1]))
      .slice(0, MAX_BREAKDOWN_SOURCES);
    if (entries.length > 0) clean[stat] = Object.fromEntries(entries);
  }
  return clean;
};

const sanitizeProfileMeta = (value: unknown): HypixelProfileMeta | null => {
  if (!isPlainObject(value)) return null;
  const { username, profileName, lastImportTime, profileId, gameMode } = value;
  // All three are rendered directly in the inventory modal's header; a partial
  // record would show "undefined" and an Invalid Date.
  if (typeof username !== "string" || typeof profileName !== "string" || typeof lastImportTime !== "number" || !Number.isFinite(lastImportTime)) {
    return null;
  }
  const meta: HypixelProfileMeta = { username, profileName, lastImportTime };
  // The later fields are optional: a record without them (or with an unreadable one) loads like the 3-field records.
  if (isShortText(profileId)) meta.profileId = profileId;
  if (gameMode === null || isShortText(gameMode)) meta.gameMode = gameMode;
  const fields = sanitizeImportedFields(value.fields);
  if (Object.keys(fields).length > 0) meta.fields = fields;
  const breakdown = sanitizeBreakdown(value.breakdown);
  if (Object.keys(breakdown).length > 0) meta.breakdown = breakdown;
  return meta;
};

const profileMetaSlot = createStorageSlot<HypixelProfileMeta | null>("hypixel_profile_meta", {
  label: "Hypixel profile meta",
  fallback: () => null,
  deserialize: (raw) => sanitizeProfileMeta(JSON.parse(raw)),
});

export const saveHypixelProfileMeta = (meta: HypixelProfileMeta): void => profileMetaSlot.write(meta);
export const loadHypixelProfileMeta = (): HypixelProfileMeta | null => profileMetaSlot.read();
export const clearHypixelProfileMeta = (): void => profileMetaSlot.clear();

// ─── Import: manual hunting sources ───

/**
 * What the player set for the sources Hypixel doesn't share (import v2's "manual" list: Century Cake, Hunting Hotspot,
 * Eagle pets, …): source id → the chosen option value or number. Remembered across imports and profiles; ids the next
 * import no longer lists are ignored there (`validChoices` in features/import), not deleted.
 */
export type ManualSourceChoices = Record<string, number | string>;

const MAX_CHOICES = 64;

/** Short ids with a short string or finite number; anything else is dropped. */
export const sanitizeManualSourceChoices = (value: unknown): ManualSourceChoices => {
  const clean: ManualSourceChoices = {};
  if (!isPlainObject(value)) return clean;
  for (const [id, choice] of Object.entries(value).slice(0, MAX_CHOICES)) {
    if (id === "" || id.length > 80) continue;
    if ((typeof choice === "string" && choice.length <= 80) || (typeof choice === "number" && Number.isFinite(choice))) clean[id] = choice;
  }
  return clean;
};

const manualSourcesSlot = createStorageSlot<ManualSourceChoices>("hunting_manual_sources", {
  label: "manual hunting sources",
  fallback: () => ({}),
  deserialize: (raw) => sanitizeManualSourceChoices(JSON.parse(raw)),
});

export const loadManualSourceChoices = (): ManualSourceChoices => manualSourcesSlot.read();
/** An empty record clears the entry. */
export const saveManualSourceChoices = (choices: ManualSourceChoices): void => {
  const clean = sanitizeManualSourceChoices(choices);
  if (Object.keys(clean).length === 0) manualSourcesSlot.clear();
  else manualSourcesSlot.write(clean);
};

// ─── Disabled shards ───

const disabledShardsSlot = createStorageSlot<Set<string>>("inventory_disabled_shards", {
  label: "disabled shards",
  shardKeyed: true,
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
  shardKeyed: true,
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

/**
 * The Greenhouse promo's version (Layout's callout, connected-site S-YOU-04). Closing the callout (or following it) stores
 * this in `greenhouse_modal_seen`, and the callout shows while the stored value differs: `"true"`, which the 2026-02
 * announcement modal wrote, means an older promo was closed, so the callout shows again (owner, 2026-12-06: Greenhouse
 * has had major updates since). The next big Greenhouse update bumps this.
 */
export const GREENHOUSE_PROMO_VERSION = "2026-12";

/** The key keeps its name: it held "true" (the old modal was closed); now it holds the promo version that was closed. */
const greenhouseSeenSlot = createStorageSlot<string | null>("greenhouse_modal_seen", {
  label: "greenhouse promo seen",
  fallback: () => null,
  serialize: (version) => version ?? "",
  deserialize: (raw) => raw,
});
/** What `greenhouse_modal_seen` holds: the promo version that was closed ("true" = the 2026-02 modal), or null (never closed). */
export const loadGreenhousePromoSeen = (): string | null => greenhouseSeenSlot.read();
/** The current promo (GREENHOUSE_PROMO_VERSION) was closed. */
export const isGreenhousePromoDismissed = (): boolean => greenhouseSeenSlot.read() === GREENHOUSE_PROMO_VERSION;
export const dismissGreenhousePromo = (): void => greenhouseSeenSlot.write(GREENHOUSE_PROMO_VERSION);

/** A JWT's three base64url parts: anything else in the slot reads as logged out. */
const AUTH_TOKEN_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const isAuthToken = (token: string): boolean => token.length <= 4096 && AUTH_TOKEN_RE.test(token);

/**
 * The Discord login's token (D16 rate reports, features/auth): the 30-day JWT SkyShards-API mints for the leaderboard's
 * login (one account with Greenhouse), stored bare. Greenhouse keeps its own copy under its own key on its own origin.
 */
const authTokenSlot = createStorageSlot<string | null>("skyshards_auth_token", {
  label: "login token",
  fallback: () => null,
  serialize: (token) => token ?? "",
  deserialize: (raw) => (isAuthToken(raw) ? raw : null),
});
export const loadAuthToken = (): string | null => authTokenSlot.read();
/** Stores a token; something that isn't one logs out instead. */
export const saveAuthToken = (token: string): void => (isAuthToken(token) ? authTokenSlot.write(token) : authTokenSlot.clear());
export const clearAuthToken = (): void => authTokenSlot.clear();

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
  shardKeyed: true,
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
// ─── Calculator target list (P5, session S4) ───

/** One target of the calculator's list: a shard id and how many to make. */
export interface SavedTarget {
  shard: string;
  quantity: number;
}

export const MAX_TARGET_QUANTITY = 100_000;

/**
 * The target list as saved: entries with an id this build's data knows (after the renumbering translation) and a whole
 * quantity clamped to 1…100,000; the first entry per shard wins. Anything else is dropped, never thrown.
 */
export const sanitizeTargets = (value: unknown): SavedTarget[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const targets: SavedTarget[] = [];
  for (const entry of value) {
    if (!isPlainObject(entry) || typeof entry.shard !== "string" || seen.has(entry.shard) || internalIdOf(entry.shard) === undefined) continue;
    const quantity = typeof entry.quantity === "number" ? entry.quantity : Number.NaN;
    if (!Number.isFinite(quantity)) continue;
    seen.add(entry.shard);
    targets.push({ shard: entry.shard, quantity: Math.min(MAX_TARGET_QUANTITY, Math.max(1, Math.round(quantity))) });
  }
  return targets;
};

/**
 * The targets a saved form held before the list existed: Multi-Shard Mode's selection (`materialsOnly` with
 * `selectedShardKeys` + `shardQuantities`, a missing quantity counting as 1 as the calculation does). A single target was
 * never saved (`calculator_data` drops `shard` / `quantity`), so anything else gives an empty list.
 */
export const targetsFromSavedForm = (form: Partial<CalculationFormData> | null): SavedTarget[] => {
  if (!form?.materialsOnly || !form.selectedShardKeys?.length) return [];
  const quantities = new Map((form.shardQuantities ?? []).map(({ shard, quantity }) => [shard.id, quantity]));
  return sanitizeTargets(form.selectedShardKeys.map((shard) => ({ shard, quantity: quantities.get(shard) || 1 })));
};

const targetsSlot = createStorageSlot<SavedTarget[] | null>("calculator_targets", {
  label: "calculator targets",
  shardKeyed: true,
  fallback: () => null,
  deserialize: (raw) => sanitizeTargets(JSON.parse(raw)),
});

/** The remembered target list, or null when none was saved (a first visit, Auto Save off, or a build from before the list). */
export const loadCalculatorTargets = (): SavedTarget[] | null => targetsSlot.read();
export const saveCalculatorTargets = (targets: SavedTarget[]): void => targetsSlot.write(sanitizeTargets(targets));
export const clearCalculatorTargets = (): void => targetsSlot.clear();

// ─── Fusion Tree view (P5, session S4) ───

export type TreeView = "tree" | "steps";

/** "Tree | Steps" on the Fusion Tree card: remembered across visits (not tied to Auto Save, like the Copy Tree options). */
const treeViewSlot = createStorageSlot<TreeView>("calculator_tree_view", {
  label: "fusion tree view",
  fallback: () => "tree",
  serialize: (view) => view,
  deserialize: (raw) => (raw === "steps" ? "steps" : "tree"),
});

export const loadTreeView = (): TreeView => treeViewSlot.read();
export const saveTreeView = (view: TreeView): void => treeViewSlot.write(view);

// ─── Materials Needed order (S4 follow-up) ───

export type MaterialsSort = "time" | "amount" | "method";

/** Materials Needed's "Time | Amount | Method" (Normal: "Cost | …"; "time" = the biggest cost first): remembered like the tree view. */
const materialsSortSlot = createStorageSlot<MaterialsSort>("calculator_materials_sort", {
  label: "materials order",
  fallback: () => "time",
  serialize: (sort) => sort,
  deserialize: (raw) => (raw === "amount" || raw === "method" ? raw : "time"),
});

export const loadMaterialsSort = (): MaterialsSort => materialsSortSlot.read();
export const saveMaterialsSort = (sort: MaterialsSort): void => materialsSortSlot.write(sort);
// ─── Target order (S4 follow-up, 2026-12-14) ───

export type TargetSort = "longest" | "shortest" | "name" | "rarity";

/** The Fusion Tree's target order (All targets, the picker, ‹ ›): "Longest Time" (Normal "Highest Cost") by default. */
const targetSortSlot = createStorageSlot<TargetSort>("calculator_target_sort", {
  label: "target order",
  fallback: () => "longest",
  serialize: (sort) => sort,
  deserialize: (raw) => (raw === "shortest" || raw === "name" || raw === "rarity" ? raw : "longest"),
});

export const loadTargetSort = (): TargetSort => targetSortSlot.read();
export const saveTargetSort = (sort: TargetSort): void => targetSortSlot.write(sort);

// ─── Settings rows closed by the player (S4 follow-up, 2026-12-14) ───

/**
 * The settings rows the player closed ("fortune", "levels"…): on desktop every row starts open (owner, 2026-12-14) and the
 * ones closed here stay closed. Section ids are the settings column's own; unknown ones are ignored there. Not tied to
 * Auto Save (a layout preference, like the tree view).
 */
const closedSettingsSlot = createStorageSlot<string[]>("calculator_closed_settings", {
  label: "closed settings rows",
  fallback: () => [],
  deserialize: (raw) => {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 40))].slice(0, 40);
  },
});

export const loadClosedSettings = (): string[] => closedSettingsSlot.read();
/** An empty list clears the entry. */
export const saveClosedSettings = (ids: readonly string[]): void => {
  const clean = [...new Set(ids)];
  if (clean.length === 0) closedSettingsSlot.clear();
  else closedSettingsSlot.write(clean);
};
// ─── Copy Tree dialog ───

/**
 * Merged over the defaults so an older or partial entry still loads; a field that isn't a
 * boolean (hand-edited, or from a future build) falls back to its default. The old toggles
 * (countOwned, includeFused, allTrees) are ignored: each export now follows its mod.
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

// ─── Shard numbering (PLAN P3.4, utilities/idMap.ts) ───

const SHARD_ID_MAP_KEY = "shard_id_map";

const isShardIdMap = (value: unknown): value is ShardIdMap =>
  isPlainObject(value) && typeof value.version === "string" && isPlainObject(value.ids) && Object.values(value.ids).every((id) => typeof id === "string");

/**
 * The numbering the saved shard ids were written in. Written as `{"version":…,"ids":…}` so the
 * version can be checked without parsing the ~8 KB table.
 */
const shardIdMapSlot = createStorageSlot<ShardIdMap | null>(SHARD_ID_MAP_KEY, {
  label: "shard id map",
  fallback: () => null,
  serialize: (map) => JSON.stringify(map === null ? null : { version: map.version, ids: map.ids }),
  deserialize: (raw) => {
    const parsed: unknown = JSON.parse(raw);
    return isShardIdMap(parsed) ? { version: parsed.version, ids: { ...parsed.ids } } : null;
  },
});

export const loadShardIdMap = (): ShardIdMap | null => shardIdMapSlot.read();
export const saveShardIdMap = (map: ShardIdMap | null): void => (map === null ? shardIdMapSlot.clear() : shardIdMapSlot.write(map));

const isCurrentNumbering = (raw: string | null): boolean => raw !== null && raw.startsWith(`{"version":${JSON.stringify(SHARD_DATA_VERSION)},`);

/** After writing shard ids: record that they are in this build's numbering (once it isn't recorded already). */
const rememberNumbering = (): void => {
  if (!isCurrentNumbering(localStorage.getItem(SHARD_ID_MAP_KEY))) shardIdMapSlot.write(currentShardIdMap());
};

type Translate = (id: string) => string | undefined;

/** Plain `{ [id]: value }`: entries keep their value under the new id; untranslatable ones go. */
const translateKeys = (value: unknown, translate: Translate, drop: (id: string) => void): unknown => {
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [id, entry] of Object.entries(value)) {
    const next = translate(id);
    if (next === undefined) drop(id);
    else out[next] = entry;
  }
  return out;
};

const translateList = (value: unknown, translate: Translate, drop: (id: string) => void): unknown =>
  Array.isArray(value)
    ? value.flatMap((id) => {
        if (typeof id !== "string") return [id];
        const next = translate(id);
        if (next === undefined) drop(id);
        return next === undefined ? [] : [next];
      })
    : value;

/** Every key that holds shard ids, and how its ids are found. Malformed parts are left to the slot's sanitiser. */
const SHARD_KEYED: Record<string, (value: unknown, translate: Translate, drop: (id: string) => void) => unknown> = {
  inventory: translateKeys,
  owned_attributes: translateKeys,
  custom_prices_buy_order: translateKeys,
  custom_prices_instant_buy: translateKeys,
  customRates: translateKeys,
  inventory_disabled_shards: translateList,
  calculator_targets: (value, translate, drop) =>
    Array.isArray(value)
      ? value.flatMap((entry) => {
          if (!isPlainObject(entry) || typeof entry.shard !== "string") return [entry];
          const shard = translate(entry.shard);
          if (shard === undefined) drop(entry.shard);
          return shard === undefined ? [] : [{ ...entry, shard }];
        })
      : value,
  recipe_overrides: (value, translate, drop) =>
    Array.isArray(value)
      ? value.flatMap((entry) => {
          if (!isPlainObject(entry) || typeof entry.shardId !== "string") return [entry];
          const ids = [entry.shardId, ...(isPlainObject(entry.recipe) && Array.isArray(entry.recipe.inputs) ? entry.recipe.inputs : [])];
          const next = ids.map((id) => (typeof id === "string" ? translate(id) : id));
          if (next.some((id) => id === undefined)) {
            ids.forEach((id, i) => next[i] === undefined && drop(String(id)));
            return [];
          }
          return [{ ...entry, shardId: next[0], ...(isPlainObject(entry.recipe) ? { recipe: { ...entry.recipe, inputs: next.slice(1) } } : {}) }];
        })
      : value,
  calculator_data: (value, translate, drop) => {
    if (!isPlainObject(value)) return value;
    const form: Record<string, unknown> = { ...value, selectedShardKeys: translateList(value.selectedShardKeys, translate, drop) };
    if (value.selectedShardKeys === undefined) delete form.selectedShardKeys;
    if (Array.isArray(value.shardQuantities)) {
      form.shardQuantities = value.shardQuantities.flatMap((item) => {
        if (!isPlainObject(item) || !isPlainObject(item.shard) || typeof item.shard.id !== "string") return [item];
        const id = translate(item.shard.id);
        if (id === undefined) drop(item.shard.id);
        return id === undefined ? [] : [{ ...item, shard: { ...item.shard, id } }];
      });
    }
    return form;
  },
};

/**
 * Before shard ids are read: if they were written in another numbering (a data update
 * renumbered shards since), translate every saved id old id -> internal_id -> new id, rewrite
 * the keys (same shapes as before), then record the new numbering. All or nothing: if a write
 * fails, the keys written so far are put back and the old numbering stays recorded, to retry
 * next time (the ids are then read as they are). Nothing recorded (data from before P3.4, or
 * never saved): assumed current.
 */
const ensureCurrentNumbering = (): void => {
  const rawMap = localStorage.getItem(SHARD_ID_MAP_KEY);
  if (rawMap === null || isCurrentNumbering(rawMap)) return;
  const previous = shardIdMapSlot.read();
  if (previous === null) return void shardIdMapSlot.write(currentShardIdMap());

  const translate = idTranslator(previous);
  const dropped: string[] = [];
  const rewrites: [key: string, before: string, after: string][] = [];
  for (const [key, translateValue] of Object.entries(SHARD_KEYED)) {
    const before = localStorage.getItem(key);
    if (before === null) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(before);
    } catch {
      continue; // Unreadable: the slot's own read reports it.
    }
    const after = JSON.stringify(translateValue(parsed, translate, (id) => dropped.push(`${key}:${id}`)));
    if (after !== before) rewrites.push([key, before, after]);
  }

  const written: [string, string][] = [];
  try {
    for (const [key, before, after] of rewrites) {
      localStorage.setItem(key, after);
      written.push([key, before]);
    }
    shardIdMapSlot.write(currentShardIdMap());
  } catch (error) {
    // Never lose data over this: put back what was rewritten and read the old ids as they are.
    try {
      for (const [key, before] of written) localStorage.setItem(key, before);
    } catch {
      // Nothing more to do; the next load retries.
    }
    console.warn("Failed to move saved shard ids to the new numbering:", error);
    return;
  }
  console.info(
    `Shard ids renumbered by a data update: saved data moved to the new ids (${rewrites.map(([key]) => key).join(", ") || "nothing to move"})` +
      (dropped.length > 0 ? `; dropped shards the data no longer has: ${dropped.join(", ")}.` : "."),
  );
};

/**
 * At startup (main.tsx): saved shard ids with no numbering recorded (written before P3.4) are in this build's
 * numbering, so record it now. Otherwise nothing would record it until the player saves something, and a data update
 * that renumbers shards before then would read them in the wrong numbering. Only when some shard-keyed key holds a
 * value; a recorded map (current or older) is left alone, so the read-time translation still runs.
 */
export const rememberShardNumberingIfUnset = (): void => {
  try {
    if (localStorage.getItem(SHARD_ID_MAP_KEY) !== null) return;
    if (Object.keys(SHARD_KEYED).some((key) => localStorage.getItem(key) !== null)) shardIdMapSlot.write(currentShardIdMap());
  } catch (error) {
    console.warn("Failed to record the shard numbering:", error);
  }
};
// ─── Housekeeping ───
// Keys are not allow-listed and nothing is deleted at startup any more (owner, 2026-12-08/09: the storage cleaner and
// its key list go): a key an older build left behind just sits there. Every slot here still gets saved-data fixtures
// (src/test/savedData, checked by savedData.test.ts, which finds the keys in this file).

/** Wipes every key for this origin ("Reset Everything"). */
export const clearAllStorage = (): void => {
  try {
    localStorage.clear();
  } catch (error) {
    console.warn("Failed to clear localStorage:", error);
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
