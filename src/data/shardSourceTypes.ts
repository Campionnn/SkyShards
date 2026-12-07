/**
 * How a shard is obtained. The rate model decides which of these Hunting Fortune and
 * the other hunting stats apply to (`HUNTING_FORTUNE_METHODS` in services/rateModel.ts).
 *
 * - `critter`: a mob you hunt where it lives ("Hunted in …"), a critter spawned by a
 *   Tree Gift, or one attracted by lathering Honeycomb on a tree.
 * - `floor_drop`: Moonglade / Torrhus floor drops.
 * - `safari`: Critter Safari capsules, its floor drops, Hide and Seek.
 * - `fishing`: treasure catches (Wooden Bait); `star_bait`: Shinyfish (Moltenfish).
 * - `tree_gift_item`: a shard item inside a Tree Gift (Chameleon, Hummingbird).
 * - `boss`: a boss or mob drop that isn't a slayer (Arachne, Beeheemoth, End dragons, End Stone Protectors).
 */
export type AcquisitionMethod =
  | "black_hole"
  | "lasso"
  | "net"
  | "trap"
  | "charm"
  | "critter"
  | "floor_drop"
  | "safari"
  | "fishing"
  | "star_bait"
  | "tree_gift_item"
  | "honeyhive"
  | "kuudra"
  | "dungeon"
  | "slayer"
  | "boss"
  | "shop"
  | "collection"
  | "crafted"
  | "crop_analyzer"
  | "beacon"
  | "atominizer"
  | "fusion";

/** The correction classes of the fortune audit (research/revamp-audit/import-and-fortune.md §C.4). */
export const CORRECTION_CLASSES = {
  C1: "Not hunted (shop, collection, dungeon, slayer, boss, crafted, Kuudra…): no Hunting Fortune in game, but it gets it today.",
  C2: "Critter Safari: only Safari Hunting Fortune applies (belt, Hotspot, Eagle pets), no karma; it gets full Hunting Fortune today.",
  C3: "Caught with a Pocket Black Hole but not on the old black-hole list: no King Cobra today.",
  C4: "On the old black-hole list but not caught with a Pocket Black Hole any more: King Cobra (and Python) today.",
  C5: "Id swap: a renumbering moved the shard's old treatment to another shard.",
  C6: "Dead id in an old hand list.",
  C7: "Honeyhive shards lost Hunting Fortune on 2026-08-24.",
  C8: "Wooden Bait list: a shard on it that isn't a bait catch, or a bait catch missing from it.",
  C9: "Python as a flat rate factor (it shortens the capture animation only).",
  C10: "Tool, category and bestiary Hunting Fortune not modelled.",
  C11: "Frog pet ×1.1 (perk removed 2026-08-11).",
  C12: "Hunting Fortune tooltip shows karma +26/+13 (the engine's +20/+10 is right).",
} as const;

export type CorrectionClass = keyof typeof CORRECTION_CLASSES;

/** Shards fished with Wooden Bait. */
export interface WoodenBait {
  kind: "wooden";
  /** Share of the rate kept when the player doesn't use Wooden Bait ("No Wooden Bait"). */
  withoutFactor: number;
  /** Forest Essence the bait costs per shard (the Materials Needed estimate). */
  forestEssence?: number;
}

/**
 * What limits a black-hole farm, and so how much Python (Hunter's Pressure) helps: Python speeds
 * up the Pocket Black Hole's capture animation, so it only adds shards where the black hole is the
 * bottleneck (owner decision D6 follow-up, 2026-12-06; per-shard evidence in
 * research/fortune/python-review.md).
 *
 * - `black_hole`: weakened mobs come faster than one black hole captures them (Glacite Walker,
 *   Ghost): full Python.
 * - `both`: Python helps until the mobs run out, up to `PYTHON_MIXED_CAP` (services/rateModel.ts).
 * - `mob_supply`: limited by how many mobs you can bring near it (sea creatures, slayer minibosses,
 *   events, critters, fixed totems): no Python.
 */
export type BlackHoleLimit = "black_hole" | "both" | "mob_supply";

/**
 * Research that disagrees with the seeded treatment: the input for owner decision D6 and
 * the correction commits (revamp PLAN P3.3). The rate model never reads it.
 */
export interface SourceReview {
  fix: CorrectionClass;
  /** The method(s) the research believes the rates.json number is for; several = the owner picks. */
  proposed?: readonly AcquisitionMethod[];
  /** What this shard adds to the class's description. */
  note?: string;
}

export interface ShardSource {
  /**
   * The method the base rate in rates.json was measured with: the modifiers that apply
   * follow from it. Seeded (2026-12) to reproduce the old hand lists exactly, so where
   * the research disagrees `review` says so.
   */
  rateMethod: AcquisitionMethod;
  /** Other ways the lore lists (fusion left out); informational today, alternative rates later. */
  alsoFrom?: readonly AcquisitionMethod[];
  /** What limits the farm (how much Python applies): on every black-hole rate and only there (shardSources.test.ts). */
  limitedBy?: BlackHoleLimit;
  bait?: WoodenBait;
  /** Charming the mob always drops the shard (no Charm Chance scaling; phase 2). */
  charmGuaranteed?: boolean;
  review?: SourceReview;
}
