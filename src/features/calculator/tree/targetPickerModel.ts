import type { InventoryRecipeTree, Shard } from "../../../types/types";
import { compareShardKeys } from "../../../utilities/shardKeys";
import type { AnyResult } from "../outcome";
import type { Target } from "../targets";
import { partsOf } from "./rows";

// The Fusion Tree's target picker (S4 follow-up, owner 2026-12-09: "difficult to understand what is happening when many
// shards are selected"): from 5 targets one picker replaces the tabs — the old "View Fusion Tree" selector, with search
// and Sort. Targets whose tree is one farmed (bought) row are one group, placed by its total in the time / cost sorts and
// last otherwise. Pure: the picker, its ‹ › steps, All targets and the tree state read their order from here.

/** From this many targets the picker replaces the tabs (2–4 tabs fit the column). */
export const PICKER_MIN_TARGETS = 5;

export type TargetSort = "longest" | "shortest" | "name" | "rarity";
export const TARGET_SORTS: readonly TargetSort[] = ["longest", "shortest", "name", "rarity"];

/** The Sort menu's words: the old selector's ("Shortest Time", "Alphabetically", "Rarity"), in coins on Normal. */
export const sortLabel = (sort: TargetSort, ironManView: boolean): string => {
  switch (sort) {
    case "longest":
      return ironManView ? "Longest Time" : "Highest Cost";
    case "shortest":
      return ironManView ? "Shortest Time" : "Lowest Cost";
    case "name":
      return "Alphabetically";
    case "rarity":
      return "Rarity";
  }
};

/** "Farmed directly (17)" (Normal: "Bought directly (17)"). */
export const directGroupLabel = (count: number, ironManView: boolean): string =>
  `${ironManView ? "Farmed" : "Bought"} directly (${count.toLocaleString("en-US")})`;

export interface TargetEntry {
  shard: string;
  name: string;
  /** Family and type: the search matches them too, as the old selector did. */
  family: string;
  type: string;
  rarity: Shard["rarity"];
  /** How many were asked for. */
  quantity: number;
  /** Its own total: hours (Ironman) or coins (Normal). */
  cost: number;
  crafts: number;
  /** Its tree is one farmed (bought) row, no fusion: grouped at the end. */
  direct: boolean;
  tree: InventoryRecipeTree | null;
  /** Shards its tree yields, floored (its root row's quantity). */
  produced: number;
}

export interface TargetList {
  /** Targets made by fusions, sorted. */
  fused: TargetEntry[];
  /** Targets farmed (bought) directly, sorted the same way: one group. */
  direct: TargetEntry[];
  /** The direct group's total. */
  directCost: number;
  /**
   * Where the group sits among the fused targets (before `fused[groupAt]`): by its total in the time / cost sorts, so the
   * biggest time is never last (owner, 2026-12-09); at the end with Alphabetically / Rarity.
   */
  groupAt: number;
  /** ‹ › order: the fused targets with the direct ones at the group's place. */
  order: string[];
  byShard: ReadonlyMap<string, TargetEntry>;
  /** Number of targets. */
  count: number;
}

/** A tree with no fusion that farms (buys) something: one Direct / Bazaar row, maybe partly from the inventory. */
export const isDirectTree = (tree: InventoryRecipeTree | null): boolean => {
  if (!tree) return false;
  const parts = partsOf(tree);
  return parts.some((part) => part.method === "direct") && parts.every((part) => part.method === "direct" || part.method === "inventory");
};

/** Each target with its own numbers, in list order (targets without a result are left out). */
export const targetEntries = (
  own: ReadonlyMap<string, AnyResult>,
  targets: readonly Target[],
  shardOf: (id: string) => Pick<Shard, "name" | "family" | "type" | "rarity"> | undefined,
): TargetEntry[] =>
  targets.flatMap((target) => {
    const result = own.get(target.shard);
    if (!result) return [];
    const shard = shardOf(target.shard);
    return [
      {
        shard: target.shard,
        name: shard?.name ?? target.shard,
        family: shard?.family ?? "",
        type: shard?.type ?? "",
        rarity: shard?.rarity ?? "common",
        quantity: target.quantity,
        cost: result.totalTime,
        crafts: result.craftsNeeded,
        direct: isDirectTree(result.tree),
        tree: result.tree,
        produced: Math.floor(result.totalShardsProduced),
      },
    ];
  });

const RARITY_RANK: Record<Shard["rarity"], number> = { legendary: 0, epic: 1, rare: 2, uncommon: 3, common: 4 };

/** NaN-safe (two Infinity costs: a shard the Bazaar doesn't list) number order. */
const compare = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
const byName = (a: TargetEntry, b: TargetEntry) => a.name.localeCompare(b.name) || a.shard.localeCompare(b.shard);

const ORDER: Record<TargetSort, (a: TargetEntry, b: TargetEntry) => number> = {
  longest: (a, b) => compare(b.cost, a.cost) || byName(a, b),
  shortest: (a, b) => compare(a.cost, b.cost) || byName(a, b),
  name: byName,
  // Legendary first; within a rarity the game's shard order (C1, C2, …).
  rarity: (a, b) => RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity] || compareShardKeys(a.shard, b.shard),
};

export const sortEntries = (entries: readonly TargetEntry[], sort: TargetSort): TargetEntry[] => [...entries].sort(ORDER[sort]);

/** Where the farmed-directly group goes among the sorted fused targets: by its total in the time / cost sorts, else last. */
const groupIndex = (fused: readonly TargetEntry[], directCost: number, sort: TargetSort): number => {
  const at =
    sort === "longest"
      ? fused.findIndex((entry) => compare(entry.cost, directCost) < 0)
      : sort === "shortest"
        ? fused.findIndex((entry) => compare(entry.cost, directCost) > 0)
        : -1;
  return at < 0 ? fused.length : at;
};

/** Every target in the list's order: the fused ones with the farmed-directly group at its place. */
export const orderedEntries = (list: Pick<TargetList, "fused" | "direct" | "groupAt">): TargetEntry[] => [
  ...list.fused.slice(0, list.groupAt),
  ...list.direct,
  ...list.fused.slice(list.groupAt),
];

/** The picker's list: fused targets sorted, the farmed-directly group placed by its total (time / cost sorts) or last, and the ‹ › order. */
export const targetListOf = (entries: readonly TargetEntry[], sort: TargetSort): TargetList => {
  const sorted = sortEntries(entries, sort);
  const fused = sorted.filter((entry) => !entry.direct);
  const direct = sorted.filter((entry) => entry.direct);
  const directCost = direct.reduce((sum, entry) => sum + entry.cost, 0);
  const groupAt = direct.length > 0 ? groupIndex(fused, directCost, sort) : fused.length;
  return {
    fused,
    direct,
    directCost,
    groupAt,
    order: orderedEntries({ fused, direct, groupAt }).map((entry) => entry.shard),
    byShard: new Map(sorted.map((entry) => [entry.shard, entry])),
    count: sorted.length,
  };
};

/** The tab ‹ (by −1) or › (by 1) goes to, or null at that end. */
export const stepTab = (list: TargetList, tab: string | null, by: -1 | 1): string | null => {
  const at = tab === null ? -1 : list.order.indexOf(tab);
  if (at < 0) return null;
  return list.order[at + by] ?? null;
};

/** "3 of 44": the shown target's place in the sorted list ("44 targets" when it isn't one of them). */
export const positionText = (list: TargetList, tab: string | null): string => {
  const at = tab === null ? -1 : list.order.indexOf(tab);
  const count = list.count.toLocaleString("en-US");
  return at >= 0 ? `${(at + 1).toLocaleString("en-US")} of ${count}` : `${count} targets`;
};

/** The search: a name, family or type containing the query (case-insensitive), like the old selector. */
export const matchesTarget = (entry: TargetEntry, query: string): boolean => {
  const q = query.trim().toLowerCase();
  return q === "" || entry.name.toLowerCase().includes(q) || entry.family.toLowerCase().includes(q) || entry.type.toLowerCase().includes(q);
};

/** The list filtered by the search, the group kept at its place (`groupAt`: before `fused[groupAt]` of the filtered list). */
export const searchTargets = (list: TargetList, query: string): { fused: TargetEntry[]; direct: TargetEntry[]; groupAt: number } => {
  const before = list.fused.slice(0, list.groupAt).filter((entry) => matchesTarget(entry, query));
  const after = list.fused.slice(list.groupAt).filter((entry) => matchesTarget(entry, query));
  return { fused: [...before, ...after], direct: list.direct.filter((entry) => matchesTarget(entry, query)), groupAt: before.length };
};
