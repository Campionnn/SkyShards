import type { AcquisitionMethod } from "./shardSourceTypes";

/**
 * Reads the in-game "How to Hunt" lore (`how_to_hunt` in src/desc.json, written by
 * SkyShards-Exporter) into acquisition methods. Used by the shard-source tests (a rate
 * method must still appear in its shard's lore, so renumbered or changed shards fail
 * CI) and by scripts/generate-shard-sources.ts to draft entries for new shards.
 */

/** The parts of a desc.json record this reads. */
export interface HowToHuntRecord {
  how_to_hunt?: readonly (readonly { t?: string }[])[];
}

/** One parsed lore line: its text and the methods it can mean (several when the text is ambiguous). */
export interface HowToHuntLine {
  text: string;
  methods: readonly AcquisitionMethod[];
}

export interface HowToHunt {
  lines: HowToHuntLine[];
  /** Every method any line can mean. */
  methods: ReadonlySet<AcquisitionMethod>;
  /** A "Charm …" line says "(Guaranteed Drop)". */
  charmGuaranteed: boolean;
  /** Lines no rule recognises: a new kind of source the rules (and the table) need to learn. */
  unrecognised: string[];
}

/**
 * First matching rule wins, so the specific ones come before the general ones
 * ("Obtained from Kuudra" before "Obtained from <boss>", Safari floor drops before
 * floor drops). "Found in … Tree Gifts" is either a spawned critter you hunt
 * (Firefox, Puck…) or a shard item in the gift (Chameleon, Hummingbird); the text
 * doesn't say which.
 */
const RULES: readonly [RegExp, readonly AcquisitionMethod[]][] = [
  [/^Fusing /, ["fusion"]],
  [/Pocket Black Hole/, ["black_hole"]],
  [/^Charm /, ["charm"]],
  [/Hunting Traps/, ["trap"]],
  [/Fishing Net/, ["net"]],
  [/Lasso/, ["lasso"]],
  [/Critter Safari|Hide and Seek/, ["safari"]],
  [/^Floor Drop in /, ["floor_drop"]],
  [/Tree Gifts/, ["critter", "tree_gift_item"]],
  [/^Lather Honeycomb/, ["critter"]],
  [/^Hunted in |^Obtained from Pandas/, ["critter"]],
  [/Honeyhives/, ["honeyhive"]],
  [/^Caught by Fishing/, ["fishing"]],
  [/Star Bait/, ["star_bait"]],
  [/Kuudra/, ["kuudra"]],
  [/Catacombs Floor/, ["dungeon"]],
  [/Slayer Bosses|Revenant Horror|Broodfather|Inferno Demonlord|Sven Packmaster/, ["slayer"]],
  [/^Dropped by |^Obtained from /, ["boss"]],
  [/^Purchased /, ["shop"]],
  [/^Unlocked from .*Collection/, ["collection"]],
  [/Moonglade Beacon/, ["beacon"]],
  [/Atominizer/, ["atominizer"]],
  [/^Crafted using /, ["crafted"]],
  [/Crop Analyzer/, ["crop_analyzer"]],
];

/** The lore lines as plain text, without the leading "- ". */
export const howToHuntLines = (record: HowToHuntRecord | undefined): string[] =>
  (record?.how_to_hunt ?? []).map((line) =>
    line
      .map((segment) => segment.t ?? "")
      .join("")
      .replace(/^\s*-\s*/, "")
      .trim(),
  );

export const parseHowToHunt = (record: HowToHuntRecord | undefined): HowToHunt => {
  const lines: HowToHuntLine[] = [];
  const methods = new Set<AcquisitionMethod>();
  const unrecognised: string[] = [];
  let charmGuaranteed = false;

  for (const text of howToHuntLines(record)) {
    if (!text) continue;
    const rule = RULES.find(([pattern]) => pattern.test(text));
    if (!rule) {
      unrecognised.push(text);
      continue;
    }
    lines.push({ text, methods: rule[1] });
    for (const method of rule[1]) methods.add(method);
    if (rule[1].includes("charm") && /Guaranteed/.test(text)) charmGuaranteed = true;
  }

  return { lines, methods, charmGuaranteed, unrecognised };
};
