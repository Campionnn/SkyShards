// Deep links (PLAN §4.4, connected-site S-LINK-01…07): the URLs the site writes for a shard on every page, and the
// lenient readers that turn a URL parameter back into a shard. Display ids (C1, E33) are renumbered by game updates,
// so links the site writes carry the name's slug ("glacite-walker"); readers also take an id, a name or an internal id.
//
// Pure (no React, no DOM): pages read and write these through the router; builders return router paths without
// BASE_URL, for <Link to>.

import type { Shard } from "../../types/types";

/** What a link needs from a shard. */
export type ShardRef = Pick<Shard, "id" | "name" | "internal_id">;

/** Raw `location.search` ("?a=b" or "") or parsed params. */
export type SearchInput = string | URLSearchParams;

/** Lowercase letters and digits only: case, spaces, "_", "-" and apostrophes don't matter in a lookup. */
export const normalizeShardKey = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** "Glacite Walker" → "glacite-walker": the shard's address in links. */
export const shardSlug = (shard: Pick<Shard, "name">): string =>
  shard.name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** A display id: rarity letter + number, with the optional "-N" variant suffix ("e33", "L4", "C1-2"). */
const DISPLAY_ID = /^[curelm]\d+(?:-\d+)?$/i;
/** Longer values are not a shard (and are not worth normalising). */
const MAX_PARAM_LENGTH = 80;

interface ShardIndex {
  byId: Map<string, ShardRef>;
  byName: Map<string, ShardRef>;
  byInternalId: Map<string, ShardRef>;
}

// One index per shard list (the lists come from DataService's cache, so this is built once per page load).
const indexes = new WeakMap<readonly ShardRef[], ShardIndex>();

const indexOf = (shards: readonly ShardRef[]): ShardIndex => {
  let index = indexes.get(shards);
  if (index) return index;
  index = { byId: new Map(), byName: new Map(), byInternalId: new Map() };
  for (const shard of shards) {
    index.byId.set(shard.id.toLowerCase(), shard);
    const name = normalizeShardKey(shard.name);
    if (name && !index.byName.has(name)) index.byName.set(name, shard);
    const internalId = normalizeShardKey(shard.internal_id);
    if (!internalId) continue;
    if (!index.byInternalId.has(internalId)) index.byInternalId.set(internalId, shard);
    // "SHARD_SEA_ARCHER" is also reachable as "sea_archer".
    const bare = internalId.replace(/^shard/, "");
    if (bare && !index.byInternalId.has(bare)) index.byInternalId.set(bare, shard);
  }
  indexes.set(shards, index);
  return index;
};

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * The shard a URL value names, or null. Lenient: a display id ("e33", any case), a name or slug ("Glacite Walker",
 * "glacite-walker", "glacite_walker"), or an internal id ("SHARD_GHOST", "sea_archer"). Checked in that order, so an id
 * never loses to another shard's name and a name never loses to another shard's internal id.
 */
export const resolveShardParam = <T extends ShardRef>(value: string | null | undefined, shards: readonly T[]): T | null => {
  if (!value || shards.length === 0) return null;
  const raw = safeDecode(value).trim();
  if (!raw || raw.length > MAX_PARAM_LENGTH) return null;
  const index = indexOf(shards);
  if (DISPLAY_ID.test(raw)) {
    const byId = index.byId.get(raw.toLowerCase());
    if (byId) return byId as T;
  }
  const key = normalizeShardKey(raw);
  if (!key) return null;
  return (index.byName.get(key) ?? index.byInternalId.get(key) ?? null) as T | null;
};

// ─── Query strings ────────────────────────────────────────────────────────────────────────────────

/** Encodes like URLSearchParams but keeps ":" and "," readable (targets=tiamat:2,newt:5) and writes spaces as "+". */
const encodeQueryPart = (value: string): string => encodeURIComponent(value).replace(/%20/g, "+").replace(/%3A/gi, ":").replace(/%2C/gi, ",");

const formatSearch = (entries: Iterable<[string, string]>): string => {
  const parts = [...entries].map(([key, value]) => `${encodeQueryPart(key)}=${encodeQueryPart(value)}`);
  return parts.length ? `?${parts.join("&")}` : "";
};

const toParams = (search: SearchInput): URLSearchParams => new URLSearchParams(search);

type ParamValue = string | number | null | undefined;

/**
 * `search` with `changes` applied: a value sets the parameter (in place when it already exists), null / undefined / ""
 * removes it. Every other parameter is kept. Returns "?…" or "" (for `navigate({ search })`).
 */
export const withSearchParams = (search: SearchInput, changes: Record<string, ParamValue>): string => {
  const params = toParams(search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === "") params.delete(key);
    else params.set(key, String(value));
  }
  return formatSearch(params);
};

const linkTo = (pathname: string, params: Record<string, ParamValue>): string =>
  pathname +
  formatSearch(
    Object.entries(params)
      .filter((entry): entry is [string, string | number] => entry[1] !== null && entry[1] !== undefined && entry[1] !== "")
      .map(([key, value]) => [key, String(value)]),
  );

// ─── Quantities ───────────────────────────────────────────────────────────────────────────────────

/** Quantities in links stay between 1 and this (a typo can't start a billion-shard calculation). */
export const MAX_LINK_QUANTITY = 100_000;

const clampQuantity = (quantity: number): number => Math.min(MAX_LINK_QUANTITY, Math.max(1, Math.floor(quantity)));

/** A quantity from a URL: a whole number from 1 to MAX_LINK_QUANTITY; missing or junk gives `fallback`. */
export const parseLinkQuantity = (value: string | null | undefined, fallback = 1): number => {
  if (value === null || value === undefined || value.trim() === "") return fallback;
  const quantity = Number(value);
  return Number.isFinite(quantity) ? clampQuantity(quantity) : fallback;
};

// ─── Page vocabularies ────────────────────────────────────────────────────────────────────────────

/**
 * The Profits tables (the same ids as `TABLE_IDS` in components/profit/profitSettings.ts; a test keeps them equal).
 * "chains" (Fusion chains before the P6.4 merge) still links: it opens Fusions → Best path.
 */
export const PROFIT_TABS = ["farming", "fusions", "chains", "flips", "farmFusions", "inventory"] as const;
export type ProfitTab = (typeof PROFIT_TABS)[number];

/** The Fusions tab's views (`FUSIONS_VIEWS` in profitSettings.ts): one row per recipe, or each result's best path. */
export const PROFIT_VIEWS = ["one", "path"] as const;
export type ProfitView = (typeof PROFIT_VIEWS)[number];

export const SHARD_RARITIES = ["common", "uncommon", "rare", "epic", "legendary"] as const;
export type ShardRarity = (typeof SHARD_RARITIES)[number];

/** The Shards page's Type filter values besides "all". */
export const SHARD_TYPES = ["direct", "fuse"] as const;
export type ShardTypeFilter = (typeof SHARD_TYPES)[number];

/** `value` matched against `options` ignoring case and punctuation ("farm-fusions" = "farmFusions"); null if none. */
const oneOf = <T extends string>(value: string | null, options: readonly T[]): T | null => {
  if (!value) return null;
  const key = normalizeShardKey(value);
  return options.find((option) => normalizeShardKey(option) === key) ?? null;
};

/** Longest `q` a Shards link keeps (the Profits search keeps 100 characters too). */
const MAX_QUERY_LENGTH = 100;

// ─── Builders ─────────────────────────────────────────────────────────────────────────────────────

type Named = Pick<Shard, "name">;

/** The calculator with `shard` as the target (`qty` when given). */
export const calculatorLink = (shard: Named, quantity?: number): string =>
  linkTo("/", { shard: shardSlug(shard), qty: quantity === undefined ? undefined : clampQuantity(quantity) });

/** The calculator in Multi-Shard Mode with these targets. */
export const calculatorTargetsLink = (targets: readonly { shard: Named; quantity: number }[]): string =>
  linkTo("/", { targets: targets.map(({ shard, quantity }) => `${shardSlug(shard)}:${clampQuantity(quantity)}`).join(",") });

/** Which side of the Recipes page a link selects: "out" = how to make it, "in" = what it makes. */
export type RecipeSide = "out" | "in";

export const recipesLink = (shard: Named, side: RecipeSide = "out"): string => linkTo("/recipes", { [side]: shardSlug(shard) });

export const fusionLinesLink = (shard: Named): string => linkTo("/fusion-lines", { shard: shardSlug(shard) });

/**
 * Profits on `tab` (else the visitor's last tab; `view` picks Fusions' One fusion / Best path), showing `shard`; `book`
 * also opens that shard's order book (the shard sheet's "Depth chart in Profits").
 */
export const profitsLink = ({ tab, view, shard, book }: { tab?: ProfitTab; view?: ProfitView; shard?: Named; book?: boolean } = {}): string =>
  linkTo("/profits", { tab, view, shard: shard ? shardSlug(shard) : undefined, book: book && shard ? "1" : undefined });

export interface ShardsFilters {
  q?: string;
  rarity?: ShardRarity | "all";
  type?: ShardTypeFilter | "all";
}

/** The Shards page with its search and filters set ("all" = no filter). */
export const shardsLink = ({ q, rarity, type }: ShardsFilters = {}): string =>
  linkTo("/shards", {
    q: q?.trim() ? q.slice(0, MAX_QUERY_LENGTH) : undefined,
    rarity: rarity === "all" ? undefined : rarity,
    type: type === "all" ? undefined : type,
  });

/** The shard's own page (D9; the route is built later). */
export const shardPageLink = (shard: Named): string => `/shards/${shardSlug(shard)}`;

// ─── Readers ──────────────────────────────────────────────────────────────────────────────────────

/** Raw values that named no shard, for a "No shard called …" message. */
type Unknown = { unknown: string[] };

/** Short, quoted, for a toast: `No shard called "nope"` / `No shards called "a", "b"`. */
export const describeUnknownShards = (values: readonly string[]): string => {
  const quoted = values.slice(0, 3).map((value) => `"${value.length > 40 ? `${value.slice(0, 40)}…` : value}"`);
  return `${values.length > 1 ? "No shards" : "No shard"} called ${quoted.join(", ")}${values.length > 3 ? "…" : ""}`;
};

/** The parameter, trimmed; null when missing or blank. */
const param = (params: URLSearchParams, key: string): string | null => {
  const value = params.get(key)?.trim();
  return value ? value : null;
};

/** Parameters a calculator link carries; the page removes them once applied. */
export const CALCULATOR_LINK_PARAMS = ["shard", "qty", "targets"] as const;

export interface CalculatorTarget<T> {
  shard: T;
  quantity: number;
}

export type CalculatorDeepLink<T> = ({ kind: "single" } & CalculatorTarget<T>) | { kind: "multi"; targets: CalculatorTarget<T>[] };

/**
 * `?targets=a:1,b:2` (Multi-Shard Mode; a missing or junk quantity is 1, a shard named twice adds up) wins over
 * `?shard=a&qty=n` (one target; quantity 1 when missing). Null when neither names a shard.
 */
export const parseCalculatorParams = <T extends ShardRef>(search: SearchInput, shards: readonly T[]): { link: CalculatorDeepLink<T> | null } & Unknown => {
  const params = toParams(search);
  const unknown: string[] = [];
  const targets = param(params, "targets");
  if (targets) {
    const quantities = new Map<T, number>();
    for (const item of targets.split(",")) {
      const colon = item.lastIndexOf(":");
      const name = (colon >= 0 ? item.slice(0, colon) : item).trim();
      if (!name) continue;
      const shard = resolveShardParam(name, shards);
      if (!shard) unknown.push(name);
      else quantities.set(shard, clampQuantity((quantities.get(shard) ?? 0) + parseLinkQuantity(colon >= 0 ? item.slice(colon + 1) : null)));
    }
    if (quantities.size > 0) return { link: { kind: "multi", targets: [...quantities].map(([shard, quantity]) => ({ shard, quantity })) }, unknown };
  }
  const name = param(params, "shard");
  if (name) {
    const shard = resolveShardParam(name, shards);
    if (shard) return { link: { kind: "single", shard, quantity: parseLinkQuantity(params.get("qty")) }, unknown };
    unknown.push(name);
  }
  return { link: null, unknown };
};

/** `?out=` ("how to make") wins over `?in=` ("what can I make"). */
export const parseRecipesParams = <T extends ShardRef>(
  search: SearchInput,
  shards: readonly T[],
): { selection: { side: RecipeSide; shard: T } | null } & Unknown => {
  const params = toParams(search);
  const unknown: string[] = [];
  for (const side of ["out", "in"] as const) {
    const name = param(params, side);
    if (!name) continue;
    const shard = resolveShardParam(name, shards);
    if (shard) return { selection: { side, shard }, unknown };
    unknown.push(name);
  }
  return { selection: null, unknown };
};

/** One shard parameter (Fusion Lines `?shard=`, the Shards page's legacy `?shard=`). */
const parseShard = <T extends ShardRef>(params: URLSearchParams, key: string, shards: readonly T[]): { shard: T | null } & Unknown => {
  const name = param(params, key);
  const shard = name ? resolveShardParam(name, shards) : null;
  // Without the list (still loading) nothing is known to be missing.
  return { shard, unknown: name && !shard && shards.length > 0 ? [name] : [] };
};

export const parseFusionLinesParams = <T extends ShardRef>(search: SearchInput, shards: readonly T[]): { shard: T | null } & Unknown =>
  parseShard(toParams(search), "shard", shards);

/** `?tab=` and `?view=` (null when missing or junk), `?shard=`, and `?book=1` (open the shard's order book). */
export const parseProfitsParams = <T extends ShardRef>(
  search: SearchInput,
  shards: readonly T[],
): { tab: ProfitTab | null; view: ProfitView | null; shard: T | null; book: boolean } & Unknown => {
  const params = toParams(search);
  const shard = parseShard(params, "shard", shards);
  return {
    tab: oneOf(param(params, "tab"), PROFIT_TABS),
    view: oneOf(param(params, "view"), PROFIT_VIEWS),
    ...shard,
    book: shard.shard !== null && param(params, "book") === "1",
  };
};

/**
 * `?q=` (as typed, cut to 100 characters), `?rarity=` and `?type=` (null = all; junk is ignored), and the legacy
 * `?shard=` (one shard; linked from the Profits order book with a display id, slugs work too).
 */
export const parseShardsParams = <T extends ShardRef>(
  search: SearchInput,
  shards: readonly T[] = [],
): { q: string; rarity: ShardRarity | null; type: ShardTypeFilter | null; shard: T | null } & Unknown => {
  const params = toParams(search);
  return {
    q: (params.get("q") ?? "").slice(0, MAX_QUERY_LENGTH),
    rarity: oneOf(param(params, "rarity"), SHARD_RARITIES),
    type: oneOf(param(params, "type"), SHARD_TYPES),
    ...parseShard(params, "shard", shards),
  };
};
