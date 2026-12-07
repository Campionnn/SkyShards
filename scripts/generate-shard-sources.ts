/**
 * Drafts src/data/shardSources.ts, the shard-source table the rate model reads
 * (revamp PLAN P3.3, research/revamp-audit/import-and-fortune.md §D).
 *
 *   pnpm tsx scripts/generate-shard-sources.ts          report: rated shards without an entry
 *                                                       (with a drafted entry to paste), lore lines
 *                                                       no rule knows, entries the lore contradicts
 *   pnpm tsx scripts/generate-shard-sources.ts --seed   rewrite the table from the 2026-12 seed
 *                                                       (refuses to overwrite a non-empty table
 *                                                       without --force)
 *
 * The committed table is the reviewed source of truth; this only drafts. The seed
 * reproduces the hand lists the table replaced (frozen below as they were at 47b23b0),
 * so routing the rates through the table changed no number, and records where the
 * in-game "How to Hunt" lore (src/desc.json) disagrees in `review` (input for owner
 * decision D6 and the correction commits).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseHowToHunt, type HowToHuntRecord } from "../src/data/howToHunt";
import type { AcquisitionMethod, BlackHoleLimit, CorrectionClass, ShardSource, SourceReview } from "../src/data/shardSourceTypes";
import { SHARD_SOURCES } from "../src/data/shardSources";
import { HUNTING_FORTUNE_METHODS } from "../src/services/rateModel";
import { compareShardKeys } from "../src/utilities/shardKeys";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), "utf8")) as T;
const outPath = join(root, "src", "data", "shardSources.ts");

interface FusionShard {
  name: string;
  rarity: string;
  internal_id: string;
}

const fusionShards = readJson<{ shards: Record<string, FusionShard> }>("public/fusion-data.json").shards;
const rates = readJson<Record<string, number>>("public/rates.json");
const descriptions = readJson<Record<string, HowToHuntRecord>>("src/desc.json");

/* The hand lists of src/constants/shards.ts at 47b23b0, keyed by display id (the seed). */
const LEGACY_NO_FORTUNE = new Set(["C19", "U4", "U16", "U28", "R24", "R25", "R27", "R60", "R64", "L4", "L15", "L30", "L33", "L48", "L51"]);
const LEGACY_WOODEN_BAIT = new Set(["R29", "L23", "R59", "R23", "R49"]);
/** true: also Python. */
const LEGACY_BLACK_HOLE: Record<string, boolean> = {
  ...Object.fromEntries(["L47", "L27", "L26", "L17", "E29", "E20", "E17", "E14", "R56", "R49", "R42", "R38", "R21", "R18"].map((id) => [id, false])),
  ...Object.fromEntries(["U30", "U29", "U27", "C27", "C20", "C14", "C8"].map((id) => [id, false])),
  ...Object.fromEntries(["E33", "E18", "R39", "R36", "R31", "R6", "U38", "U36", "U33", "U32", "U18", "U15", "U12"].map((id) => [id, true])),
  ...Object.fromEntries(["C36", "C33", "C30", "C21", "C15", "C12", "C9"].map((id) => [id, true])),
};
/** Kept without bait: Shinyfish 10%, the rest 5% (shardData.ts at 47b23b0). */
const LEGACY_WITHOUT_BAIT: Record<string, number> = { L23: 0.1 };
/** Forest Essence per shard in the Materials Needed estimate (MaterialsNeeded.tsx at 47b23b0, by name). */
const LEGACY_FOREST_ESSENCE: Record<string, number> = { shinyfish: 350, "inferno koi": 1024, "abyssal lanternfish": 1024, silentdepth: 1024 };

/** Tree-Gift shard items (the wiki's "direct shard items"); other Tree-Gift shards are spawned critters. */
const TREE_GIFT_ITEMS = new Set(["SHARD_CHAMELEON", "SHARD_HUMMINGBIRD"]);
/** Wooden Bait catches per the Wooden Bait wiki page that the old list missed (audit C8). */
const WOODEN_BAIT_PER_WIKI = new Set(["SHARD_PIRANHA", "SHARD_STINGRAY"]);

/** What a shard adds to its correction class (CORRECTION_CLASSES); history from git and old fusion-data. */
const NOTES: Record<string, Partial<SourceReview>> = {
  SHARD_SCARF: { note: "Dungeon drop. Taken off Hunting Fortune as L51 (4fc6c3c), then renumbered; the list kept the dead id (C6)." },
  SHARD_THORN: { note: "Dungeon drop. Taken off Hunting Fortune as L48 (4fc6c3c), then renumbered; the list kept the dead id (C6)." },
  SHARD_DUMPSTER_DIVER: {
    note: "C8 was Night Squid (SHARD_NIGHT_SQUID, now C32 Inkling) when it went on the black-hole list (9c1648a): the entry belongs to Inkling.",
  },
  SHARD_NIGHT_SQUID: {
    proposed: ["black_hole"],
    note: "Was C8 on the black-hole list (9c1648a); renumbering moved the entry to Dumpster Diver (C4). Id drift, so certain.",
  },
  SHARD_TITANOBOA: { note: "Same shard as when it was listed (9c1648a): the game changed, its lore lists no Pocket Black Hole." },
  SHARD_THYST: { note: "Same shard as when it was listed (9c1648a): the game changed. Gets King Cobra and Python today." },
  SHARD_HIVETHIEF: { note: "R64 was Hummingbird (SHARD_HUMMINGBIRD) when it went on the no-fortune list (9c1648a); Hivethief is a lasso critter." },
  SHARD_HUMMINGBIRD: { note: "Took over from Hivethief: the no-fortune entry was meant for it (was R64). Tree-Gift shard item, probably no Hunting Fortune." },
  SHARD_QUEEN_BEE: { note: "Honeyhives or Honeycomb Collection: neither gets Hunting Fortune." },
  SHARD_HONEYBUZZ: { note: "No Hunting Fortune if the rate is the Honeyhive one." },
  SHARD_EEL: {
    proposed: ["shop", "fishing"],
    note: "0.29/h matches Kiara's shop rates (Crocodile 0.29): shop, no Hunting Fortune. If it is the fishing rate, it is a Wooden Bait catch (C8).",
  },
  SHARD_DREADWING: { note: "Not caught with Wooden Bait (Wooden Bait page), yet No Wooden Bait cuts it to 5%: drop `bait`." },
  SHARD_PIRANHA: { note: "A Wooden Bait catch (Moonglade) missing from the bait list: No Wooden Bait should cut it if the rate is the fishing one." },
  SHARD_STINGRAY: { note: "A Wooden Bait catch (Torrhus) missing from the bait list: No Wooden Bait should cut it if the rate is the fishing one." },
};

const KUUDRA_NOTE = "Also a Kuudra drop (no Hunting Fortune) if that is the rate.";

const isHunting = (method: AcquisitionMethod) => HUNTING_FORTUNE_METHODS.has(method);

/** The lore's methods in order, one per line, fusion left out; ambiguous Tree-Gift lines resolved. */
const loreMethods = (id: string, internalId: string): AcquisitionMethod[] => {
  const methods: AcquisitionMethod[] = [];
  for (const line of parseHowToHunt(descriptions[id]).lines) {
    const method = line.methods.length === 1 ? line.methods[0] : TREE_GIFT_ITEMS.has(internalId) ? "tree_gift_item" : "critter";
    if (method !== "fusion" && !methods.includes(method)) methods.push(method);
  }
  return methods;
};

const review = (internalId: string, fix: CorrectionClass, proposed: AcquisitionMethod[] | undefined, note?: string): SourceReview => ({
  fix,
  ...(proposed ? { proposed } : {}),
  ...(note ? { note } : {}),
  ...NOTES[internalId],
});

/** The 2026-12 seed: today's treatment of the shard (old hand lists), the lore's disagreement in `review`. */
const seedEntry = (id: string): ShardSource | undefined => {
  const shard = fusionShards[id];
  const internalId = shard.internal_id;
  const rate = rates[id] ?? 0;
  const methods = loreMethods(id, internalId);
  const lore = parseHowToHunt(descriptions[id]);
  const legacy = LEGACY_NO_FORTUNE.has(id) ? "noFortune" : id in LEGACY_BLACK_HOLE ? "blackHole" : "fortune";
  const wooden = LEGACY_WOODEN_BAIT.has(id);

  // No base rate and the default treatment: a custom rate counts as hunted. No entry needed.
  if (rate <= 0 && legacy === "fortune" && !wooden) return undefined;

  const hunting = methods.filter((method) => isHunting(method) && method !== "black_hole");
  const notHunting = methods.filter((method) => !isHunting(method));
  let rateMethod: AcquisitionMethod;
  let limitedBy: BlackHoleLimit | undefined;
  let sourceReview: SourceReview | undefined;

  if (legacy === "noFortune") {
    if (notHunting.length > 0) {
      rateMethod = notHunting[0];
    } else {
      rateMethod = "tree_gift_item";
      sourceReview = review(internalId, "C5", methods);
    }
  } else if (legacy === "blackHole") {
    rateMethod = "black_hole";
    // The old list's Python flag: full Python or none (the "both" class came with the D6 follow-up, 2026-12-06).
    limitedBy = LEGACY_BLACK_HOLE[id] ? "black_hole" : "mob_supply";
    if (!methods.includes("black_hole")) sourceReview = review(internalId, "C4", methods);
  } else if (wooden) {
    rateMethod = methods.includes("star_bait") ? "star_bait" : "fishing";
  } else if (methods.includes("black_hole")) {
    // Only black hole (the Tikis): `critter` stands in for "hunted, no King Cobra".
    rateMethod = hunting[0] ?? "critter";
    sourceReview = review(internalId, "C3", methods, methods.includes("kuudra") ? KUUDRA_NOTE : undefined);
  } else if (notHunting.length > 0 && hunting.length > 0) {
    rateMethod = hunting[0];
    sourceReview = review(internalId, notHunting.includes("honeyhive") ? "C7" : "C1", methods, notHunting.includes("kuudra") ? KUUDRA_NOTE : undefined);
  } else if (notHunting.length > 0) {
    // Not hunted at all, yet the old lists gave it Hunting Fortune: `critter` stands in for that.
    rateMethod = "critter";
    const fix: CorrectionClass = notHunting.includes("safari")
      ? "C2"
      : notHunting.includes("honeyhive")
        ? "C7"
        : notHunting.includes("tree_gift_item")
          ? "C5"
          : "C1";
    sourceReview = review(internalId, fix, methods);
  } else if (hunting.length > 0) {
    rateMethod = hunting[0];
  } else {
    throw new Error(`${id} ${shard.name}: no method in its lore (${JSON.stringify(lore.unrecognised)})`);
  }

  let bait: ShardSource["bait"];
  if (wooden) {
    const forestEssence = LEGACY_FOREST_ESSENCE[shard.name.toLowerCase()];
    bait = { kind: "wooden", withoutFactor: LEGACY_WITHOUT_BAIT[id] ?? 0.05, ...(forestEssence !== undefined ? { forestEssence } : {}) };
    if (rateMethod !== "fishing" && rateMethod !== "star_bait") sourceReview = review(internalId, "C8", undefined);
  } else if (WOODEN_BAIT_PER_WIKI.has(internalId) && !sourceReview) {
    sourceReview = review(internalId, "C8", methods);
  }

  const alsoFrom = methods.filter((method) => method !== rateMethod);
  return {
    rateMethod,
    ...(alsoFrom.length > 0 ? { alsoFrom } : {}),
    ...(limitedBy ? { limitedBy } : {}),
    ...(bait ? { bait } : {}),
    ...(lore.charmGuaranteed ? { charmGuaranteed: true } : {}),
    ...(sourceReview ? { review: sourceReview } : {}),
  };
};

/** A first guess for a shard the table doesn't know yet: its first non-fusion lore method. */
const draftEntry = (id: string): ShardSource => {
  const shard = fusionShards[id];
  const methods = loreMethods(id, shard.internal_id);
  const lore = parseHowToHunt(descriptions[id]);
  if (methods.length === 0) throw new Error(`${id} ${shard.name}: no method in its lore`);
  // A black-hole draft gets no Python until someone checks what limits the farm.
  const blackHole = methods[0] === "black_hole";
  return {
    rateMethod: methods[0],
    ...(methods.length > 1 ? { alsoFrom: methods.slice(1) } : {}),
    ...(blackHole ? { limitedBy: "mob_supply" as const } : {}),
    ...(lore.charmGuaranteed ? { charmGuaranteed: true } : {}),
    ...(blackHole
      ? {
          review: {
            fix: "C9" as const,
            note: "Drafted as mob_supply (no Python): classify limitedBy (research/fortune/python-review.md), then drop this review.",
          },
        }
      : {}),
  };
};

const literal = (value: unknown): string => JSON.stringify(value).replace(/"([a-zA-Z_][a-zA-Z0-9_]*)":/g, "$1: ");

const ids = Object.keys(fusionShards).sort(compareShardKeys);
/** A name comment where the internal id doesn't spell the name (SHARD_PEST is Field Mouse). */
const nameComment = (shard: FusionShard): string =>
  shard.internal_id === `SHARD_${shard.name.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}` ? "" : `  // ${shard.name}\n`;

const renderTable = (entries: [id: string, source: ShardSource][]): string => `import type { ShardSource } from "./shardSourceTypes";

export type * from "./shardSourceTypes";

/**
 * How every shard with a base rate is obtained, keyed by Hypixel internal id (display ids
 * get renumbered by game updates; internal ids don't). The rate model (services/rateModel.ts)
 * reads \`rateMethod\` and the facts; \`review\` is research it never reads.
 *
 * Seeded on 2026-12-05 by scripts/generate-shard-sources.ts to reproduce the hand lists it
 * replaced (NO_FORTUNE_SHARDS, BLACK_HOLE_SHARD, WOODEN_BAIT_SHARDS): a \`rateMethod\` that
 * contradicts the shard's How to Hunt lore is today's treatment, and its \`review\` names the
 * correction class and the method(s) the lore and the fortune audit propose (owner decision
 * D6). The old lists' dead ids (C6: E29, L48, L51) matched no shard and have no entry.
 *
 * Every black-hole rate says what limits the farm (\`limitedBy\`: how much Python applies; owner
 * decision D6 follow-up 2026-12-06, evidence per shard in research/fortune/python-review.md).
 *
 * Shards without a base rate (fusion only) need no entry; a custom rate on one counts as
 * hunted. src/data/shardSources.test.ts fails when a shard with a base rate has no entry, so
 * new or renumbered shards from the Parser must be classified here (the script drafts them).
 */
export const SHARD_SOURCES: Readonly<Record<string, ShardSource>> = {
${entries.map(([id, source]) => `${nameComment(fusionShards[id])}  ${fusionShards[id].internal_id}: ${literal(source)},`).join("\n")}
};
`;

const args = new Set(process.argv.slice(2));

if (args.has("--seed")) {
  if (Object.keys(SHARD_SOURCES).length > 0 && !args.has("--force")) {
    throw new Error("src/data/shardSources.ts is not empty: it is the reviewed source of truth. Pass --force to reseed it anyway.");
  }
  const entries = ids.flatMap((id): [string, ShardSource][] => {
    const source = seedEntry(id);
    return source ? [[id, source]] : [];
  });
  writeFileSync(outPath, renderTable(entries));
  const byClass: Record<string, number> = {};
  for (const [, source] of entries) if (source.review) byClass[source.review.fix] = (byClass[source.review.fix] ?? 0) + 1;
  console.log(`Wrote ${entries.length} entries to ${outPath}; reviews by class:`, byClass);
  console.log("Now run: pnpm exec prettier --write src/data/shardSources.ts");
} else {
  const known = new Set(Object.keys(fusionShards).map((id) => fusionShards[id].internal_id));
  const missing = ids.filter((id) => (rates[id] ?? 0) > 0 && !SHARD_SOURCES[fusionShards[id].internal_id]);
  const orphans = Object.keys(SHARD_SOURCES).filter((internalId) => !known.has(internalId));
  const unrecognised = ids.flatMap((id) => parseHowToHunt(descriptions[id]).unrecognised.map((line) => `${id} ${fusionShards[id].name}: ${line}`));
  const contradicted = ids.filter((id) => {
    const source = SHARD_SOURCES[fusionShards[id].internal_id];
    return source && !parseHowToHunt(descriptions[id]).methods.has(source.rateMethod);
  });

  console.log(`${missing.length} shard(s) with a base rate and no entry${missing.length ? " (drafts to review and paste):" : "."}`);
  for (const id of missing) console.log(`  ${fusionShards[id].internal_id}: ${literal(draftEntry(id))}, // ${id} ${fusionShards[id].name}`);
  console.log(`${orphans.length} entr(y/ies) for unknown internal ids${orphans.length ? `: ${orphans.join(", ")}` : "."}`);
  console.log(`${unrecognised.length} lore line(s) no rule recognises${unrecognised.length ? ":" : "."}`);
  for (const line of unrecognised) console.log(`  ${line}`);
  console.log(`${contradicted.length} entr(y/ies) whose rateMethod is not in the lore (each needs a review.fix):`);
  for (const id of contradicted) {
    const source = SHARD_SOURCES[fusionShards[id].internal_id];
    console.log(`  ${id} ${fusionShards[id].name}: ${source.rateMethod}${source.review ? ` (${source.review.fix})` : " (NO REVIEW)"}`);
  }
}
