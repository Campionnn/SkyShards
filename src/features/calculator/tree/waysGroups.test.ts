import { describe, expect, it } from "vitest";
import { createEngineData } from "../../../engine/data/engineData";
import { Engine } from "../../../engine/engine";
import { recipeOptions, type RecipeOptionCost } from "../../../engine/recipeOptions";
import { loadDefaultRates, loadFusionJson, makeParams } from "../../../test/fixtures";
import type { Recipe } from "../../../types/types";
import { chipOf, viewWays } from "./ways";
import { filterPartners, groupWays, optionKey, partnerOf, partnerOrder, waysCount, waysEntries, wayTotal, type ShardInfo } from "./waysGroups";

// The inspector's grouped ways: the old dialog's grouping (engine/recipeGroups) with one number per group (its shown way's
// whole-plan delta) and one order (by that number), on made-up options and on the engine's real answers.

const option = (recipe: Recipe | null, cost: number, extra: Partial<RecipeOptionCost> = {}): RecipeOptionCost => ({
  recipe,
  unitCost: cost,
  unitCostWithInventory: cost,
  delta: 0,
  isCurrent: false,
  ...extra,
});
const r = (a: string, b: string, out = 1): Recipe => ({ inputs: [a, b], outputQuantity: out, isReptile: false });

const INFO: Record<string, ShardInfo> = {
  K: { name: "Caiman", family: "Reptile", rarity: "epic" },
  A: { name: "Ghost", family: "", rarity: "rare" },
  B: { name: "Glacite Walker", family: "", rarity: "uncommon" },
  C: { name: "Bunbun", family: "", rarity: "common" },
  N1: { name: "Newt", family: "Reptile, Amphibian", rarity: "common" },
  N2: { name: "Salamander", family: "Reptile, Amphibian", rarity: "uncommon" },
  N3: { name: "Leviathan", family: "Reptile, Amphibian", rarity: "legendary" },
  V: { name: "Viper", family: "Reptile, Snake", rarity: "uncommon" },
  G: { name: "Grove", family: "Forest", rarity: "rare" },
};
const infoOf = (id: string) => INFO[id];

describe("groupWays (made-up options)", () => {
  // K is in 4 recipes, so it is the group of every recipe that uses it; C + B (2 recipes with C) is its own group.
  const current = option(r("K", "A"), 10, { isCurrent: true, planDelta: 0.01 });
  const kBest = option(r("B", "K"), 8, { planDelta: -0.2 });
  const kOther = option(r("K", "G"), 30);
  const kFourth = option(r("K", "C"), 40);
  const cBest = option(r("C", "B"), 9, { planDelta: 0.5 });
  const cOther = option(r("C", "G"), 12);
  const farm = option(null, 20, { planDelta: 2 });
  const never = option(r("G", "B"), Infinity);
  const all = [kBest, cBest, current, cOther, farm, kOther, kFourth, never];

  it("lists farming first, then the groups by the number they show: each group's best way other than the one in use", () => {
    const { direct, groups } = groupWays(all, infoOf);
    expect(direct).toBe(farm);
    expect(groups.map((g) => g.key)).toEqual(["K", "C"]);
    const [k, c] = groups;
    // K holds the current recipe ("In this plan" shows it): it shows its best other way, B + K, and its number.
    expect(k.current).toBe(current);
    expect(k.shown).toBe(kBest);
    expect(k.best).toBe(kBest);
    expect(k.planDelta).toBe(-0.2);
    expect(k.options).toEqual([kBest, current, kOther, kFourth]);
    expect(c.shown).toBe(cBest);
    expect(c.planDelta).toBe(0.5);
    // The impossible recipe (G + B) is in no group.
    expect(groups.flatMap((g) => g.options)).not.toContain(never);
    expect(waysEntries({ direct, groups }).map((e) => (e.kind === "direct" ? "direct" : e.group.key))).toEqual(["direct", "K", "C"]);
  });

  it("sorts groups by their number, unpriced ones last", () => {
    const options = [
      option(r("A", "B"), 5, { planDelta: 0.3 }),
      option(r("A", "C"), 6),
      option(r("G", "N1"), 7, { planDelta: -0.1 }),
      option(r("G", "N2"), 8),
      option(r("V", "K"), 1),
    ];
    // V + K: a group of one without a plan delta goes after the priced ones, however cheap.
    expect(groupWays(options, infoOf).groups.map((g) => [g.key, g.planDelta])).toEqual([
      ["G", -0.1],
      ["A", 0.3],
      ["V", null],
    ]);
  });

  it("leaves farming out when it is the way in use or impossible", () => {
    expect(groupWays([option(null, 5, { isCurrent: true }), option(r("A", "B"), 6)], infoOf).direct).toBeNull();
    expect(groupWays([option(null, Infinity), option(r("A", "B"), 6)], infoOf).direct).toBeNull();
  });

  it("keeps one of the current recipe and its mirror; a group of just the current recipe shows it", () => {
    const mirror = option(r("A", "K"), 10, { isCurrent: true });
    const { groups } = groupWays([current, mirror, kBest], infoOf);
    expect(groups[0].options.filter((o) => o.isCurrent)).toHaveLength(1);
    expect(groups[0].shown).toBe(kBest);
    const alone = groupWays([current, cBest], infoOf).groups.find((g) => g.current)!;
    expect(alone.shown).toBe(current);
    expect(alone.planDelta).toBe(0.01);
  });

  it("searches by either input's name or family, farming by its words", () => {
    const ghost = groupWays(all, infoOf, "ghost");
    expect(ghost.direct).toBeNull();
    expect(ghost.groups.map((g) => g.key)).toEqual(["K"]);
    expect(ghost.groups[0].options).toEqual([current]);
    // The group's own shard matches all of its recipes.
    expect(groupWays(all, infoOf, "caiman").groups[0].options).toHaveLength(4);
    // Neither match is priced: by cost per shard.
    expect(groupWays(all, infoOf, "forest").groups.map((g) => g.options.map(optionKey))).toEqual([["C+Gx1"], ["K+Gx1"]]);
    expect(groupWays(all, infoOf, "Farm").direct).toBe(farm);
    expect(groupWays(all, infoOf, "baz").direct).toBe(farm);
  });

  it("shows a group's best way, priced or not, when the search drops its current one", () => {
    const { groups } = groupWays(all, infoOf, "walker");
    const k = groups.find((g) => g.key === "K")!;
    expect(k.shown).toBe(kBest);
    expect(k.current).toBeNull();
  });
});

describe("totals and counts", () => {
  it("prices making the needed shards in whole fusions (Crocodile multiplies reptile recipes), farming per shard", () => {
    expect(wayTotal(option(r("A", "B", 2), 3), 5, 1)).toBe(18); // 3 fusions × 2 shards × 3 each
    expect(wayTotal(option({ inputs: ["A", "B"], outputQuantity: 2, isReptile: true }, 3), 5, 1.2)).toBeCloseTo(3 * 3 * 2.4);
    expect(wayTotal(option(null, 4), 5, 1)).toBe(20);
    expect(wayTotal(option(r("A", "B"), 4), 0, 1)).toBeNull();
    expect(wayTotal(option(r("A", "B"), Infinity), 5, 1)).toBeNull();
  });

  it("counts the other ways listed: farming plus every recipe but the one in use", () => {
    const current = option(r("K", "A"), 10, { isCurrent: true });
    const grouped = groupWays([current, option(r("K", "B"), 11), option(r("C", "B"), 12), option(null, 20)], infoOf);
    expect(waysCount(grouped)).toBe(3);
    expect(waysCount(groupWays([current, option(r("K", "B"), 11)], infoOf, "glacite"))).toBe(1);
  });
});

describe("partnerOrder (the old dropdown order, best first)", () => {
  it("keeps only the best partner of each reptile line near the top (the lower rarity on a tie)", () => {
    const newt = option(r("G", "N1"), 5);
    const salamander = option(r("N2", "G"), 4);
    const leviathan = option(r("G", "N3"), 4);
    const viper = option(r("G", "V"), 9);
    const bunbun = option(r("G", "C"), 6);
    const ghost = option(r("G", "A"), 7, { isCurrent: true });
    // The input is cheapest first (as groupWays passes it).
    const ordered = partnerOrder([salamander, leviathan, newt, bunbun, ghost, viper], "G", infoOf);
    // Salamander and Leviathan tie at 4: Salamander (uncommon) stays; Leviathan and Newt drop to the bottom, by cost.
    expect(ordered).toEqual([salamander, bunbun, ghost, viper, leviathan, newt]);
    expect(partnerOf(salamander.recipe!, "G")).toBe("N2");
  });

  it("filters the partner list by the partner's name or family, keeping its order", () => {
    const group = groupWays([option(r("G", "N1"), 5), option(r("G", "N2"), 4), option(r("G", "C"), 6), option(r("A", "G"), 7)], infoOf).groups[0];
    expect(group.key).toBe("G");
    expect(filterPartners(group, "amph", infoOf).map((o) => partnerOf(o.recipe!, "G"))).toEqual(["N2", "N1"]);
    expect(filterPartners(group, "", infoOf)).toBe(group.options);
  });
});

describe("the engine's grouped answers (planScope groups)", () => {
  const fusion = loadFusionJson();
  const engine = new Engine(createEngineData(fusion, loadDefaultRates()));
  const PARAMS = makeParams({ hunterFortune: 153, crocodileLevel: 10, craftPenalty: 0.8 });
  const realInfo = (id: string) => fusion.shards[id] as ShardInfo | undefined;
  const answer = (shardId: string, quantity: number) => {
    const ctx = engine.context(PARAMS, []).context;
    return recipeOptions(ctx, {
      shardId,
      currentRecipe: ctx.choices.get(shardId)?.recipe ?? null,
      targets: [{ shard: shardId, quantity }],
      planScope: "groups",
    });
  };

  it.each([
    ["C1", 94, 10, 40],
    ["L6", 24, 1, 4],
    ["E30", 24, 1, 12],
  ])("%s ×%i: a few groups, each with its number, sorted by it; the chip names the best", (shard, quantity, min, max) => {
    const options = answer(shard, quantity);
    const { direct, groups } = groupWays(options, realInfo);
    expect(groups.length).toBeGreaterThanOrEqual(min);
    expect(groups.length).toBeLessThanOrEqual(max);
    for (const group of groups) {
      // Every group shows a way the engine re-planned: its best other than the one in use (the runner-up in the current one's group).
      expect(group.planDelta, group.key).not.toBeNull();
      const others = group.options.filter((o) => !o.isCurrent);
      if (others.length) expect(group.shown.unitCostWithInventory).toBe(Math.min(...others.map((o) => o.unitCostWithInventory)));
      else expect(group.shown).toBe(group.current);
      expect(group.options[0]).toBe(group.best);
    }
    for (let i = 1; i < groups.length; i++) expect(groups[i].planDelta!).toBeGreaterThanOrEqual(groups[i - 1].planDelta!);
    if (direct) expect(direct.planDelta).toBeDefined();
    // The tree's chip: the best whole-plan delta among the other ways = the top group's number (or farming's).
    const numbers = [...groups.filter((g) => !g.shown.isCurrent).map((g) => g.planDelta!), ...(direct ? [direct.planDelta!] : [])];
    if (numbers.length) {
      expect(viewWays(options)!.planDelta).toBeCloseTo(Math.min(...numbers), 9);
      expect(chipOf(options, false, true)?.delta?.text).toMatch(/ total$/);
    }
  });

  it("re-plans one picked partner on demand (planScope current)", () => {
    const ctx = engine.context(PARAMS, []).context;
    const { groups } = groupWays(answer("C1", 94), realInfo);
    const group = groups.find((g) => !g.current && g.options.length > 2)!;
    const picked = group.options[2];
    expect(picked.planDelta).toBeUndefined();
    const again = recipeOptions(ctx, { shardId: "C1", currentRecipe: picked.recipe, targets: [{ shard: "C1", quantity: 94 }], planScope: "current" });
    const delta = again.find((o) => o.isCurrent)!.planDelta!;
    expect(Number.isFinite(delta)).toBe(true);
    // Never better than the group's best way re-planned the same way.
    expect(delta).toBeGreaterThanOrEqual(group.best.planDelta! - 1e-9);
  });
});
