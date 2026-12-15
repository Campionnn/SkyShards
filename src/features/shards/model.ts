import { compareShardKeys, DEFAULT_FILTER_CONFIG, filterShards } from "../../utilities";
import type { PriceSource } from "../profile";
import type { DataSort } from "../../components/ui/dataTableRules";
import type { ShardWithDirectInfo } from "../../types/types";

// The Shards index (/shards, S6 build of the approved mockup; docs/revamp/shards-revamp.md, research/shards-revamp/mockup/NOTES.md):
// what the page edits, its filters, sorting, the rarity groups, the paging and the table's column widths. Pure (no React,
// no DOM): unit-tested in model.test.ts.

/** What the page edits: the Ironman base rates, or the Bazaar prices of one source. */
export type Mode = "rates" | "prices";
export type PriceKind = PriceSource;
/** What an override is of: the Ironman base rate, or the Bazaar price of one source. */
export type OverrideKind = "rate" | PriceKind;
export const OVERRIDE_KINDS: readonly OverrideKind[] = ["rate", "buyOrder", "instantBuy"];

export type Rarity = ShardWithDirectInfo["rarity"];
export const RARITIES: readonly Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];
export const RARITY_LABEL: Readonly<Record<Rarity, string>> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary" };
const RARITY_ORDER: Readonly<Record<Rarity, number>> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };

export type TypeFilter = "all" | "direct" | "fuse";
export const TYPE_FILTERS: readonly TypeFilter[] = ["all", "direct", "fuse"];
export const TYPE_LABEL: Readonly<Record<TypeFilter, string>> = { all: "All Types", direct: "Direct", fuse: "Fuse" };

export const PRICE_SOURCE_LABEL: Readonly<Record<PriceKind, string>> = { buyOrder: "Buy Order", instantBuy: "Instant Buy" };

/** Rows per page ("Show 50 more"). */
export const PAGE_SIZE = 50;

/** The override kind the page edits in `mode` with the price `source`. */
export const kindOf = (mode: Mode, source: PriceKind): OverrideKind => (mode === "rates" ? "rate" : source);

export const isRarity = (value: string | null | undefined): value is Rarity => (RARITIES as readonly string[]).includes(value ?? "");

// ─── Filtering ───

export interface Filters {
  query: string;
  rarity: Rarity | "all";
  type: TypeFilter;
  /** "Changed": the shards changed when it was turned on (frozen, so rows don't vanish while you edit them); null = off. */
  changed: ReadonlySet<string> | null;
  /** `?shard=`: just this one. */
  onlyId: string | null;
}

export const NO_FILTERS: Filters = { query: "", rarity: "all", type: "all", changed: null, onlyId: null };

/** The rows the filters leave, in the data's order (today's search: name, id, family, type, the attribute and its text). */
export const filterRows = (shards: readonly ShardWithDirectInfo[], filters: Filters): ShardWithDirectInfo[] => {
  if (filters.onlyId) return shards.filter((shard) => shard.id === filters.onlyId);
  const matching = filterShards<ShardWithDirectInfo>([...shards], {
    query: filters.query,
    rarity: filters.rarity,
    type: filters.type,
    searchConfig: DEFAULT_FILTER_CONFIG,
  });
  const changed = filters.changed;
  return changed ? matching.filter((shard) => changed.has(shard.id)) : matching;
};

/** Whether anything but `?shard=` narrows the list (the empty state names them; "Clear filters"). */
export const hasFilters = (filters: Filters) => filters.query.trim() !== "" || filters.rarity !== "all" || filters.type !== "all" || filters.changed !== null;

/** The filters in words for the empty state: ["“zzqx”", "Legendary", "Fuse", "Changed"]. */
export const filterWords = (filters: Filters): string[] => [
  ...(filters.query.trim() ? [`“${filters.query.trim()}”`] : []),
  ...(filters.rarity !== "all" ? [RARITY_LABEL[filters.rarity]] : []),
  ...(filters.type !== "all" ? [TYPE_LABEL[filters.type]] : []),
  ...(filters.changed ? ["Changed"] : []),
];

// ─── Sorting ───

/** The default sort: Rarity ascending (today's id order), with the rarity group heads. */
export const DEFAULT_SORT: DataSort = { column: "rarity", direction: "asc" };

/** The sortable columns, in table order (the phone sort menu offers each). */
export const SORT_COLUMNS = ["shard", "rarity", "family", "type", "direct", "number"] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];

export type SortValue = (shard: ShardWithDirectInfo) => number | string | null;

/** Each column's sort value but the number's (the page passes that one: your value, else the default / live one). */
export const BASE_SORT_VALUES: Readonly<Record<Exclude<SortColumn, "number">, SortValue>> = {
  shard: (shard) => shard.name,
  rarity: (shard) => RARITY_ORDER[shard.rarity],
  family: (shard) => shard.family,
  type: (shard) => shard.type,
  direct: (shard) => (shard.isDirect ? 0 : 1),
};

/**
 * A sorted copy: by `sort`'s value (null last in either direction: Fuse shards' "none", missing prices), ties by id —
 * today's order (rarity, then number). An unknown column keeps the id order.
 */
export const sortRows = (rows: readonly ShardWithDirectInfo[], sort: DataSort, values: Readonly<Record<string, SortValue>>): ShardWithDirectInfo[] => {
  const value = values[sort.column];
  const dir = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (!value) return compareShardKeys(a.id, b.id);
    const x = value(a);
    const y = value(b);
    if (x === null || y === null) return x === y ? compareShardKeys(a.id, b.id) : x === null ? 1 : -1;
    const by = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return by !== 0 ? by * dir : compareShardKeys(a.id, b.id);
  });
};

/** Sorted by rarity (with more than one shard): the rarity group heads, and no Rarity column (the head says it). */
export const isGrouped = (sort: DataSort, onlyId: string | null) => sort.column === "rarity" && onlyId === null;

/** The size of each rarity group among the rows (a head says "Common · 56", the whole group, not just the page). */
export const rarityCounts = (rows: readonly Pick<ShardWithDirectInfo, "rarity">[]): Record<Rarity, number> => {
  const counts: Record<Rarity, number> = { common: 0, uncommon: 0, rare: 0, epic: 0, legendary: 0 };
  for (const row of rows) counts[row.rarity]++;
  return counts;
};

/** Whether the row at `index` starts a rarity group (the first row, or a rarity change). */
export const startsGroup = (rows: readonly Pick<ShardWithDirectInfo, "rarity">[], index: number) =>
  index === 0 || rows[index - 1]?.rarity !== rows[index]?.rarity;

// ─── The count line ───

/**
 * One "Showing" (critique P2-5): the rows on the page of all of them ("Showing 50 of 325 shards"); filtered, the rows that
 * match ("Showing 8 of 325 shards"), and when those are paged, "Showing 50 of 238 matching shards".
 */
export const showingText = (shown: number, matching: number, total: number): string => {
  if (matching === total || shown === matching) return `Showing ${shown} of ${total} shards`;
  return `Showing ${shown} of ${matching} matching shards`;
};

// ─── Column widths ───

export interface ShardColumnWidths {
  /** The number column: slot + field + ↺. */
  number: number;
  direct: number;
  /** 0 = no Rarity column (sorted by rarity: the group heads say it). */
  rarity: number;
  /** 0 = no Type column (it is in the opened row). */
  type: number;
  family: number;
}

/** Shard keeps at least this many rem where it can (the name and the effect line under it). */
const SHARD_WANTED = 22;

/**
 * The table's fixed column widths in rem for a content column of `rem` (critique P1-2: nothing moves when an override,
 * a reason or an Undo appears; no sideways scroll). The number column is 15.5 rem (rates) / 17.5 rem (prices) below
 * 58 rem, 21 / 23 rem above (its slot one line there); Direct/Fuse 7.5; Rarity 6 unless grouped; Family 7 rem, 11 rem
 * from 60 rem (two lines, without the word "Family"); Type 7 only when Shard still keeps 22 rem (1920). Shard takes the rest.
 */
export const columnWidths = (rem: number, prices: boolean, grouped: boolean): ShardColumnWidths => {
  const wide = rem >= 58;
  const number = prices ? (wide ? 23 : 17.5) : wide ? 21 : 15.5;
  const direct = 7.5;
  const rarity = grouped ? 0 : 6;
  const room = rem - 0.5 - number - direct - rarity;
  const familyWanted = rem >= 60 ? 11 : 7;
  const type = room - familyWanted - 7 >= SHARD_WANTED ? 7 : 0;
  const family = Math.max(7, Math.min(familyWanted, room - type - SHARD_WANTED));
  return { number, direct, rarity, type, family };
};

/** A Family cell's text: the name without the word "Family" (the column says it; the opened row has it whole). */
export const familyShort = (family: string) => family.replace(/ Family$/, "");
