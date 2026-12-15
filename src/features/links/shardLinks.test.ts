import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../../test/fixtures";
import { TABLE_IDS } from "../../components/profit/profitSettings";
import {
  MAX_LINK_QUANTITY,
  PROFIT_TABS,
  calculatorLink,
  calculatorTargetsLink,
  describeUnknownShards,
  fusionLinesLink,
  parseCalculatorParams,
  parseFusionLinesParams,
  parseLinkQuantity,
  parseProfitsParams,
  parseRecipesParams,
  parseShardsParams,
  profitsLink,
  recipesLink,
  resolveShardParam,
  shardPageLink,
  shardSlug,
  shardsLink,
  withSearchParams,
  type ShardRef,
} from "./shardLinks";

// The real shipped list: every shard's own link must lead back to it after any data sync.
const SHARDS: ShardRef[] = Object.entries(loadFusionJson().shards).map(([id, shard]) => ({ id, name: shard.name, internal_id: shard.internal_id }));
const byName = (name: string): ShardRef => {
  const shard = SHARDS.find((s) => s.name === name);
  if (!shard) throw new Error(`no shard named ${name} in fusion-data.json`);
  return shard;
};
const search = (path: string) => path.slice(path.indexOf("?"));

describe("shardSlug", () => {
  it.each([
    ["Glacite Walker", "glacite-walker"],
    ["Tiamat", "tiamat"],
    ["Hunter's  Pressure", "hunters-pressure"],
    [" Sea-Serpent ", "sea-serpent"],
  ])("%s → %s", (name, slug) => expect(shardSlug({ name })).toBe(slug));
});

describe("resolveShardParam on the real data", () => {
  it("gives every shard a unique slug that resolves to that shard", () => {
    const slugs = SHARDS.map(shardSlug);
    expect(new Set(slugs).size).toBe(SHARDS.length);
    for (const shard of SHARDS) expect(resolveShardParam(shardSlug(shard), SHARDS)).toBe(shard);
  });

  it("resolves every display id (any case), name and internal id to its own shard", () => {
    for (const shard of SHARDS) {
      expect(resolveShardParam(shard.id, SHARDS)).toBe(shard);
      expect(resolveShardParam(shard.id.toLowerCase(), SHARDS)).toBe(shard);
      expect(resolveShardParam(shard.name, SHARDS)).toBe(shard);
      expect(resolveShardParam(shard.name.toUpperCase().replace(/ /g, "_"), SHARDS)).toBe(shard);
      expect(resolveShardParam(shard.internal_id, SHARDS)).toBe(shard);
    }
  });

  it("finds a shard by its internal id without the SHARD_ prefix when that differs from its name", () => {
    const renamed = SHARDS.filter(
      (shard) =>
        shard.internal_id
          .replace(/^SHARD_/, "")
          .replace(/_/g, "")
          .toLowerCase() !== shard.name.replace(/ /g, "").toLowerCase(),
    );
    expect(renamed.length).toBeGreaterThan(0);
    for (const shard of renamed) {
      const bare = shard.internal_id.replace(/^SHARD_/, "").toLowerCase();
      expect(resolveShardParam(bare, SHARDS)).toBe(shard);
      expect(resolveShardParam(bare.replace(/_/g, "-"), SHARDS)).toBe(shard);
    }
  });

  it("ignores case, spaces, underscores, dashes, apostrophes and percent-encoding in names", () => {
    const walker = byName("Glacite Walker");
    for (const value of ["glacite walker", "GLACITE_WALKER", "Glacite-Walker", "glacitewalker", "  glacite walker  ", "glacite%20walker", "glacite'walker"]) {
      expect(resolveShardParam(value, SHARDS)).toBe(walker);
    }
  });

  it.each([[""], ["   "], ["nope"], ["Z99"], ["C99999"], ["-"], ["x".repeat(200)], [null], [undefined]])("%s names no shard", (value) => {
    expect(resolveShardParam(value, SHARDS)).toBeNull();
  });

  it("returns null while the list is empty (still loading)", () => {
    expect(resolveShardParam("tiamat", [])).toBeNull();
  });
});

describe("resolveShardParam precedence", () => {
  const alpha = { id: "C1", name: "Alpha", internal_id: "SHARD_ALPHA" };
  const namedLikeAnId = { id: "C2", name: "C1", internal_id: "SHARD_C_ONE" };
  const seaArcher = { id: "C3", name: "Sea Archer", internal_id: "SHARD_SEA_ARCHER_REAL" };
  const bogged = { id: "C4", name: "Bogged", internal_id: "SHARD_SEA_ARCHER" };
  const fake = [alpha, namedLikeAnId, seaArcher, bogged];

  it("a display id wins over another shard's name", () => expect(resolveShardParam("c1", fake)).toBe(alpha));
  it("a name wins over another shard's internal id", () => expect(resolveShardParam("sea-archer", fake)).toBe(seaArcher));
  it("the full internal id still finds its own shard", () => expect(resolveShardParam("SHARD_SEA_ARCHER", fake)).toBe(bogged));
});

describe("link builders", () => {
  const walker = { name: "Glacite Walker" };
  const tiamat = { name: "Tiamat" };

  it.each([
    [calculatorLink(walker), "/?shard=glacite-walker"],
    [calculatorLink(walker, 12), "/?shard=glacite-walker&qty=12"],
    [calculatorLink(walker, 0), "/?shard=glacite-walker&qty=1"],
    [calculatorLink(walker, 1e9), `/?shard=glacite-walker&qty=${MAX_LINK_QUANTITY}`],
    [
      calculatorTargetsLink([
        { shard: walker, quantity: 3 },
        { shard: tiamat, quantity: 2.7 },
      ]),
      "/?targets=glacite-walker:3,tiamat:2",
    ],
    [calculatorTargetsLink([]), "/"],
    [recipesLink(walker), "/recipes?out=glacite-walker"],
    [recipesLink(walker, "in"), "/recipes?in=glacite-walker"],
    [fusionLinesLink(tiamat), "/fusion-lines?shard=tiamat"],
    [profitsLink(), "/profits"],
    [profitsLink({ tab: "fusions" }), "/profits?tab=fusions"],
    [profitsLink({ tab: "farmFusions", shard: walker }), "/profits?tab=farmFusions&shard=glacite-walker"],
    [profitsLink({ shard: tiamat }), "/profits?shard=tiamat"],
    [profitsLink({ tab: "fusions", view: "path", shard: tiamat }), "/profits?tab=fusions&view=path&shard=tiamat"],
    [profitsLink({ shard: tiamat, book: true }), "/profits?shard=tiamat&book=1"],
    [profitsLink({ book: true }), "/profits"],
    [shardsLink(), "/shards"],
    [shardsLink({ q: "lava fish", rarity: "epic", type: "direct" }), "/shards?q=lava+fish&rarity=epic&type=direct"],
    [shardsLink({ q: "  ", rarity: "all", type: "all" }), "/shards"],
    [shardsLink({ q: "a&b=c" }), "/shards?q=a%26b%3Dc"],
    [shardPageLink(walker), "/shards/glacite-walker"],
  ])("%s", (link, expected) => expect(link).toBe(expected));

  it("every builder's link reads back as its shard", () => {
    for (const shard of SHARDS) {
      const single = parseCalculatorParams(search(calculatorLink(shard, 7)), SHARDS).link;
      expect(single).toEqual({ kind: "single", shard, quantity: 7 });
      expect(parseRecipesParams(search(recipesLink(shard, "in")), SHARDS).selection).toEqual({ side: "in", shard });
      expect(parseFusionLinesParams(search(fusionLinesLink(shard)), SHARDS).shard).toBe(shard);
      expect(parseProfitsParams(search(profitsLink({ tab: "flips", shard })), SHARDS)).toEqual({ tab: "flips", view: null, shard, book: false, unknown: [] });
      expect(parseProfitsParams(search(profitsLink({ tab: "fusions", view: "path", shard, book: true })), SHARDS)).toEqual({
        tab: "fusions",
        view: "path",
        shard,
        book: true,
        unknown: [],
      });
      expect(resolveShardParam(shardPageLink(shard).split("/").at(-1), SHARDS)).toBe(shard);
    }
    const targets = SHARDS.slice(0, 40).map((shard, i) => ({ shard, quantity: i + 1 }));
    expect(parseCalculatorParams(search(calculatorTargetsLink(targets)), SHARDS).link).toEqual({ kind: "multi", targets });
  });
});

describe("withSearchParams", () => {
  it("sets, replaces and removes parameters and keeps the others in place", () => {
    expect(withSearchParams("?utm=x&shard=a&qty=2", { shard: null, qty: undefined })).toBe("?utm=x");
    expect(withSearchParams("?a=1&b=2", { a: "3" })).toBe("?a=3&b=2");
    expect(withSearchParams("", { tab: "flips", shard: "tiamat" })).toBe("?tab=flips&shard=tiamat");
    expect(withSearchParams("?q=x", { q: "" })).toBe("");
    expect(withSearchParams(new URLSearchParams("q=a+b"), { rarity: "epic" })).toBe("?q=a+b&rarity=epic");
  });

  it("writes readable targets and encodes what must be encoded", () => {
    expect(withSearchParams("", { targets: "a:1,b:2" })).toBe("?targets=a:1,b:2");
    expect(withSearchParams("", { q: "50% & more" })).toBe("?q=50%25+%26+more");
    expect(new URLSearchParams(withSearchParams("", { q: "50% & more+" })).get("q")).toBe("50% & more+");
  });
});

describe("parseLinkQuantity", () => {
  it.each([
    [null, 1],
    ["", 1],
    ["5", 5],
    [" 24 ", 24],
    ["2.9", 2],
    ["0", 1],
    ["-4", 1],
    ["abc", 1],
    ["Infinity", 1],
    ["1e9", MAX_LINK_QUANTITY],
  ])("%s → %d", (value, quantity) => expect(parseLinkQuantity(value)).toBe(quantity));

  it("falls back to the given default", () => expect(parseLinkQuantity("junk", 24)).toBe(24));
});

describe("parseCalculatorParams", () => {
  const tiamat = byName("Tiamat");
  const kingLizard = byName("Lizard King");
  const ghost = byName("Ghost");

  it("reads one target and its quantity (1 when missing or junk)", () => {
    expect(parseCalculatorParams("?shard=tiamat&qty=5", SHARDS)).toEqual({ link: { kind: "single", shard: tiamat, quantity: 5 }, unknown: [] });
    expect(parseCalculatorParams(`?shard=${tiamat.id}`, SHARDS).link).toEqual({ kind: "single", shard: tiamat, quantity: 1 });
    expect(parseCalculatorParams("?shard=Tiamat&qty=lots", SHARDS).link).toEqual({ kind: "single", shard: tiamat, quantity: 1 });
  });

  it("reads multi-shard targets: quantities, a shard named twice adds up, unknown names are reported", () => {
    const { link, unknown } = parseCalculatorParams(`?targets=tiamat:2,lizard-king,${ghost.id.toLowerCase()}:x,nope:3,tiamat:3,,`, SHARDS);
    expect(link).toEqual({
      kind: "multi",
      targets: [
        { shard: tiamat, quantity: 5 },
        { shard: kingLizard, quantity: 1 },
        { shard: ghost, quantity: 1 },
      ],
    });
    expect(unknown).toEqual(["nope"]);
  });

  it("prefers targets over shard, and falls back to shard when no target is known", () => {
    expect(parseCalculatorParams("?shard=ghost&targets=tiamat:2", SHARDS).link?.kind).toBe("multi");
    expect(parseCalculatorParams("?shard=ghost&targets=nope", SHARDS)).toEqual({ link: { kind: "single", shard: ghost, quantity: 1 }, unknown: ["nope"] });
  });

  it("reads nothing from unrelated or unknown parameters", () => {
    expect(parseCalculatorParams("", SHARDS)).toEqual({ link: null, unknown: [] });
    expect(parseCalculatorParams("?nocache=123", SHARDS)).toEqual({ link: null, unknown: [] });
    expect(parseCalculatorParams("?shard=nope&qty=3", SHARDS)).toEqual({ link: null, unknown: ["nope"] });
  });
});

describe("parseRecipesParams", () => {
  const tiamat = byName("Tiamat");
  const grove = byName("Grove");

  it("reads ?out= and ?in=, ?out= first", () => {
    expect(parseRecipesParams("?out=tiamat", SHARDS).selection).toEqual({ side: "out", shard: tiamat });
    expect(parseRecipesParams("?in=grove", SHARDS).selection).toEqual({ side: "in", shard: grove });
    expect(parseRecipesParams("?in=grove&out=tiamat", SHARDS).selection).toEqual({ side: "out", shard: tiamat });
  });

  it("skips an unknown side", () => {
    expect(parseRecipesParams("?out=nope&in=grove", SHARDS)).toEqual({ selection: { side: "in", shard: grove }, unknown: ["nope"] });
    expect(parseRecipesParams("?out=", SHARDS)).toEqual({ selection: null, unknown: [] });
  });
});

describe("parseProfitsParams", () => {
  it("keeps the tab ids in step with the Profits page", () => expect([...PROFIT_TABS]).toEqual([...TABLE_IDS]));

  it.each([
    ["?tab=flips", "flips"],
    ["?tab=Fusions", "fusions"],
    ["?tab=farm-fusions", "farmFusions"],
    ["?tab=junk", null],
    ["", null],
  ])("%s → tab %s", (query, tab) => expect(parseProfitsParams(query, SHARDS).tab).toBe(tab));

  it("reads the shard and reports an unknown one", () => {
    expect(parseProfitsParams("?shard=tiamat", SHARDS).shard).toBe(byName("Tiamat"));
    expect(parseProfitsParams("?shard=nope", SHARDS)).toEqual({ tab: null, view: null, shard: null, book: false, unknown: ["nope"] });
  });

  it("reads Fusions' view and the order book flag (only with a shard)", () => {
    expect(parseProfitsParams("?tab=fusions&view=Path", SHARDS).view).toBe("path");
    expect(parseProfitsParams("?view=sideways", SHARDS).view).toBeNull();
    expect(parseProfitsParams("?shard=tiamat&book=1", SHARDS).book).toBe(true);
    expect(parseProfitsParams("?shard=tiamat&book=yes", SHARDS).book).toBe(false);
    expect(parseProfitsParams("?book=1", SHARDS).book).toBe(false);
    // "chains" (Fusion chains before the merge) still reads as a tab: the page opens Fusions → Best path for it.
    expect(parseProfitsParams("?tab=chains", SHARDS).tab).toBe("chains");
  });
});

describe("parseShardsParams", () => {
  it("reads the search and the filters; junk filters are ignored", () => {
    expect(parseShardsParams("?q=lava+fish&rarity=Epic&type=DIRECT", SHARDS)).toEqual({
      q: "lava fish",
      rarity: "epic",
      type: "direct",
      shard: null,
      unknown: [],
    });
    expect(parseShardsParams("?rarity=mythic&type=bought", SHARDS)).toEqual({ q: "", rarity: null, type: null, shard: null, unknown: [] });
    expect(parseShardsParams(`?q=${"x".repeat(300)}`).q).toHaveLength(100);
  });

  it("keeps the legacy ?shard=<id> and takes slugs too", () => {
    const tiamat = byName("Tiamat");
    expect(parseShardsParams(`?shard=${tiamat.id}`, SHARDS).shard).toBe(tiamat);
    expect(parseShardsParams("?shard=tiamat", SHARDS).shard).toBe(tiamat);
    expect(parseShardsParams("?shard=nope", SHARDS).unknown).toEqual(["nope"]);
    expect(parseShardsParams("?shard=nope").unknown).toEqual([]);
  });
});

describe("parseFusionLinesParams", () => {
  it("reads the shard", () => {
    expect(parseFusionLinesParams("?shard=TIAMAT", SHARDS)).toEqual({ shard: byName("Tiamat"), unknown: [] });
    expect(parseFusionLinesParams("?shard=nope", SHARDS)).toEqual({ shard: null, unknown: ["nope"] });
  });
});

describe("describeUnknownShards", () => {
  it.each([
    [["nope"], 'No shard called "nope"'],
    [["a", "b"], 'No shards called "a", "b"'],
    [["a", "b", "c", "d"], 'No shards called "a", "b", "c"…'],
    [["x".repeat(50)], `No shard called "${"x".repeat(40)}…"`],
  ])("%j", (values, message) => expect(describeUnknownShards(values)).toBe(message));
});
