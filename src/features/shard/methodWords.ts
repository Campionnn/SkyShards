import type { AcquisitionMethod } from "../../data/shardSourceTypes";

// How a shard is obtained, in words. Its own small module so pages that only need the words (the Calculator's Materials
// Needed) don't load the shard sheet's view model (`model.ts` re-exports it).

/** How a base rate was measured, in words (`SHARD_SOURCES` rateMethod / alsoFrom). */
export const METHOD_WORDS: Readonly<Record<AcquisitionMethod, string>> = {
  black_hole: "Pocket Black Hole",
  lasso: "Lasso",
  net: "Fishing Net",
  trap: "Hunting Traps",
  charm: "Charm",
  critter: "Hunting where it lives",
  floor_drop: "Floor drops",
  safari: "Critter Safari",
  fishing: "Fishing with Wooden Bait",
  star_bait: "Star Bait",
  tree_gift_item: "Tree Gifts",
  honeyhive: "Honeyhives",
  kuudra: "Kuudra runs",
  dungeon: "Dungeons",
  slayer: "Slayer bosses",
  boss: "Boss drops",
  shop: "Shop",
  collection: "Collection reward",
  crafted: "Crafting",
  crop_analyzer: "Crop Analyzer",
  beacon: "Moonglade Beacon",
  atominizer: "Atominizer",
  fusion: "Fusion",
};
