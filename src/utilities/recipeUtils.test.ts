import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadFusionJson } from "../test/fixtures";
import type { FusionJson, Shard } from "../types/types";
import {
  categorizeAndGroupRecipes,
  filterCategorizedRecipes,
  processOutputRecipes,
  type CategorizedRecipes,
  type GroupedRecipe,
  type PairRecipe,
} from "./recipeUtils";

/**
 * The Recipes page's grouping as it is today (S6 locks it before the page is rebuilt on it): which recipes each question
 * lists, how they are deduplicated, split into Special / ID / Chameleon Fusions and grouped into matrix, common-shard and
 * single rows, the rows' keys and the filter. Against the real shipped data, so the snapshots (counts, keys, a digest of
 * every row's members in order) move with a data update: the fusion-data bot refreshes them.
 */

const fusion = loadFusionJson();

const GROVE = "C1";
const TIAMAT = "L6";
const ANANKE = "L24";
const CHAMELEON = "L4";
const CATEGORIES = ["special", "id", "chameleon"] as const;

/** The output question's shard, as the page passes it (a Shard with its id). */
const shardOf = (id: string): Shard => ({ ...fusion.shards[id], id });

/** Today's input question (pages/RecipePage getInputRecipes): every two-input recipe that takes the shard, in data order. */
const inputRecipes = (shardId: string, data: FusionJson = fusion): PairRecipe[] => {
  const recipes: PairRecipe[] = [];
  for (const [output, byQuantity] of Object.entries(data.recipes)) {
    for (const [quantity, list] of Object.entries(byQuantity)) {
      for (const recipe of list) {
        if (recipe.length !== 2) continue;
        const [input1, input2] = recipe;
        if (input1 === shardId || input2 === shardId) recipes.push({ input1, input2, quantity: parseInt(quantity, 10), output });
      }
    }
  }
  return recipes;
};

const CASES: { name: string; recipes: () => PairRecipe[] }[] = [
  { name: "out=tiamat", recipes: () => processOutputRecipes(shardOf(TIAMAT), fusion) },
  { name: "out=grove", recipes: () => processOutputRecipes(shardOf(GROVE), fusion) },
  { name: "in=grove", recipes: () => inputRecipes(GROVE) },
  { name: "in=ananke", recipes: () => inputRecipes(ANANKE) },
  { name: "in=tiamat", recipes: () => inputRecipes(TIAMAT) },
];

/** The page's row key (pages/RecipePage `groupKey`, the mockup's too): by content, so a row keeps its state while filtering. */
const groupKey = (group: GroupedRecipe) => {
  const { input1, input2, output, quantity } = group.recipes[0];
  return `${input1}-${input2}-${output}-${quantity}-${group.recipes.length}-${group.variantLeft?.join(",") ?? ""}`;
};

/** Mirrored pairs are one recipe: output, inputs in either order, quantity (recipeUtils' dedup key). */
const recipeKey = (r: PairRecipe) => `${r.output}:${[r.input1, r.input2].sort().join("+")}x${r.quantity}`;

const kindOf = (group: GroupedRecipe) => (group.matrix ? "matrix" : group.isGroup ? "common" : "single");

/** Today's category rule: Chameleon in either input → chameleon; else 2 made → special; else id. */
const categoryOf = (r: PairRecipe) => (r.input1 === CHAMELEON || r.input2 === CHAMELEON ? "chameleon" : r.quantity === 2 ? "special" : "id");

const digest = (recipes: PairRecipe[]) =>
  createHash("sha256")
    .update(recipes.map((r) => `${r.input1}+${r.input2}=${r.quantity}${r.output}`).join(";"))
    .digest("hex")
    .slice(0, 12);

/** One line per row: its key, its kind and shape, how many recipes, and a digest of its members in order. */
const describeGroup = (group: GroupedRecipe): string => {
  const { recipes } = group;
  const shape =
    kindOf(group) === "matrix"
      ? `matrix ${group.variantLeft!.length}×${group.variantRight!.length} → ${group.output}`
      : kindOf(group) === "common"
        ? `common ${group.commonPosition}=${group.commonShard} → ${recipes[0].output}`
        : `single ${recipes[0].input1} + ${recipes[0].input2} → ${recipes[0].quantity}x ${recipes[0].output}`;
  return `${groupKey(group)} | ${shape} | ${recipes.length} | ${digest(recipes)}`;
};

const summary = (total: number, categorized: CategorizedRecipes) => ({
  recipes: total,
  rows: CATEGORIES.reduce((sum, type) => sum + categorized[type].length, 0),
  ...Object.fromEntries(
    CATEGORIES.map((type) => {
      const groups = categorized[type];
      const kinds = { matrix: 0, common: 0, single: 0 };
      for (const group of groups) kinds[kindOf(group)]++;
      return [type, { rows: groups.length, recipes: groups.reduce((sum, group) => sum + group.recipes.length, 0), ...kinds, lines: groups.map(describeGroup) }];
    }),
  ),
});

describe("processOutputRecipes (How to make X)", () => {
  it("lists every recipe that makes the shard, in data order", () => {
    for (const id of [TIAMAT, GROVE, ANANKE]) {
      const recipes = processOutputRecipes(shardOf(id), fusion);
      const expected = Object.entries(fusion.recipes[id] ?? {}).flatMap(([quantity, list]) =>
        list.map(([input1, input2]) => ({ input1, input2, quantity: parseInt(quantity, 10), output: id })),
      );
      expect(recipes, id).toEqual(expected);
    }
    expect(processOutputRecipes(shardOf(GROVE), fusion).length).toBeGreaterThan(5000);
  });
});

describe("categorizeAndGroupRecipes", () => {
  for (const { name, recipes: load } of CASES) {
    describe(name, () => {
      const recipes = load();
      const categorized = categorizeAndGroupRecipes(recipes, fusion);
      const groups = CATEGORIES.flatMap((type) => categorized[type].map((group) => ({ type, group })));

      it("keeps every recipe exactly once (mirrored pairs once), each in its category", () => {
        expect(recipes.length).toBeGreaterThan(0);
        const listed = groups.flatMap(({ group }) => group.recipes);
        const distinct = new Set(recipes.map(recipeKey));
        expect(listed.map(recipeKey).sort()).toEqual([...distinct].sort());
        // Today's data has no mirrored pairs: every recipe object is listed, once.
        expect(new Set(listed).size).toBe(listed.length);
        expect(listed.length).toBe(recipes.length);
        for (const { type, group } of groups) {
          expect(group.fusionType).toBe(type);
          for (const r of group.recipes) expect(categoryOf(r), recipeKey(r)).toBe(type);
        }
      });

      it("builds well-formed rows: matrix (both sides vary), common (one shard shared), single", () => {
        for (const { group } of groups) {
          const { recipes: members } = group;
          const output = members[0].output;
          for (const r of members) expect(r.output).toBe(output);
          switch (kindOf(group)) {
            case "matrix": {
              const left = group.variantLeft!;
              const right = group.variantRight!;
              expect(group.isGroup).toBe(true);
              expect(group.output).toBe(output);
              expect(left.length).toBeGreaterThanOrEqual(2);
              expect(right.length).toBeGreaterThanOrEqual(2);
              expect(members.length).toBeGreaterThanOrEqual(2);
              expect(left[0] <= right[0]).toBe(true);
              for (const r of members) {
                const across = (left.includes(r.input1) && right.includes(r.input2)) || (left.includes(r.input2) && right.includes(r.input1));
                expect(across, recipeKey(r)).toBe(true);
              }
              break;
            }
            case "common": {
              expect(members.length).toBeGreaterThanOrEqual(2);
              expect(group.commonShard).not.toBe("");
              const position = group.commonPosition as "input1" | "input2";
              for (const r of members) {
                expect(r[position]).toBe(group.commonShard);
                expect(r.quantity).toBe(members[0].quantity);
              }
              break;
            }
            case "single":
              expect(members).toHaveLength(1);
              expect(group).toMatchObject({ isGroup: false, commonShard: "", commonPosition: "" });
              break;
          }
        }
      });

      it("keys every row by content, uniquely, and groups the same way every time", () => {
        const keys = groups.map(({ group }) => groupKey(group));
        expect(new Set(keys).size).toBe(keys.length);
        expect(categorizeAndGroupRecipes(load(), fusion)).toEqual(categorized);
      });

      it("matches its snapshot: counts per category and kind, every row's key, shape and members", () => {
        expect(summary(recipes.length, categorized)).toMatchSnapshot();
      });
    });
  }

  it("counts a mirrored pair or a repeated recipe once, preferring Chameleon first, then the lower rarity first", () => {
    const [common, legendary] = [GROVE, TIAMAT];
    expect(fusion.shards[common].rarity).toBe("common");
    expect(fusion.shards[legendary].rarity).toBe("legendary");
    const recipes: PairRecipe[] = [
      { input1: legendary, input2: common, quantity: 1, output: ANANKE },
      { input1: common, input2: legendary, quantity: 1, output: ANANKE },
      { input1: common, input2: legendary, quantity: 1, output: ANANKE },
      { input1: GROVE, input2: CHAMELEON, quantity: 1, output: TIAMAT },
      { input1: CHAMELEON, input2: GROVE, quantity: 1, output: TIAMAT },
      // Same inputs, another quantity: another recipe.
      { input1: legendary, input2: common, quantity: 2, output: ANANKE },
    ];
    const categorized = categorizeAndGroupRecipes(recipes, fusion);
    const listed = CATEGORIES.flatMap((type) => categorized[type].flatMap((group) => group.recipes));
    expect(listed).toHaveLength(3);
    expect(listed).toContainEqual({ input1: common, input2: legendary, quantity: 1, output: ANANKE });
    expect(listed).toContainEqual({ input1: CHAMELEON, input2: GROVE, quantity: 1, output: TIAMAT });
    expect(listed).toContainEqual({ input1: legendary, input2: common, quantity: 2, output: ANANKE });
    expect(categorized.chameleon).toHaveLength(1);
    expect(categorized.special).toHaveLength(1);
    expect(categorized.id).toHaveLength(1);
  });

  it("returns empty categories for no recipes", () => {
    expect(categorizeAndGroupRecipes([], fusion)).toEqual({ special: [], id: [], chameleon: [] });
  });
});

describe("filterCategorizedRecipes", () => {
  const inGrove = categorizeAndGroupRecipes(inputRecipes(GROVE), fusion);
  const outTiamat = categorizeAndGroupRecipes(processOutputRecipes(shardOf(TIAMAT), fusion), fusion);
  const names = (r: PairRecipe) => [r.input1, r.input2, r.output].map((id) => fusion.shards[id]?.name.toLowerCase() ?? "");
  const rows = (categorized: CategorizedRecipes) => CATEGORIES.reduce((sum, type) => sum + categorized[type].length, 0);

  it("returns the same object for an empty or blank filter", () => {
    expect(filterCategorizedRecipes(inGrove, "", fusion)).toBe(inGrove);
    expect(filterCategorizedRecipes(inGrove, "   ", fusion)).toBe(inGrove);
  });

  it("keeps a whole row when any of its recipes names the text (inputs or output, any case), in order", () => {
    const partnerId = inGrove.id.flatMap((group) => group.recipes).find((r) => r.input1 !== r.input2 && r.output !== GROVE)!;
    const partner = fusion.shards[partnerId.input1 === GROVE ? partnerId.input2 : partnerId.input1].name;
    for (const text of [partner.toLowerCase(), partner.toUpperCase(), "Falc"]) {
      const filtered = filterCategorizedRecipes(inGrove, text, fusion);
      const term = text.toLowerCase();
      for (const type of CATEGORIES) {
        const kept = inGrove[type].filter((group) => group.recipes.some((r) => names(r).some((name) => name.includes(term))));
        expect(filtered[type], `${text} ${type}`).toEqual(kept);
        for (const group of filtered[type]) expect(inGrove[type]).toContain(group);
      }
      expect(rows(filtered)).toBeGreaterThan(0);
      expect(rows(filtered)).toBeLessThan(rows(inGrove));
    }
  });

  it("keeps everything for the picked shard's own name (today's rule), nothing for a name no shard has", () => {
    expect(rows(filterCategorizedRecipes(inGrove, "grove", fusion))).toBe(rows(inGrove));
    expect(rows(filterCategorizedRecipes(outTiamat, "Tiamat", fusion))).toBe(rows(outTiamat));
    expect(filterCategorizedRecipes(inGrove, "zzz", fusion)).toEqual({ special: [], id: [], chameleon: [] });
  });

  it("matches its snapshot: rows kept per category for a few filters", () => {
    const kept: Record<string, Record<string, number>> = {};
    for (const [name, categorized] of [
      ["in=grove", inGrove],
      ["out=tiamat", outTiamat],
    ] as const) {
      for (const text of ["falcon", "ghost", "owl", "a"]) {
        const filtered = filterCategorizedRecipes(categorized, text, fusion);
        kept[`${name} “${text}”`] = Object.fromEntries(CATEGORIES.map((type) => [type, filtered[type].length]));
      }
    }
    expect(kept).toMatchSnapshot();
  });
});
