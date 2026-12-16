// The calculator's state ↔ ShareInput (docs/revamp/share-links.md §3-4), for the app's Share dialog and shared view. The
// app keeps display ids (C1, L6), which game updates renumber; a share keeps internal ids, translated here with the data
// the page has loaded. Pure (no React or DOM), but app-side: it reads DEFAULT_FORM, so the Function and the build don't
// import it.

import { DEFAULT_FORM } from "../context/initialForm";
import type { CalculationFormData } from "../schemas";
import type { Recipe, RecipeOverride, Recipes, Shard } from "../types/types";
import { SHARE_LEVEL_KEYS, shareDefaultCraftPenalty } from "./codec";
import type { ShareInput, SharePin, ShareSettings } from "./types";

/** A calculator target (the app's `Target` / `SavedTarget`): a display id and how many. */
export interface ShareStateTarget {
  shard: string;
  quantity: number;
}
// ─── App state → ShareInput ───────────────────────────────────────────────────────────────────────

/** What a link needs from the loaded shards to translate ids. */
export type ShareShardRef = Pick<Shard, "id" | "internal_id">;

/** The player's own shards (the You store's shapes), keyed by display id. */
export interface InventoryState {
  owned: ReadonlyMap<string, number>;
  disabled: ReadonlySet<string>;
  attributes: ReadonlyMap<string, number>;
}

export interface ShareableState {
  form: CalculationFormData;
  /** The calculator's target list (display ids), in the player's order. */
  targets: readonly ShareStateTarget[];
  /** Pinned recipes (display ids), in pin order. */
  pins: readonly RecipeOverride[];
  /** The loaded shards (display id ↔ internal id). */
  shards: readonly ShareShardRef[];
  /** The build's data version (`__SHARE_DATA_VERSION__`). */
  dataVersion: string;
  /** Now, in ms (Date.now()). */
  now: number;
  /** Overlays the player chose to include (the dialog's toggles); omit or leave empty to leave them out. */
  customRates?: Readonly<Record<string, number>> | null;
  /** The custom prices of the price source in use. */
  customPrices?: ReadonlyMap<string, number> | null;
  inventory?: InventoryState | null;
}

/** Money per Hour is set only when finite and above 0 (settings/values.ts `moneySet`: Infinity, null and 0 all mean "ignore key cost"). */
const moneySet = (money: number | null | undefined): money is number => typeof money === "number" && Number.isFinite(money) && money > 0;

const finiteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** The form's settings that differ from DEFAULT_FORM (the craft penalty against the profile's own default). */
export const shareSettingsOf = (form: CalculationFormData): ShareSettings => {
  const settings: ShareSettings = {};
  for (const key of ["hunterFortune", "safariFortune"] as const) {
    const value = form[key];
    if (finiteNumber(value) && value !== 0) settings[key] = value;
  }
  for (const key of SHARE_LEVEL_KEYS) {
    const level = Number(form[key] ?? 0);
    if (Number.isFinite(level) && level !== 0) settings[key] = level;
  }
  if (form.kuudraTier && form.kuudraTier !== DEFAULT_FORM.kuudraTier) settings.kuudraTier = form.kuudraTier;
  if (moneySet(form.moneyPerHour)) settings.moneyPerHour = form.moneyPerHour;
  if (form.customKuudraTime) settings.customKuudraTime = true;
  if (finiteNumber(form.kuudraTimeSeconds)) settings.kuudraTimeSeconds = form.kuudraTimeSeconds;
  for (const key of ["noWoodenBait", "excludeChameleon", "frogBonus"] as const) if (form[key]) settings[key] = true;
  if (finiteNumber(form.craftPenalty) && form.craftPenalty !== shareDefaultCraftPenalty(form.ironManView)) settings.craftPenalty = form.craftPenalty;
  return settings;
};

const internalIdIndex = new WeakMap<readonly ShareShardRef[], Map<string, string>>();
const internalIdsOf = (shards: readonly ShareShardRef[]): Map<string, string> => {
  let index = internalIdIndex.get(shards);
  if (!index) internalIdIndex.set(shards, (index = new Map(shards.map((shard) => [shard.id, shard.internal_id]))));
  return index;
};

/** Display-id record/map → internal-id record, leaving out ids the data doesn't know. */
const toInternal = (entries: Iterable<[string, number]>, internalOf: Map<string, string>): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [id, value] of entries) {
    const internalId = internalOf.get(id);
    if (internalId !== undefined) out[internalId] = value;
  }
  return out;
};

/**
 * The ShareInput for the calculator's state: the targets, the settings that differ from the defaults, the pins and the
 * overlays the player included. Targets, pins and overlay entries whose shard the loaded data doesn't know are left out.
 */
export const shareInputFromState = (state: ShareableState): ShareInput => {
  const internalOf = internalIdsOf(state.shards);
  const ironman = state.form.ironManView;
  const pins = state.pins.flatMap((pin): SharePin[] => {
    const out = internalOf.get(pin.shardId);
    if (out === undefined) return [];
    if (!pin.recipe) return [{ out, recipe: null }];
    const a = internalOf.get(pin.recipe.inputs[0]);
    const b = internalOf.get(pin.recipe.inputs[1]);
    return a === undefined || b === undefined ? [] : [{ out, recipe: { a, b, outputQuantity: pin.recipe.outputQuantity === 2 ? 2 : 1 } }];
  });
  const input: ShareInput = {
    v: 1,
    kind: "calc",
    targets: state.targets.flatMap((target) => {
      const internalId = internalOf.get(target.shard);
      return internalId === undefined ? [] : [{ internalId, quantity: target.quantity }];
    }),
    profile: ironman ? "ironman" : "normal",
    instantBuyPrices: !ironman && state.form.instantBuyPrices,
    settings: shareSettingsOf(state.form),
    pins,
    dataVersion: state.dataVersion,
    sharedAt: Math.floor(state.now / 60_000),
  };
  const rates = toInternal(Object.entries(state.customRates ?? {}), internalOf);
  if (Object.keys(rates).length > 0) input.customRates = rates;
  const prices = toInternal(state.customPrices ?? [], internalOf);
  if (Object.keys(prices).length > 0) input.customPrices = prices;
  if (state.inventory) {
    input.inventory = {
      owned: toInternal(state.inventory.owned, internalOf),
      disabled: [...state.inventory.disabled].flatMap((id) => internalOf.get(id) ?? []),
      attributes: toInternal(state.inventory.attributes, internalOf),
    };
  }
  return input;
};

// ─── ShareInput → app state ───────────────────────────────────────────────────────────────────────

export interface SharedState {
  /**
   * DEFAULT_FORM with the share's profile, price source and settings. Its target fields stay empty: the calculator
   * projects `targets` onto them (formWithTargets) as it does for its own list.
   */
  form: CalculationFormData;
  targets: ShareStateTarget[];
  pins: RecipeOverride[];
  /** Ironman rates (display id → rate), null when the share has none. */
  customRates: Record<string, number> | null;
  /** Prices for `form.instantBuyPrices`' source (display id → coins), null when the share has none. */
  customPrices: Map<string, number> | null;
  /** The shared inventory (Use Inventory on), null when it wasn't included. */
  inventory: { owned: Map<string, number>; disabled: Set<string>; attributes: Map<string, number> } | null;
  /** Internal ids the loaded data doesn't have (a shard removed from the game): their targets, pins and entries were left out. */
  unknownShards: string[];
  /**
   * Pins left out: their shard or an input shard isn't in the loaded data (also in `unknownShards`), or the data no longer
   * has their recipe (the game changed it). A second pin for the same shard isn't counted (the first one wins, as saved pins do).
   */
  droppedPins: number;
}

/** The recipe `pin` names among `recipes` (the loaded data's own object, as the calculator's pins hold), or null. */
const findRecipe = (recipes: Recipes, out: string, a: string, b: string, outputQuantity: number): Recipe | null => {
  const list = recipes[out] ?? [];
  const same = (r: Recipe, x: string, y: string) => r.outputQuantity === outputQuantity && r.inputs[0] === x && r.inputs[1] === y;
  return list.find((r) => same(r, a, b)) ?? list.find((r) => same(r, b, a)) ?? null;
};

/**
 * The calculator state a ShareInput describes, in the loaded data's display ids: the form (defaults + the share's
 * settings), the targets, the pins (the loaded recipe objects; a pin per shard, the first wins), the overlays.
 */
export const stateFromShareInput = (input: ShareInput, shards: readonly ShareShardRef[], recipes: Recipes): SharedState => {
  const displayOf = new Map(shards.map((shard) => [shard.internal_id, shard.id]));
  const unknown = new Set<string>();
  const display = (internalId: string): string | undefined => {
    const id = displayOf.get(internalId);
    if (id === undefined) unknown.add(internalId);
    return id;
  };
  const toDisplay = (record: Record<string, number>): Map<string, number> => {
    const out = new Map<string, number>();
    for (const [internalId, value] of Object.entries(record)) {
      const id = display(internalId);
      if (id !== undefined) out.set(id, value);
    }
    return out;
  };

  const ironman = input.profile !== "normal";
  const s = input.settings;
  const form: CalculationFormData = {
    ...DEFAULT_FORM,
    ...Object.fromEntries(SHARE_LEVEL_KEYS.map((key) => [key, s[key] ?? 0])),
    hunterFortune: s.hunterFortune ?? 0,
    safariFortune: s.safariFortune ?? 0,
    kuudraTier: s.kuudraTier ?? "none",
    moneyPerHour: s.moneyPerHour ?? Infinity,
    customKuudraTime: s.customKuudraTime ?? false,
    kuudraTimeSeconds: s.kuudraTimeSeconds ?? null,
    noWoodenBait: s.noWoodenBait ?? false,
    excludeChameleon: s.excludeChameleon ?? false,
    frogBonus: s.frogBonus ?? false,
    craftPenalty: s.craftPenalty ?? shareDefaultCraftPenalty(ironman),
    ironManView: ironman,
    instantBuyPrices: input.instantBuyPrices,
  };

  const targets = input.targets.flatMap((target): ShareStateTarget[] => {
    const shard = display(target.internalId);
    return shard === undefined ? [] : [{ shard, quantity: target.quantity }];
  });

  let droppedPins = 0;
  const pinned = new Set<string>();
  const pins = input.pins.flatMap((pin): RecipeOverride[] => {
    const shardId = display(pin.out);
    if (shardId === undefined) {
      droppedPins++;
      return [];
    }
    if (pinned.has(shardId)) return [];
    if (!pin.recipe) {
      pinned.add(shardId);
      return [{ shardId, recipe: null }];
    }
    const a = display(pin.recipe.a);
    const b = display(pin.recipe.b);
    if (a === undefined || b === undefined) {
      droppedPins++;
      return [];
    }
    const recipe = findRecipe(recipes, shardId, a, b, pin.recipe.outputQuantity);
    if (!recipe) {
      droppedPins++;
      return [];
    }
    pinned.add(shardId);
    return [{ shardId, recipe }];
  });

  const customRates = input.customRates ? Object.fromEntries(toDisplay(input.customRates)) : null;
  const customPrices = input.customPrices ? toDisplay(input.customPrices) : null;
  const inventory = input.inventory
    ? {
        owned: toDisplay(input.inventory.owned),
        disabled: new Set(input.inventory.disabled.flatMap((internalId) => display(internalId) ?? [])),
        attributes: toDisplay(input.inventory.attributes),
      }
    : null;

  return { form, targets, pins, customRates, customPrices, inventory, unknownShards: [...unknown], droppedPins };
};
