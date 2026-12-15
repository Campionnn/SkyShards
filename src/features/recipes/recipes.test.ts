import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../../test/fixtures";
import type { RecipeOptionCost } from "../../engine/recipeOptions";
import type { ShardUses } from "../../engine/shardUses";
import type { Shard } from "../../types/types";
import { categorizeAndGroupRecipes } from "../../utilities/recipeUtils";
import { browseShards, familyLine } from "./browse";
import { countText, deltaOf, holderHintText, keepCountedText, outcomeOf, sectionMeta, showingText, swapText, unitText } from "./format";
import { allRows, buildResult, copiesOf, countRecipes, groupKey, inputRecipes, othersOf, outputRecipes, pairKey, partnerOf, recipeMatches } from "./model";
import { fromShardSheet, fromShardUses, unpriced, type Pricing } from "./pricing";
import { rowLabel, rowShards } from "./rowText";
import { readRecipesLink, selectionOf, selectionSearch } from "./urlState";
import { announcement, breakTies, buildView } from "./view";

const fusion = loadFusionJson();
const idOf = (name: string) => Object.keys(fusion.shards).find((id) => fusion.shards[id].name === name)!;
const TIAMAT = idOf("Tiamat");
const GROVE = idOf("Grove");
const ANANKE = idOf("Ananke");

describe("model: today's recipes and groups", () => {
  it.each([
    ["out", "Tiamat"],
    ["out", "Grove"],
    ["out", "Kiwi"],
    ["in", "Grove"],
    ["in", "Ananke"],
    ["in", "Tiamat"],
  ] as const)("%s=%s: rows = categorizeAndGroupRecipes, same keys, members and order", (side, name) => {
    const id = idOf(name);
    const recipes = side === "out" ? outputRecipes(id, fusion) : inputRecipes(id, fusion);
    const grouped = categorizeAndGroupRecipes(recipes, fusion);
    const result = buildResult(side, id, fusion);
    expect(result.total).toBe(recipes.length);
    for (const type of ["special", "id", "chameleon"] as const) {
      expect(result.rows[type].map((r) => r.key)).toEqual(grouped[type].map(groupKey));
      expect(result.rows[type].map((r) => r.recipes)).toEqual(grouped[type].map((g) => g.recipes));
    }
  });

  it("counts today's rows (audit: in=tiamat 155, in=ananke 76, out=kiwi 170, out=tiamat 4, in=grove 167, out=grove 3)", () => {
    const rows = (side: "in" | "out", name: string) => allRows(buildResult(side, idOf(name), fusion)).length;
    expect([rows("in", "Tiamat"), rows("in", "Ananke"), rows("out", "Kiwi"), rows("out", "Tiamat"), rows("in", "Grove"), rows("out", "Grove")]).toEqual([
      155, 76, 170, 4, 167, 3,
    ]);
  });

  it("input recipes take the shard on either side; the other question's count", () => {
    expect(inputRecipes(GROVE, fusion).every((r) => r.input1 === GROVE || r.input2 === GROVE)).toBe(true);
    expect(countRecipes("in", GROVE, fusion)).toBe(inputRecipes(GROVE, fusion).length);
    expect(countRecipes("out", TIAMAT, fusion)).toBe(outputRecipes(TIAMAT, fusion).length);
  });

  it("partners, copies, others and keys", () => {
    expect(partnerOf({ input1: "A", input2: "B" }, "A")).toBe("B");
    expect(partnerOf({ input1: "A", input2: "A" }, "A")).toBe("A");
    expect(copiesOf({ input1: "A", input2: "A" }, "A")).toBe(2);
    expect(pairKey({ input1: "B", input2: "A", quantity: 1, output: "C" })).toBe(pairKey({ input1: "A", input2: "B", quantity: 1, output: "C" }));
    const recipes = [
      { input1: "A", input2: "X", quantity: 1, output: "O" },
      { input1: "A", input2: "Y", quantity: 1, output: "O" },
      { input1: "A", input2: "Z", quantity: 1, output: "O" },
    ];
    expect(othersOf({ varies: "right" }, recipes)).toEqual({ left: 0, right: 2 });
    expect(othersOf({ varies: "none" }, recipes)).toEqual({ left: 0, right: 0 });
  });

  it("the filter matches any name in a recipe, case-insensitively", () => {
    const r = outputRecipes(TIAMAT, fusion)[0];
    expect(recipeMatches(r, "  tIaMaT ", fusion)).toBe(true);
    expect(recipeMatches(r, "zzz", fusion)).toBe(false);
    expect(recipeMatches(r, "", fusion)).toBe(true);
  });
});

/** Every recipe of the result priced: output mode cost = rank in data order, the pick on `pickAt`. */
const outPricing = (shardId: string, pinned = false): Pricing => {
  const result = buildResult("out", shardId, fusion);
  const all = allRows(result).flatMap((row) => row.recipes);
  const options: RecipeOptionCost[] = all.map((r, i) => ({
    recipe: { inputs: [r.input1, r.input2], outputQuantity: r.quantity, isReptile: false },
    unitCost: (all.length - i) / 100,
    unitCostWithInventory: 0,
    delta: 0,
    isCurrent: i === all.length - 1,
  }));
  options.sort((a, b) => a.unitCost - b.unitCost);
  options.push({ recipe: null, unitCost: 99, unitCostWithInventory: 99, delta: 0, isCurrent: false });
  return fromShardSheet(shardId, { options, pinned }, true);
};

describe("pricing adapters", () => {
  it("fromShardSheet: costs by recipe key (mirrored pairs share one), the pick, the best way", () => {
    const p = outPricing(TIAMAT);
    const all = allRows(buildResult("out", TIAMAT, fusion)).flatMap((row) => row.recipes);
    const last = all[all.length - 1];
    expect(p.status).toBe("ready");
    expect(p.chosenKey).toBe(pairKey(last));
    expect(p.best.get(TIAMAT)).toEqual({ unitCost: 0.01, direct: false, key: pairKey(last) });
    expect(p.cost.get(pairKey(all[0]))).toBeCloseTo(all.length / 100);
  });

  it("fromShardSheet: getting it directly can be the pick and the best way", () => {
    const p = fromShardSheet("S", { options: [{ recipe: null, unitCost: 1, unitCostWithInventory: 1, delta: 0, isCurrent: true }], pinned: false }, false);
    expect(p.chosenKey).toBe("direct");
    expect(p.best.get("S")).toEqual({ unitCost: 1, direct: true, key: null });
  });

  it("fromShardUses: held, uses per fusion, each result's usual way and Bazaar price, the keep value", () => {
    const answer: Pick<ShardUses, "minCost" | "keepValue" | "keepSource" | "uses" | "results"> = {
      minCost: 0.01,
      keepValue: 0.0025,
      keepSource: "share",
      uses: [
        { output: "R", recipe: { inputs: ["X", "P"], outputQuantity: 1, isReptile: false }, partner: "P", unitCost: 0.05, held: 0.03, xPerShard: 2 },
        { output: "R", recipe: { inputs: ["X", "X"], outputQuantity: 2, isReptile: false }, partner: "X", unitCost: 0.02, held: 0.004, xPerShard: 2 },
      ],
      results: new Map([["R", { best: { unitCost: 0.02, recipe: { inputs: ["X", "X"], outputQuantity: 2, isReptile: false } }, chosen: null, bazaar: 1200 }]]),
    };
    const p = fromShardUses("X", answer, false, { xFuse: 2, share: 0.25 });
    expect(p.held.get("R:P+Xx1")).toBe(0.03);
    expect(p.uses.get("R:X+Xx2")).toBe(4);
    expect(p.best.get("R")).toEqual({ unitCost: 0.02, direct: false, key: "R:X+Xx2" });
    expect(p.bazaar.get("R")).toBe(1200);
    expect(p.keep).toEqual({ value: 0.0025, minCost: 0.01, source: "share", share: 0.25 });
  });
});

describe("view: filter, ranking, ties", () => {
  it("output mode: rows best first, each row's recipes best first, the pick's pill and the delta vs the best", () => {
    const pricing = outPricing(TIAMAT);
    const view = buildView({ result: buildResult("out", TIAMAT, fusion), side: "out", shardId: TIAMAT, pricing, filter: "", fusion });
    expect(view.ranked).toBe(true);
    for (const section of view.sections) {
      const scores = section.rows.map((r) => r.score);
      expect(scores).toEqual([...scores].sort((a, b) => a - b));
      for (const row of section.rows) expect(row.variants.map((v) => v.score)).toEqual(row.variants.map((v) => v.score).sort((a, b) => a - b));
    }
    const pickRow = view.sections.flatMap((s) => s.rows).find((r) => r.pick)!;
    expect(pickRow.delta).toBeNull();
    expect(
      view.sections
        .flatMap((s) => s.rows)
        .filter((r) => !r.pick)
        .every((r) => r.delta?.startsWith("+")),
    ).toBe(true);
    expect(view.top?.score).toBe(0.01);
  });

  it("while pricing nothing is ranked (rows in today's order, no top)", () => {
    const result = buildResult("out", TIAMAT, fusion);
    const view = buildView({ result, side: "out", shardId: TIAMAT, pricing: unpriced(true), filter: "", fusion });
    expect(view.ranked).toBe(false);
    expect(view.top).toBeNull();
    expect(view.sections.flatMap((s) => s.rows.map((r) => r.row.key))).toEqual(allRows(result).map((r) => r.key));
  });

  it("the filter keeps only matching recipes; counts are matches", () => {
    const result = buildResult("in", GROVE, fusion);
    const view = buildView({ result, side: "in", shardId: GROVE, pricing: unpriced(true), filter: "hivethief", fusion });
    expect(view.recipes).toBeGreaterThan(0);
    expect(view.sections.flatMap((s) => s.rows.flatMap((r) => r.variants)).every((v) => recipeMatches(v.recipe, "hivethief", fusion))).toBe(true);
    expect(buildView({ result, side: "in", shardId: GROVE, pricing: unpriced(true), filter: "zzz", fusion }).rows).toBe(0);
    // The picked shard's own name matches everything (today's rule).
    expect(buildView({ result, side: "in", shardId: GROVE, pricing: unpriced(true), filter: "grove", fusion }).recipes).toBe(result.total);
  });

  it("input mode: ranked by saves (most first), outcomes in words, the usual way's pill", () => {
    const result = buildResult("in", ANANKE, fusion);
    const uses = allRows(result).flatMap((row) => row.recipes);
    const pricing: Pricing = {
      ...unpriced(true, "ready"),
      held: new Map(uses.map((r, i) => [pairKey(r), i % 3 === 0 ? 0.001 : 0.5])),
      best: new Map(uses.map((r) => [r.output, { unitCost: 0.01, direct: false, key: pairKey(r) }])),
    };
    const view = buildView({ result, side: "in", shardId: ANANKE, pricing, filter: "", fusion });
    const rows = view.sections.flatMap((s) => s.rows);
    for (const section of view.sections) {
      const scores = section.rows.map((r) => r.score);
      expect(scores).toEqual([...scores].sort((a, b) => a - b));
    }
    expect(rows.some((r) => r.outcome?.kind === "saves") && rows.some((r) => r.outcome?.kind === "loss")).toBe(true);
    expect(view.top?.outcome?.kind).toBe("saves");
    expect(rows[0].usually).toBe("usually 36 sec");
  });

  it("ties: rows that read the same go cheapest result first", () => {
    const outcome = outcomeOf(-1 / 3600, true);
    const rows = [
      { outcome, usualCost: 3, index: 0 },
      { outcome, usualCost: 1, index: 1 },
      { outcome: outcomeOf(1 / 3600, true), usualCost: 0, index: 2 },
      { outcome, usualCost: 2, index: 3 },
    ];
    expect(breakTies(rows).map((r) => r.index)).toEqual([1, 0, 2, 3]);
  });

  it("the live announcement", () => {
    const result = buildResult("out", TIAMAT, fusion);
    const pricing = outPricing(TIAMAT);
    const view = buildView({ result, side: "out", shardId: TIAMAT, pricing, filter: "", fusion });
    expect(announcement({ view, top: view.top, pricing, filter: "", total: result.total, side: "out", name: "Tiamat" })).toBe(
      `Ranked ${result.total} recipes, fastest first.`,
    );
    const none = buildView({ result, side: "out", shardId: TIAMAT, pricing, filter: "zzz", fusion });
    expect(announcement({ view: none, top: null, pricing, filter: "zzz", total: result.total, side: "out", name: "Tiamat" })).toBe("No recipes match “zzz”");
    expect(announcement({ view, top: null, pricing: unpriced(true), filter: "", total: result.total, side: "out", name: "Tiamat" })).toBe(
      "Ranking with your stats…",
    );
  });
});

describe("format: the page's words", () => {
  it("numbers", () => {
    expect(unitText(265 / 3600, true)).toBe("4 min 25 sec");
    expect(unitText(Infinity, true)).toBe("–");
    expect(unitText(1_250_000, false)).toBe("1.25M");
    expect(deltaOf(9.4 / 3600, true)).toBe("+9.4 sec");
    expect(deltaOf(0.1 / 3600, true)).toBe("±0 sec");
    expect(deltaOf(-6480, false)).toBe("−6.48K");
  });

  it("the holder's outcome", () => {
    expect(outcomeOf(3.6 / 3600, true)).toEqual({ kind: "saves", text: "saves 3.6 sec", short: "saves 3.6 sec" });
    expect(outcomeOf(-1.3 / 3600, true)).toEqual({ kind: "loss", text: "costs 1.3 sec more than usual", short: "costs 1.3 sec more" });
    expect(outcomeOf(0.2 / 3600, true).text).toBe("same as usual");
    expect(outcomeOf(null, true).text).toBe("–");
  });

  it("the holder's hint says how X was counted (never free)", () => {
    expect(keepCountedText({ value: 9.5 / 3600, minCost: 38 / 3600, source: "share", share: 0.25 }, true)).toBe(
      "counted at your “Value of spare shards” (25 % of its 38 sec)",
    );
    expect(keepCountedText({ value: 4900, minCost: 6000, source: "sell", share: null }, false)).toBe("counted at what it sells for (4.90K after tax)");
    expect(keepCountedText({ value: 0, minCost: 1, source: "maxed", share: null }, true)).toMatch(/maxed/);
    expect(holderHintText("Grove", true, null)).toBe(
      "how much less one shard of the result takes when its Grove comes from your stack, counted at your “Value of spare shards”, than its usual fastest way",
    );
    expect(holderHintText("Grove", false, null)).toMatch(/usual cheapest way \(often buying it, so a saving is about your profit\)$/);
  });

  it("counts, meta, swap, paging", () => {
    expect(countText(42, 42, false)).toBe("42 recipes");
    expect(countText(532, 6, true)).toBe("6 of 532 recipes");
    expect(countText(1, 1, false)).toBe("1 recipe");
    expect(sectionMeta(2, 39, "out", true)).toBe("39 recipes in 2 rows · per shard");
    expect(sectionMeta(3, 3, "out", false)).toBe("3 recipes · coins per shard");
    expect(sectionMeta(160, 498, "in", true)).toBe("498 recipes in 160 rows · saves per shard made");
    expect(swapText("out", "Tiamat")).toBe("What can you make with Tiamat");
    expect(swapText("in", "Grove")).toBe("How to make Grove");
    expect(showingText(8, 5360)).toBe("Showing 8 of 5,360");
  });

  it("row labels and the Shift+F10 menu's shards", () => {
    const result = buildResult("out", TIAMAT, fusion);
    const pricing = outPricing(TIAMAT);
    const row = buildView({ result, side: "out", shardId: TIAMAT, pricing, filter: "", fusion }).sections[0].rows[0];
    expect(rowLabel(row, "out", TIAMAT, fusion, pricing)).toMatch(/^\dx .+ plus \dx .+: .+\. (\d+ recipes|Actions)\. Shift\+F10: its shards$/);
    expect(rowShards(row, "out", TIAMAT, fusion).map(([id]) => id)).toEqual([row.lead.recipe.input1, row.lead.recipe.input2, TIAMAT]);
    const inRow = buildView({ result: buildResult("in", GROVE, fusion), side: "in", shardId: GROVE, pricing: unpriced(true), filter: "", fusion }).sections[0]
      .rows[0];
    expect(rowShards(inRow, "in", GROVE, fusion)[0][0]).toBe(GROVE);
    expect(rowShards(inRow, "in", GROVE, fusion).at(-1)![0]).toBe(inRow.row.output);
    expect(rowLabel(inRow, "in", GROVE, fusion, unpriced(true))).toMatch(/ from your Grove plus .+: not ranked\./);
  });
});

describe("URL state (S-LINK-03)", () => {
  const shards = Object.entries(fusion.shards).map(([id, s]) => ({ id, name: s.name, internal_id: s.internal_id })) as unknown as Shard[];
  const tiamat = shards.find((s) => s.id === TIAMAT)!;
  const grove = shards.find((s) => s.id === GROVE)!;

  it("?out= wins over ?in=; an id or a name is rewritten to the slug", () => {
    const action = readRecipesLink(`?in=grove&out=${TIAMAT}`, shards, null);
    expect(action).toEqual({ kind: "select", selection: { side: "out", shard: tiamat }, search: "?out=tiamat" });
  });

  it("a link wins over the remembered selection; without one the remembered selection goes into the URL", () => {
    expect(readRecipesLink("?in=Grove", shards, { side: "out", shard: tiamat })).toMatchObject({
      kind: "select",
      selection: { side: "in", shard: grove },
      search: "?in=grove",
    });
    expect(readRecipesLink("", shards, { side: "in", shard: grove })).toEqual({ kind: "write", search: "?in=grove" });
    expect(readRecipesLink("?x=1", shards, null)).toEqual({ kind: "write", search: "?x=1" });
  });

  it("an unknown shard is said, not dropped silently", () => {
    expect(readRecipesLink("?out=zzz", shards, { side: "in", shard: grove })).toEqual({ kind: "unknown", value: "zzz" });
  });

  it("one side drives; picking writes one parameter", () => {
    expect(selectionOf(grove, null)).toEqual({ side: "in", shard: grove });
    expect(selectionOf(null, tiamat)).toEqual({ side: "out", shard: tiamat });
    expect(selectionOf(grove, tiamat)).toBeNull();
    expect(selectionSearch("?out=tiamat&x=1", { side: "in", shard: grove })).toBe("?x=1&in=grove");
    expect(selectionSearch("?in=grove", null)).toBe("");
  });
});

describe("Browse All Shards", () => {
  const sample = [
    { name: "Grove", family: "Elemental Family", type: "Global", rarity: "common" },
    { name: "Tiamat", family: "Unknown Family", type: "Combat", rarity: "legendary" },
    { name: "Kiwi", family: "Bird Family", type: "Forest", rarity: "uncommon" },
  ] as const;
  it("searches name, family and type in the data's order; rarity chips (none = all)", () => {
    expect(browseShards(sample, "", new Set()).map((s) => s.name)).toEqual(["Grove", "Tiamat", "Kiwi"]);
    expect(browseShards(sample, "bird", new Set()).map((s) => s.name)).toEqual(["Kiwi"]);
    expect(browseShards(sample, "o", new Set(["legendary"])).map((s) => s.name)).toEqual(["Tiamat"]);
    expect(familyLine(sample[0])).toBe("Elemental Family · Global");
    expect(familyLine(sample[1])).toBe("Combat");
  });
});
