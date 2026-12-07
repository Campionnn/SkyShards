import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../../test/fixtures";
import type { ShardDescriptions } from "../../types/shardDescription";
import type { Shard } from "../../types/types";
import {
  SEARCH_LIMITS,
  SEARCH_TIERS,
  createShardSearchIndex,
  emptyShardSearchResult,
  highlightSegments,
  searchShardIndex,
  type SearchableShard,
  type ShardSearchHit,
} from "./shardSearch";

// The real shipped data: what the header search finds after any data sync.
const SHARDS: Shard[] = Object.entries(loadFusionJson().shards).map(([id, shard]) => ({ ...shard, id, rate: 0 }));
const DESCRIPTIONS = JSON.parse(readFileSync(new URL("../../desc.json", import.meta.url), "utf8")) as ShardDescriptions;
const TITLED = createShardSearchIndex(SHARDS, DESCRIPTIONS);
const PLAIN = createShardSearchIndex(SHARDS);

const search = (query: string, index = TITLED) => searchShardIndex(index, query);
const byName = (name: string): Shard => {
  const shard = SHARDS.find((s) => s.name === name);
  if (!shard) throw new Error(`no shard named ${name} in fusion-data.json`);
  return shard;
};
/** "Golden [Gho]ul": the hit's text with its ranges bracketed. */
const marked = (hit: ShardSearchHit<SearchableShard> | null | undefined) =>
  hit
    ? highlightSegments(hit.text, hit.ranges)
        .map((segment) => (segment.match ? `[${segment.text}]` : segment.text))
        .join("")
    : null;
const summary = (hit: ShardSearchHit<SearchableShard> | null) => (hit ? { name: hit.shard.name, matchedOn: hit.matchedOn, marked: marked(hit) } : null);

describe("the cases from the mockup", () => {
  it('"gho" lists by rarity but selects Ghost, whose name starts with it, not Golden Ghoul listed first', () => {
    const result = search("gho");
    expect(result.groups.map((group) => [group.title, group.hits.map((hit) => marked(hit))])).toEqual([
      ["Common", ["Golden [Gho]ul"]],
      ["Epic", ["[Gho]st"]],
      ["Legendary", ["[Gho]st Crab"]],
    ]);
    expect(summary(result.best)).toEqual({ name: "Ghost", matchedOn: "name", marked: "[Gho]st" });
    expect(result.hits[result.bestIndex]).toBe(result.best);
    expect(result.bestIndex).toBe(1);
    expect(result.best?.tier).toBe(SEARCH_TIERS.namePrefix);
    expect(result.hits[0].tier).toBe(SEARCH_TIERS.nameWord);
  });

  it.each(["e33", "E33", " e 33 "])('"%s" finds Ghost by its id', (query) => {
    const { best } = search(query);
    expect(summary(best)).toEqual({ name: "Ghost", matchedOn: "id", marked: "[E33]" });
    expect(best?.tier).toBe(SEARCH_TIERS.idExact);
  });

  it.each(["hunter's pressure", "hunters pressure", "Hunter’s Pressure", "HUNTERS-PRESSURE", "hunterspressure"])(
    '"%s" finds Python by its attribute',
    (query) => {
      const { best } = search(query);
      expect(summary(best)).toEqual({ name: "Python", matchedOn: "attribute", marked: "[Hunter's Pressure]" });
      expect(best?.tier).toBe(SEARCH_TIERS.attributeExact);
    },
  );

  it('"pressure" finds Python by a word of its attribute (and Lumisquid\'s "Extreme Pressure", same tier and rarity)', () => {
    const result = search("pressure");
    expect(result.hits.map(summary)).toEqual([
      { name: "Lumisquid", matchedOn: "attribute", marked: "Extreme [Pressure]" },
      { name: "Python", matchedOn: "attribute", marked: "Hunter's [Pressure]" },
    ]);
    expect(result.hits.every((hit) => hit.tier === SEARCH_TIERS.attributeWord)).toBe(true);
  });

  it.each(["glacite walker", "glacite-walker", "Glacite_Walker", "glacitewalker", "  GLACITE   WALKER "])('"%s" finds Glacite Walker', (query) => {
    const { best } = search(query);
    expect(summary(best)).toEqual({ name: "Glacite Walker", matchedOn: "name", marked: "[Glacite Walker]" });
    expect(best?.tier).toBe(SEARCH_TIERS.nameExact);
  });

  it.each(["night squid", "night_squid", "SHARD_NIGHT_SQUID", "nightsquid"])('"%s" finds Inkling by its internal id', (query) => {
    const { best } = search(query);
    expect(summary(best)).toEqual({ name: "Inkling", matchedOn: "internal", marked: "[Night Squid]" });
    expect(best?.tier).toBe(SEARCH_TIERS.internalExact);
  });

  it("finds a pasted internal id that matches the name", () => {
    expect(summary(search("SHARD_GHOST").best)).toEqual({ name: "Ghost", matchedOn: "name", marked: "[Ghost]" });
  });

  it("echoes the query when nothing matches", () => {
    expect(search("  zzqx  ")).toEqual(emptyShardSearchResult("zzqx"));
    expect(search("zzqx")).toEqual({ query: "zzqx", groups: [], hits: [], best: null, bestIndex: -1, total: 0 });
  });

  it.each(["", "   ", "'", "-_ ."])("finds nothing for an empty query (%j)", (query) => {
    expect(search(query)).toEqual({ query: query.trim(), groups: [], hits: [], best: null, bestIndex: -1, total: 0 });
  });
});

describe("the index", () => {
  it("works without the titles and gains them when they load", () => {
    expect(PLAIN.hasTitles).toBe(false);
    expect(TITLED.hasTitles).toBe(true);
    expect(search("hunters pressure", PLAIN).total).toBe(0);
    expect(summary(search("e33", PLAIN).best)).toEqual({ name: "Ghost", matchedOn: "id", marked: "[E33]" });
    expect(summary(search("night squid", PLAIN).best)?.name).toBe("Inkling");
    // Without titles nothing carries a title line; with them every hit does.
    expect(search("gho", PLAIN).hits.every((hit) => hit.attribute === undefined)).toBe(true);
    expect(search("gho").hits.map((hit) => hit.attribute)).toEqual(["Midas Touch", "Veil", "Treasure Fisher"]);
  });

  it("is cached per shard list and titles object", () => {
    expect(createShardSearchIndex(SHARDS)).toBe(PLAIN);
    expect(createShardSearchIndex(SHARDS, null)).toBe(PLAIN);
    expect(createShardSearchIndex(SHARDS, DESCRIPTIONS)).toBe(TITLED);
    expect(createShardSearchIndex([...SHARDS], DESCRIPTIONS)).not.toBe(TITLED);
  });

  it("finds every shard first by its name and by its id, and by its attribute title", () => {
    for (const shard of SHARDS) {
      expect(search(shard.name).best?.shard).toBe(shard);
      expect(search(shard.id).best?.shard).toBe(shard);
      const title = DESCRIPTIONS[shard.id].title;
      const hit = search(title).hits.find((h) => h.shard === shard);
      // Shellwise's attribute is "Shell": its name starts with it, and the name is the better match.
      const expected = shard.name.toLowerCase().startsWith(title.toLowerCase()) ? "name" : "attribute";
      expect(hit?.matchedOn, `${shard.name} by "${title}"`).toBe(expected);
    }
  });

  it("puts an attribute title below a name that is the same text", () => {
    // Sun Fish's attribute is "Starborn"; the shard named Starborn comes first (names first).
    const result = search("starborn");
    expect(result.hits.map(summary)).toEqual([
      { name: "Starborn", matchedOn: "name", marked: "[Starborn]" },
      { name: "Sun Fish", matchedOn: "attribute", marked: "[Starborn]" },
    ]);
    expect(result.best?.shard).toBe(byName("Starborn"));
    expect(result.hits.map((hit) => hit.tier)).toEqual([SEARCH_TIERS.nameExact, SEARCH_TIERS.attributeExact]);
  });
});

describe("ranking", () => {
  // One rarity, so the display order is the rank order.
  const fake = (id: string, name: string, extra: Partial<SearchableShard> = {}): SearchableShard => ({
    id,
    name,
    rarity: "rare",
    internal_id: `SHARD_${name.toUpperCase().replace(/ /g, "_")}`,
    family: "Unknown Family",
    ...extra,
  });
  const LADDER = [
    fake("R1", "Zed Substring", { internal_id: "SHARD_OKAPI" }),
    fake("R2", "Zed Attribute Exact"),
    fake("R3", "Bokaro"),
    fake("R4", "Big Kale"),
    fake("R5", "Kada"),
    fake("R6", "Ka"),
    fake("R7", "Zed Family", { family: "Kangaroo Family" }),
    fake("R8", "Zed Internal", { internal_id: "SHARD_KATANA" }),
    fake("R9", "Zed Attribute Word"),
    fake("R10", "Zed Attribute Prefix"),
    fake("R11", "Zed Attribute Substring"),
    fake("R12", "Zed Internal Word", { internal_id: "SHARD_OLD_KAT" }),
  ];
  const TITLES = { R2: { title: "Ka" }, R9: { title: "Big Kayak" }, R10: { title: "Kami Power" }, R11: { title: "Pokal" } };

  it("orders exact name > name prefix > word in the name > attribute > internal id > inside a word > family", () => {
    const result = searchShardIndex(createShardSearchIndex(LADDER, TITLES), "ka", { perGroup: 100 });
    expect(result.hits.map((hit) => [hit.shard.name, hit.matchedOn, marked(hit), hit.tier])).toEqual([
      ["Ka", "name", "[Ka]", SEARCH_TIERS.nameExact],
      ["Kada", "name", "[Ka]da", SEARCH_TIERS.namePrefix],
      ["Big Kale", "name", "Big [Ka]le", SEARCH_TIERS.nameWord],
      ["Zed Attribute Exact", "attribute", "[Ka]", SEARCH_TIERS.attributeExact],
      ["Zed Attribute Prefix", "attribute", "[Ka]mi Power", SEARCH_TIERS.attributePrefix],
      ["Zed Attribute Word", "attribute", "Big [Ka]yak", SEARCH_TIERS.attributeWord],
      ["Zed Internal", "internal", "[Ka]tana", SEARCH_TIERS.internalPrefix],
      ["Zed Internal Word", "internal", "Old [Ka]t", SEARCH_TIERS.internalWord],
      ["Bokaro", "name", "Bo[ka]ro", SEARCH_TIERS.nameSubstring],
      ["Zed Attribute Substring", "attribute", "Po[ka]l", SEARCH_TIERS.attributeSubstring],
      ["Zed Substring", "internal", "O[ka]pi", SEARCH_TIERS.internalSubstring],
    ]);
    // Family needs 3 characters.
    expect(searchShardIndex(createShardSearchIndex(LADDER, TITLES), "kang").hits.map((hit) => [hit.shard.name, marked(hit)])).toEqual([
      ["Zed Family", "[Kang]aroo Family"],
    ]);
  });

  it("puts a word in the name above an exact id, and an exact id above attributes; id prefixes after internal ids", () => {
    const shards = [fake("R7", "Zed"), fake("R70", "Zed Two"), fake("R1", "Unit R7x"), fake("R2", "Zed Three")];
    const result = searchShardIndex(createShardSearchIndex(shards, { R2: { title: "R7 Power" } }), "r7");
    expect(result.hits.map((hit) => [hit.shard.id, hit.matchedOn, marked(hit)])).toEqual([
      ["R1", "name", "Unit [R7]x"],
      ["R7", "id", "[R7]"],
      ["R2", "attribute", "[R7] Power"],
      ["R70", "id", "[R7]0"],
    ]);
  });

  it("breaks ties by rarity (Common first), then by name", () => {
    const shards = [
      fake("L1", "Kab", { rarity: "legendary" }),
      fake("C2", "Kaz", { rarity: "common" }),
      fake("C1", "Kac", { rarity: "common" }),
      fake("E1", "Kaa", { rarity: "epic" }),
    ];
    const result = searchShardIndex(createShardSearchIndex(shards), "ka");
    expect(result.best?.shard.name).toBe("Kac");
    expect(result.groups.map((group) => [group.rarity, group.hits.map((hit) => hit.shard.name)])).toEqual([
      ["common", ["Kac", "Kaz"]],
      ["epic", ["Kaa"]],
      ["legendary", ["Kab"]],
    ]);
  });

  it("matches words typed in another order, with a span per word", () => {
    const { best } = search("walker glacite");
    expect(summary(best)).toEqual({ name: "Glacite Walker", matchedOn: "name", marked: "[Glacite] [Walker]" });
    expect(best?.tier).toBe(SEARCH_TIERS.nameSubstring);
  });

  it("maps highlights back across apostrophes and punctuation", () => {
    expect(marked(search("hunters pr").best)).toBe("[Hunter's Pr]essure");
    expect(marked(search("glacite-w").best)).toBe("[Glacite W]alker");
  });

  it("needs two characters for text inside a word", () => {
    expect(search("h").hits.some((hit) => hit.tier >= SEARCH_TIERS.nameSubstring)).toBe(false);
    const all = searchShardIndex(TITLED, "os", { perGroup: 1000, limit: 1000 });
    expect(summary(all.hits.find((hit) => hit.shard === byName("Ghost")) ?? null)).toEqual({ name: "Ghost", matchedOn: "name", marked: "Gh[os]t" });
  });
});

describe("limits", () => {
  it(`shows at most ${SEARCH_LIMITS.perGroup} per rarity and ${SEARCH_LIMITS.limit} in all, the best ones, and counts the rest`, () => {
    const result = search("a");
    expect(result.total).toBeGreaterThan(SEARCH_LIMITS.limit);
    expect(result.hits).toHaveLength(SEARCH_LIMITS.limit);
    for (const group of result.groups) {
      expect(group.hits.length).toBeLessThanOrEqual(SEARCH_LIMITS.perGroup);
      expect(group.total).toBeGreaterThanOrEqual(group.hits.length);
    }
    expect(result.groups.reduce((sum, group) => sum + group.total, 0)).toBe(result.total);
    expect(result.hits[result.bestIndex]).toBe(result.best);
    // Every group's hits are its best: a hidden match never outranks a shown one of the same rarity.
    const shown = new Set(result.hits.map((hit) => hit.shard));
    const all = searchShardIndex(TITLED, "a", { perGroup: 1000, limit: 1000 });
    expect(all.hits).toHaveLength(result.total);
    for (const group of result.groups) {
      const full = all.groups.find((g) => g.rarity === group.rarity);
      expect(full?.hits.slice(0, group.hits.length).map((hit) => hit.shard)).toEqual(group.hits.map((hit) => hit.shard));
    }
    expect(shown.size).toBe(SEARCH_LIMITS.limit);
  });

  it("takes custom limits", () => {
    const result = searchShardIndex(TITLED, "a", { perGroup: 2, limit: 5 });
    expect(result.hits).toHaveLength(5);
    expect(result.groups.every((group) => group.hits.length <= 2)).toBe(true);
  });

  it("lists groups Common … Legendary", () => {
    const order = ["common", "uncommon", "rare", "epic", "legendary"];
    const rarities = search("a").groups.map((group) => group.rarity);
    expect(rarities).toEqual([...rarities].sort((x, y) => order.indexOf(x) - order.indexOf(y)));
    expect(search("a").groups.map((group) => group.title)).toEqual(rarities.map((r) => r.charAt(0).toUpperCase() + r.slice(1)));
  });
});

describe("flat (the header's one ranked list)", () => {
  it('"gho" puts Ghost first, the best match, then Ghost Crab and Golden Ghoul', () => {
    const result = searchShardIndex(TITLED, "gho", { flat: true });
    expect(result.hits.map((hit) => marked(hit))).toEqual(["[Gho]st", "[Gho]st Crab", "Golden [Gho]ul"]);
    expect(result.groups).toEqual([]);
    expect(result.best).toBe(result.hits[0]);
    expect(result.bestIndex).toBe(0);
    expect(result.hits.map((hit) => hit.tier)).toEqual([...result.hits.map((hit) => hit.tier)].sort((a, b) => a - b));
  });

  it("is the grouped search's ranking: the same shards, best first, cut at the limit only", () => {
    const flat = searchShardIndex(TITLED, "a", { flat: true, limit: 12, perGroup: 1 });
    const all = searchShardIndex(TITLED, "a", { flat: true, limit: 1000 });
    expect(flat.hits).toHaveLength(12);
    expect(flat.total).toBe(search("a").total);
    expect(flat.hits).toEqual(all.hits.slice(0, 12));
    expect(new Set(all.hits.map((hit) => hit.shard))).toEqual(
      new Set(searchShardIndex(TITLED, "a", { perGroup: 1000, limit: 1000 }).hits.map((hit) => hit.shard)),
    );
  });

  it("finds nothing for nothing", () => {
    expect(searchShardIndex(TITLED, "zzqx", { flat: true })).toEqual(emptyShardSearchResult("zzqx"));
    expect(searchShardIndex(TITLED, "  ", { flat: true })).toEqual(emptyShardSearchResult(""));
  });
});

describe("highlightSegments", () => {
  it.each([
    ["Ghost", [], [{ text: "Ghost", match: false }]],
    [
      "Ghost",
      [{ start: 0, end: 3 }],
      [
        { text: "Gho", match: true },
        { text: "st", match: false },
      ],
    ],
    [
      "Glacite Walker",
      [
        { start: 8, end: 14 },
        { start: 0, end: 7 },
      ],
      [
        { text: "Glacite", match: true },
        { text: " ", match: false },
        { text: "Walker", match: true },
      ],
    ],
    [
      "Ab",
      [{ start: 1, end: 99 }],
      [
        { text: "A", match: false },
        { text: "b", match: true },
      ],
    ],
    ["Ab", [{ start: 5, end: 9 }], [{ text: "Ab", match: false }]],
  ])("%s %j", (text, ranges, segments) => expect(highlightSegments(text, ranges)).toEqual(segments));
});

describe("speed", () => {
  it("answers a keystroke in well under 2 ms over every shard", () => {
    const queries = ["glacite walker", "hunter's pressure", "e33", "night squid", "golden ghoul", "a", "zzqx", "reptile serpent", "walker glacite"];
    const keystrokes = queries.flatMap((query) => Array.from({ length: query.length }, (_, i) => query.slice(0, i + 1)));
    for (const keystroke of keystrokes) searchShardIndex(TITLED, keystroke); // warm up
    const times: number[] = [];
    for (let round = 0; round < 5; round++) {
      for (const keystroke of keystrokes) {
        const start = performance.now();
        searchShardIndex(TITLED, keystroke);
        times.push(performance.now() - start);
      }
    }
    times.sort((a, b) => a - b);
    const mean = times.reduce((sum, t) => sum + t, 0) / times.length;
    expect(SHARDS.length).toBeGreaterThanOrEqual(325);
    expect(mean).toBeLessThan(2);
    expect(times[Math.floor(times.length / 2)]).toBeLessThan(2);
  });

  it("builds the titled index from the untitled one quickly", () => {
    const shards = [...SHARDS];
    let start = performance.now();
    createShardSearchIndex(shards);
    const plain = performance.now() - start;
    start = performance.now();
    createShardSearchIndex(shards, DESCRIPTIONS);
    const titled = performance.now() - start;
    expect(plain).toBeLessThan(50);
    expect(titled).toBeLessThan(50);
  });
});
