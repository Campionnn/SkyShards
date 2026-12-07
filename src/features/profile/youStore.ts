import {
  clearHypixelProfileMeta,
  loadCustomPrices,
  loadCustomRates,
  loadDisabledShards,
  loadHypixelProfileMeta,
  loadInventory,
  loadOwnedAttributes,
  loadUseInventory,
  saveCustomPrices,
  saveCustomRates,
  saveDisabledShards,
  saveHypixelProfileMeta,
  saveInventory,
  saveOwnedAttributes,
  saveUseInventory,
  type HypixelProfileMeta,
} from "../../utilities";

/**
 * The "You" store (PLAN §4.3, connected-site.md S-YOU-01): the player's own data, one copy for every page.
 *
 * Before it, each page kept its own copy of these keys in component state, so an edit on one mounted page
 * wasn't seen by another (the coming ShardSheet edits custom rates/prices and the exclude toggle while the
 * calculator or Profits is mounted). The values still live under the same localStorage keys, read and
 * written only through the `load*`/`save*` helpers in utilities/localStorage.ts (which also translate shard
 * ids at that boundary); this module only keeps them in memory, React-free, for `useSyncExternalStore`.
 *
 * Rules: read lazily (the first snapshot); never write on read; every action persists before it notifies;
 * updates are immutable, so a changed part is a new Map/Set/object and an unchanged one keeps its identity
 * (React effects keyed on these values fire exactly when the old per-page state's did).
 */

/** Bazaar price overrides are kept per calculator price source (Shards page → Bazaar Prices). */
export type PriceSource = "buyOrder" | "instantBuy";

export interface CustomPrices {
  buyOrder: Map<string, number>;
  instantBuy: Map<string, number>;
}

/** Everything is treated as immutable: change it through the actions below, never in place. */
export interface YouState {
  /** Owned shards: shard id → count (Manage Inventory, Hypixel import). */
  inventory: Map<string, number>;
  /** Attribute shards already fused: shard id → fused count (not a level; see `fusedCountToTierLevel`). */
  ownedAttributes: Map<string, number>;
  /** Owned shards excluded from inventory-aware calculations. */
  disabledShards: Set<string>;
  /** The calculator's "Use Inventory" switch. */
  useInventory: boolean;
  /** Ironman base rates per hour that differ from rates.json (Shards page → Ironman Rates). */
  customRates: Record<string, number>;
  customPrices: CustomPrices;
  /** The last Hypixel import: who, which profile, when. */
  profileMeta: HypixelProfileMeta | null;
}

/** A value, or a function of the previous one (like React's setState). */
export type Update<T> = T | ((previous: T) => T);

let state: YouState | null = null;
const listeners = new Set<() => void>();

const readAll = (): YouState => ({
  inventory: loadInventory(),
  ownedAttributes: loadOwnedAttributes(),
  disabledShards: loadDisabledShards(),
  useInventory: loadUseInventory(),
  customRates: loadCustomRates(),
  customPrices: { buyOrder: loadCustomPrices(false), instantBuy: loadCustomPrices(true) },
  profileMeta: loadHypixelProfileMeta(),
});

const current = (): YouState => {
  if (state === null) {
    state = readAll();
    listenToOtherTabs();
  }
  return state;
};

const commit = (patch: Partial<YouState>): void => {
  state = { ...current(), ...patch };
  for (const listener of [...listeners]) listener();
};

// ─── Equality (content) ───

const sameMap = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean =>
  a.size === b.size && [...a].every(([key, value]) => b.has(key) && Object.is(b.get(key), value));

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((value) => b.has(value));

const sameRecord = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]));
};

const sameFlat = (a: Readonly<Record<string, unknown>> = {}, b: Readonly<Record<string, unknown>> = {}): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]));
};

/** Breakdown tables compared per stat (each a small label → points record). */
const sameBreakdown = (a: HypixelProfileMeta["breakdown"] = {}, b: HypixelProfileMeta["breakdown"] = {}): boolean => {
  const stats = Object.keys(a);
  return stats.length === Object.keys(b).length && stats.every((stat) => Object.hasOwn(b, stat) && sameFlat(a[stat], b[stat]));
};

const sameMeta = (a: HypixelProfileMeta | null, b: HypixelProfileMeta | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.username === b.username &&
    a.profileName === b.profileName &&
    a.lastImportTime === b.lastImportTime &&
    a.profileId === b.profileId &&
    a.gameMode === b.gameMode &&
    sameFlat(a.fields, b.fields) &&
    sameBreakdown(a.breakdown, b.breakdown));

// ─── Subscription (useSyncExternalStore) ───

/** The current state; the same object until something changes. */
export const getYouSnapshot = (): YouState => current();

export const subscribeYou = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// ─── Whole values (the page hooks' setters) ───

const resolve = <T>(update: Update<T>, previous: T): T => (typeof update === "function" ? (update as (previous: T) => T)(previous) : update);

type WholeValueKey = "inventory" | "ownedAttributes" | "disabledShards" | "useInventory";

/**
 * Setters with React's setState semantics, so the pages that held these values in `useState` behave the same:
 * a new object is a change (saved, new snapshot), the same object or primitive is not.
 */
const wholeValueSetter =
  <K extends WholeValueKey>(key: K, save: (value: YouState[K]) => void) =>
  (update: Update<YouState[K]>): void => {
    const previous = current()[key];
    const next = resolve(update, previous);
    if (Object.is(next, previous)) return;
    save(next);
    commit({ [key]: next } as Pick<YouState, K>);
  };

export const setInventory = wholeValueSetter("inventory", saveInventory);
export const setOwnedAttributes = wholeValueSetter("ownedAttributes", saveOwnedAttributes);
export const setDisabledShards = wholeValueSetter("disabledShards", saveDisabledShards);
export const setUseInventory = wholeValueSetter("useInventory", saveUseInventory);

// ─── Single entries (change only when the content does) ───

/** Excludes an owned shard from inventory-aware calculations, or includes it again. */
export const setShardDisabled = (shardId: string, disabled: boolean): void =>
  setDisabledShards((previous) => {
    if (previous.has(shardId) === disabled) return previous;
    const next = new Set(previous);
    if (disabled) next.add(shardId);
    else next.delete(shardId);
    return next;
  });

/**
 * Sets a shard's custom rate (`undefined` removes it). Only defined rates that differ from `defaultRates`
 * (rates.json) are kept and saved, re-checked over the whole record on every edit: the rule the Shards page
 * always had. While the defaults are still loading pass `{}`: every defined rate is kept.
 */
export const setCustomRate = (shardId: string, rate: number | undefined, defaultRates: Readonly<Record<string, number>>): void => {
  const previous = current().customRates;
  const customRates = Object.fromEntries(
    Object.entries({ ...previous, [shardId]: rate }).filter(
      (entry): entry is [string, number] => entry[1] !== undefined && entry[1] !== defaultRates[entry[0]],
    ),
  );
  if (sameRecord(customRates, previous)) return;
  saveCustomRates(customRates);
  commit({ customRates });
};

/** Every rate back to rates.json (the saved entry is removed). */
export const resetCustomRates = (): void => {
  const previous = current().customRates;
  saveCustomRates({});
  if (Object.keys(previous).length > 0) commit({ customRates: {} });
};

/** Sets a shard's price override for one price source (`undefined` removes it: the live Bazaar price again). */
export const setCustomPrice = (source: PriceSource, shardId: string, price: number | undefined): void => {
  const prices = current().customPrices;
  const previous = prices[source];
  const unchanged = price === undefined ? !previous.has(shardId) : previous.has(shardId) && Object.is(previous.get(shardId), price);
  if (unchanged) return;
  const next = new Map(previous);
  if (price === undefined) next.delete(shardId);
  else next.set(shardId, price);
  saveCustomPrices(source === "instantBuy", next);
  commit({ customPrices: { ...prices, [source]: next } });
};

/** Every override of one price source removed (the saved entry is removed). */
export const resetCustomPrices = (source: PriceSource): void => {
  const prices = current().customPrices;
  saveCustomPrices(source === "instantBuy", new Map());
  if (prices[source].size > 0) commit({ customPrices: { ...prices, [source]: new Map() } });
};

/** Records a Hypixel import (`null` forgets it). */
export const setProfileMeta = (meta: HypixelProfileMeta | null): void => {
  const previous = current().profileMeta;
  if (meta === null) clearHypixelProfileMeta();
  else saveHypixelProfileMeta(meta);
  if (!sameMeta(previous, meta)) commit({ profileMeta: meta });
};

// ─── Storage changed elsewhere ───

/**
 * Re-reads every value from localStorage and replaces the ones whose content changed (the others keep their
 * identity, so nothing recalculates for nothing). Writes nothing. Call it after storage was changed behind
 * the store's back (`clearAllStorage()` in Reset Everything); other tabs' writes arrive through the `storage`
 * event below. Before the first read there is nothing to refresh: that read sees storage as it is.
 */
export const reloadYou = (): void => {
  if (state === null) return;
  const fresh = readAll();
  const patch: Partial<YouState> = {};
  if (!sameMap(fresh.inventory, state.inventory)) patch.inventory = fresh.inventory;
  if (!sameMap(fresh.ownedAttributes, state.ownedAttributes)) patch.ownedAttributes = fresh.ownedAttributes;
  if (!sameSet(fresh.disabledShards, state.disabledShards)) patch.disabledShards = fresh.disabledShards;
  if (fresh.useInventory !== state.useInventory) patch.useInventory = fresh.useInventory;
  if (!sameRecord(fresh.customRates, state.customRates)) patch.customRates = fresh.customRates;
  const buyOrder = sameMap(fresh.customPrices.buyOrder, state.customPrices.buyOrder) ? state.customPrices.buyOrder : fresh.customPrices.buyOrder;
  const instantBuy = sameMap(fresh.customPrices.instantBuy, state.customPrices.instantBuy) ? state.customPrices.instantBuy : fresh.customPrices.instantBuy;
  if (buyOrder !== state.customPrices.buyOrder || instantBuy !== state.customPrices.instantBuy) patch.customPrices = { buyOrder, instantBuy };
  if (!sameMeta(fresh.profileMeta, state.profileMeta)) patch.profileMeta = fresh.profileMeta;
  if (Object.keys(patch).length > 0) commit(patch);
};

const isLocalStorage = (area: Storage | null): boolean => {
  try {
    return area === null || area === localStorage;
  } catch {
    return false;
  }
};

/**
 * Another tab wrote localStorage (`key` null: it was cleared). Every value is re-read and only changed ones are
 * replaced, which covers the written key and also a renumbering rewrite (`shard_id_map`) without listing keys here.
 */
const onStorage = (event: StorageEvent): void => {
  if (isLocalStorage(event.storageArea)) reloadYou();
};

const listenToOtherTabs = (): void => {
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("storage", onStorage);
};
