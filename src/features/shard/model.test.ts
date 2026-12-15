import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { howToHuntLines, type HowToHuntRecord } from "../../data/howToHunt";
import { SHARD_SOURCES } from "../../data/shardSources";
import { createEngineData, sharedRecipes } from "../../engine/data/engineData";
import { Engine } from "../../engine/engine";
import { DataService } from "../../services/dataService";
import { effectiveRate, kuudraRate, MAX_HUNTING_FORTUNE, MAX_SAFARI_HUNTING_FORTUNE, shardSource } from "../../services/rateModel";
import { coinValueRates, loadDefaultRates, loadFusionJson, makeParams } from "../../test/fixtures";
import type { ShardDescriptions } from "../../types/shardDescription";
import type { CalculationParams } from "../../types/types";
import { compareShardKeys } from "../../utilities/shardKeys";
import {
  METHOD_WORDS,
  buildFusionLine,
  buildHeader,
  buildMarket,
  buildMarketSummary,
  buildOverview,
  buildPrice,
  buildRate,
  buildRecipes,
  buildYours,
  engineRecipe,
  orderUsedIn,
  rankRecipes,
  sheetLinks,
  stripBullet,
  type MarketSnapshot,
  type SheetData,
  type SheetRateBreakdown,
  type YouInput,
} from "./model";

const fusion = loadFusionJson();
const rates = loadDefaultRates();
const descriptions = JSON.parse(readFileSync(new URL("../../desc.json", import.meta.url), "utf8")) as ShardDescriptions;
const data: SheetData = { fusion, rates, descriptions };
const ids = Object.keys(fusion.shards);
const byInternal = (internalId: string) => ids.find((id) => fusion.shards[id].internal_id === internalId)!;

const GHOST = byInternal("SHARD_GHOST"); // epic, black hole (black-hole-limited: full Python)
const HOWLING = byInternal("SHARD_HOWLING_SPIRIT"); // black hole limited by both (Python capped)
const KRAKEN = byInternal("SHARD_KRAKEN"); // Kuudra, 505 recipes
const CHAMELEON = byInternal("SHARD_CHAMELEON");
const SAFARI = ids.find((id) => shardSource(fusion.shards[id].internal_id)?.rateMethod === "safari")!;
const SHOP = ids.find((id) => shardSource(fusion.shards[id].internal_id)?.rateMethod === "shop" && rates[id] > 0)!;
const recipeTotal = (id: string) => Object.values(fusion.recipes[id] ?? {}).reduce((sum, list) => sum + list.length, 0);
const FUSION_ONLY = ids.find((id) => !shardSource(fusion.shards[id].internal_id) && !(rates[id] > 0) && recipeTotal(id) > 0)!;

const MAXED = makeParams({
  hunterFortune: MAX_HUNTING_FORTUNE,
  safariFortune: MAX_SAFARI_HUNTING_FORTUNE,
  newtLevel: 10,
  salamanderLevel: 10,
  lizardKingLevel: 10,
  leviathanLevel: 10,
  pythonLevel: 10,
  kingCobraLevel: 10,
  seaSerpentLevel: 10,
  tiamatLevel: 10,
  crocodileLevel: 10,
  kuudraTier: "t5",
});

const asRate = (value: ReturnType<typeof buildRate>): SheetRateBreakdown => {
  expect(value?.kind).toBe("rate");
  return value as SheetRateBreakdown;
};

describe("header", () => {
  it("has the shard's facts and its attribute from desc.json", () => {
    const header = buildHeader(data, GHOST)!;
    expect(header.shard).toEqual({
      id: GHOST,
      name: "Ghost",
      family: "Cave Dweller Family",
      type: "Combat",
      rarity: "epic",
      fuse_amount: fusion.shards[GHOST].fuse_amount,
      internal_id: "SHARD_GHOST",
      rate: rates[GHOST],
    });
    expect(header.slug).toBe("ghost");
    expect(header.attribute).toEqual({ title: descriptions[GHOST].title, key: descriptions[GHOST].id });
  });

  it("has no attribute while desc.json loads; unknown ids have no header", () => {
    expect(buildHeader({ ...data, descriptions: null }, GHOST)!.attribute).toBeNull();
    expect(buildHeader(data, "nope")).toBeNull();
    expect(buildHeader(data, "constructor")).toBeNull();
  });
});

describe("overview", () => {
  it("lists how to get it as lore lines without bullets, with the methods each names", () => {
    const overview = buildOverview(data, GHOST)!;
    expect(overview.descriptionStatus).toBe("ready");
    expect(overview.description).toBe(descriptions[GHOST]);
    expect(overview.howToGet.map((line) => [line.text, line.methods])).toEqual([
      ["Catch with Pocket Black Hole.", ["black_hole"]],
      ["Charm Ghost.", ["charm"]],
    ]);
    expect(overview.howToGet[0].segments[0]).toMatchObject({ t: "Catch with " });
    expect(overview.source).toMatchObject({
      kind: "measured",
      method: "black_hole",
      methodWords: "Pocket Black Hole",
      fortune: "hunting",
      limitedBy: "black_hole",
    });
  });

  it("reads every shard's lore like data/howToHunt does, bullets stripped", () => {
    for (const id of ids) {
      const lines = buildOverview(data, id)!.howToGet;
      expect(lines.map((line) => line.text)).toEqual(howToHuntLines(descriptions[id] as unknown as HowToHuntRecord).filter(Boolean));
      for (const line of lines) {
        const first = line.segments[0];
        expect("t" in first ? first.t : "").not.toMatch(/^[\s-]/);
      }
    }
  });

  it("strips the bullet in any segment split, once", () => {
    expect(stripBullet([{ t: " " }, { t: "- ", c: "gray" }, { t: "Catch", c: "red" }])).toEqual([{ t: "Catch", c: "red" }]);
    expect(stripBullet([{ t: " - Hunted in the Park" }])).toEqual([{ t: "Hunted in the Park" }]);
    expect(stripBullet([{ t: "- " }, { t: "-5% " }])).toEqual([{ t: "-5% " }]);
    expect(stripBullet([{ t: "No bullet" }])).toEqual([{ t: "No bullet" }]);
  });

  it("is honest about loading, missing descriptions and fusion-only shards", () => {
    expect(buildOverview({ ...data, descriptions: null }, GHOST)).toMatchObject({ descriptionStatus: "loading", description: null, howToGet: [] });
    expect(buildOverview({ ...data, descriptions: {} }, GHOST)).toMatchObject({ descriptionStatus: "missing", description: null });
    expect(buildOverview(data, FUSION_ONLY)!.source).toEqual({ kind: "fusion-only" });
  });

  it("has words for every method the shard-source table uses", () => {
    for (const source of Object.values(SHARD_SOURCES)) {
      for (const method of [source.rateMethod, ...(source.alsoFrom ?? [])]) expect(METHOD_WORDS[method]).toBeTruthy();
    }
  });
});

describe("rate breakdown (Ironman)", () => {
  const PROFILES: Record<string, CalculationParams> = {
    default: makeParams(),
    maxed: MAXED,
    custom: { ...MAXED, customRates: Object.fromEntries(ids.filter((_, i) => i % 3 === 0).map((id, i) => [id, 10 + i])) },
    noBait: { ...MAXED, noWoodenBait: true, excludeChameleon: true, kuudraTier: "none" },
  };
  const STAGE_ORDER = ["base", "rate", "fortuneAdd", "fortuneMult", "fortune", "override"];

  it("recomposes every shard's rate exactly, in the rate model's order", () => {
    for (const [name, params] of Object.entries(PROFILES)) {
      for (const id of ids) {
        const section = buildRate(data, id, params)!;
        if (section.kind !== "rate") {
          expect(params.customRates[id], `${name} ${id}`).toBeUndefined();
          continue;
        }
        const expected = effectiveRate({ id, internal_id: fusion.shards[id].internal_id, rarity: fusion.shards[id].rarity }, rates[id], params);
        expect(section.rate, `${name} ${id}`).toBe(expected.rate);
        const rateRows = section.rows.filter((row) => row.stage !== "fortuneAdd" && row.stage !== "fortuneMult");
        expect(Object.is(rateRows[rateRows.length - 1].running, expected.rate), `${name} ${id} running`).toBe(true);
        const stages = section.rows.map((row) => STAGE_ORDER.indexOf(row.stage));
        expect(stages, `${name} ${id} order`).toEqual([...stages].sort((a, b) => a - b));
        const fortuneRow = section.rows.find((row) => row.stage === "fortune");
        if (fortuneRow) expect(fortuneRow.value).toBe(1 + expected.fortune / 100);
        else expect(expected.fortune === 0 || section.rate === 0).toBe(true);
      }
    }
  });

  it("black hole: Python ≈ in full where the black hole limits, capped where mob supply limits too, King Cobra on the fortune", () => {
    const ghost = asRate(buildRate(data, GHOST, MAXED));
    expect(ghost.situation).toBe("hunted");
    expect(ghost.rows.map((row) => row.id)).toEqual(["baseRate", "python", "huntingFortune", "karma", "kingCobra", "fortune"]);
    const python = ghost.rows.find((row) => row.id === "python")!;
    expect(python).toMatchObject({ label: "Python 10 (≈)", approximate: true });
    expect(python.capped).toBeUndefined();
    expect(ghost.rows.find((row) => row.id === "karma")).toMatchObject({ label: "Leviathan 10 (Excellent Karma)", value: 10, running: 191 });

    const howling = asRate(buildRate(data, HOWLING, MAXED)).rows.find((row) => row.id === "python")!;
    expect(howling).toMatchObject({ approximate: true, capped: true, value: 1.325 });
    expect(howling.label).toContain("capped: mob supply");
  });

  it("King Cobra with no fortune to multiply changes nothing (and no fortune is applied)", () => {
    const rows = asRate(buildRate(data, GHOST, makeParams({ kingCobraLevel: 10 }))).rows;
    expect(rows.find((row) => row.id === "kingCobra")).toMatchObject({ noEffect: true, running: 0 });
    expect(rows.some((row) => row.stage === "fortune")).toBe(false);
  });

  it("Kraken: Kuudra runs replace the empty base rate; no fortune; no tier = no rate", () => {
    const kraken = asRate(buildRate(data, KRAKEN, MAXED));
    expect(kraken.situation).toBe("kuudra");
    expect(kraken.rows).toEqual([
      { id: "baseRate", stage: "base", label: "Base rate", value: 0, running: 0, replaced: true },
      { id: "kraken", stage: "base", label: "Kuudra T5", value: kraken.rate, running: kraken.rate },
    ]);
    expect(kraken.rate).toBe(kuudraRate("t5", Infinity, null));
    const none = asRate(buildRate(data, KRAKEN, { ...MAXED, kuudraTier: "none" }));
    expect(none.rate).toBe(0);
    expect(none.hoursPerShard).toBe(Infinity);
  });

  it("Safari shards get only Safari Hunting Fortune; shop shards no fortune at all", () => {
    const safari = asRate(buildRate(data, SAFARI, MAXED));
    expect(safari.situation).toBe("safari");
    expect(safari.rows.filter((row) => row.stage === "fortuneAdd").map((row) => row.id)).toEqual(["safariFortune"]);
    const shop = asRate(buildRate(data, SHOP, MAXED));
    expect(shop.situation).toBe("not-hunted");
    expect(shop.methodWords).toBe("Shop");
    expect(shop.rows.map((row) => row.id)).toEqual(["baseRate"]);
    expect(shop.rate).toBe(rates[SHOP]);
  });

  it("fusion-only shards have no rate, until a custom rate (hunted, fortune on top, D15 source)", () => {
    expect(buildRate(data, FUSION_ONLY, MAXED)).toEqual({ kind: "fusion-only" });
    const custom = asRate(buildRate(data, FUSION_ONLY, { ...MAXED, customRates: { [FUSION_ONLY]: 100 } }));
    expect(custom.custom).toEqual({ rate: 100, source: "shards-page", fortuneOnTop: true });
    expect(custom.situation).toBe("hunted");
    expect(custom.rows[0]).toMatchObject({ id: "customRate", label: "Custom rate", value: 100 });
    expect(custom.defaultRate).toBe(0);
  });

  it("a custom rate on a shop shard gets no fortune on top", () => {
    expect(asRate(buildRate(data, SHOP, { ...MAXED, customRates: { [SHOP]: 2 } })).custom).toEqual({ rate: 2, source: "shards-page", fortuneOnTop: false });
  });

  it("Exclude Chameleon overrides its rate to 0", () => {
    const chameleon = asRate(buildRate(data, CHAMELEON, { ...MAXED, excludeChameleon: true }));
    expect(chameleon.excluded).toBe(true);
    expect(chameleon.rows[chameleon.rows.length - 1]).toMatchObject({ id: "chameleon", stage: "override", value: 0, running: 0 });
    expect(chameleon.rate).toBe(0);
    expect(buildRate(data, "nope", MAXED)).toBeNull();
  });
});

describe("price (Normal profile)", () => {
  const snapshot: MarketSnapshot = { instantBuy: { [GHOST]: 100 }, instantSell: { [GHOST]: 90 }, volumes: {}, books: {}, updatedAt: 1 };
  const none = { buyOrder: new Map<string, number>(), instantBuy: new Map<string, number>() };

  it("is the live price for the calculator's source, your price first", () => {
    expect(buildPrice(GHOST, "instantBuy", { status: "ready", snapshot }, none)).toEqual({
      kind: "price",
      source: "instantBuy",
      status: "ready",
      live: 100,
      custom: null,
      value: 100,
    });
    expect(buildPrice(GHOST, "buyOrder", { status: "ready", snapshot }, none).value).toBe(90);
    const mine = { ...none, buyOrder: new Map([[GHOST, 50]]) };
    expect(buildPrice(GHOST, "buyOrder", { status: "ready", snapshot }, mine)).toMatchObject({ live: 90, custom: 50, value: 50 });
  });

  it("has no live price while loading, when the Bazaar failed or the shard isn't listed", () => {
    expect(buildPrice(GHOST, "instantBuy", { status: "loading", snapshot: null }, none)).toMatchObject({ status: "loading", live: null, value: null });
    expect(buildPrice(GHOST, "instantBuy", { status: "failed", snapshot: null }, none)).toMatchObject({ status: "failed", value: null });
    expect(buildPrice(KRAKEN, "instantBuy", { status: "ready", snapshot }, none).value).toBeNull();
  });
});

describe("recipes", () => {
  const graph = sharedRecipes(fusion);

  it("made from: every recipe in data order, as the engine flattens them (amounts, output, reptile, kind)", () => {
    // One comparison per shard (131k recipes: an expect per recipe takes seconds).
    const sameFlattening = (id: string) => {
      const { madeFrom, madeFromCount } = buildRecipes(data, id)!;
      const engine = graph[id] ?? [];
      if (madeFromCount !== engine.length || madeFrom.length !== engine.length) return `${id}: ${madeFromCount} vs ${engine.length}`;
      for (let i = 0; i < engine.length; i++) {
        const recipe = madeFrom[i];
        const expected = engine[i];
        const kind = expected.inputs.includes(CHAMELEON) ? "chameleon" : expected.outputQuantity === 2 ? "special" : "id";
        const same =
          recipe.output === id &&
          recipe.inputs[0].shardId === expected.inputs[0] &&
          recipe.inputs[1].shardId === expected.inputs[1] &&
          recipe.inputs[0].amount === fusion.shards[expected.inputs[0]].fuse_amount &&
          recipe.inputs[1].amount === fusion.shards[expected.inputs[1]].fuse_amount &&
          recipe.outputQuantity === expected.outputQuantity &&
          recipe.reptile === expected.isReptile &&
          recipe.kind === kind;
        if (!same) return `${id} #${i}: ${JSON.stringify(recipe)} vs ${JSON.stringify(expected)}`;
      }
      return null;
    };
    expect(ids.map(sameFlattening).filter(Boolean)).toEqual([]);
    expect(engineRecipe(buildRecipes(data, GHOST)!.madeFrom[0])).toEqual(graph[GHOST][0]);
    expect(buildRecipes(data, KRAKEN)!.madeFromCount).toBe(505);
  });

  it("used in: every recipe that takes the shard, grouped by output", () => {
    const usedIn = (id: string) => Object.entries(graph).flatMap(([output, list]) => list.filter((r) => r.inputs.includes(id)).map((r) => ({ output, r })));
    for (const id of [GHOST, CHAMELEON, KRAKEN, ids[0]]) {
      const expected = usedIn(id);
      const recipes = buildRecipes(data, id)!;
      expect(recipes.usedInCount).toBe(expected.length);
      expect(recipes.usedIn.reduce((sum, group) => sum + group.recipes.length, 0)).toBe(expected.length);
      expect(recipes.usedInOutputs).toBe(new Set(expected.map((e) => e.output)).size);
      for (const group of recipes.usedIn) {
        for (const recipe of group.recipes) {
          expect(recipe.output).toBe(group.output);
          expect(recipe.inputs.some((input) => input.shardId === id)).toBe(true);
        }
        const partners = group.recipes.map((recipe) => (recipe.inputs[0].shardId === id ? recipe.inputs[1].shardId : recipe.inputs[0].shardId));
        expect(group.partners).toEqual([...new Set(partners)]);
        expect(group.special).toBe(group.recipes.some((recipe) => recipe.kind === "special"));
      }
    }
    expect(buildRecipes(data, GHOST)!.usedInCount).toBeGreaterThan(900);
  });

  it("orders used-in: chosen first (when known), special, rarity, most recipes", () => {
    const { usedIn } = buildRecipes(data, GHOST)!;
    const firstPlain = usedIn.findIndex((group) => !group.special);
    expect(usedIn.slice(firstPlain).every((group) => !group.special)).toBe(true);
    const last = usedIn[usedIn.length - 1].output;
    expect(orderUsedIn(fusion, usedIn, new Set([last]))[0].output).toBe(last);
  });
});

describe("engine answer (job shardSheet)", () => {
  const engine = new Engine(createEngineData(fusion, rates));
  const answer = async (shardId: string, params: CalculationParams) => {
    const { result } = await engine.run({ kind: "shardSheet", params, overrides: [], shardId });
    if (result.kind !== "shardSheet") throw new Error(result.kind);
    return result;
  };

  it("fusion line: the engine's neighbours, special first, then by rarity and number; null without any", async () => {
    const lines = await Promise.all(ids.map(async (id) => [id, (await answer(id, MAXED)).line] as const));
    let shown = 0;
    for (const [id, line] of lines) {
      const sheet = buildFusionLine(line);
      if (line.from.length + line.into.length === 0) {
        expect(sheet, id).toBeNull();
        continue;
      }
      shown++;
      for (const side of ["from", "into"] as const) {
        const list = sheet![side];
        expect(list.map((n) => `${n.edge}:${n.shardId}`).sort()).toEqual(line[side].map((n) => `${n.edge}:${n.shardId}`).sort());
        const order = list.map((n) => [n.edge === "special" ? 0 : 1, n.shardId] as const);
        expect(order).toEqual([...order].sort((a, b) => a[0] - b[0] || compareShardKeys(a[1], b[1])));
      }
    }
    expect(shown).toBeGreaterThan(100);
  });

  it("ranks every recipe and the direct way, cheapest first, the calculator's pick marked", async () => {
    const result = await answer(KRAKEN, MAXED);
    const ranking = rankRecipes(data, KRAKEN, result, false);
    expect(ranking.unit).toBe("hours");
    expect(ranking.options).toHaveLength(506);
    expect(ranking.options.filter((option) => option.chosen)).toHaveLength(1);
    expect(ranking.options[0].best).toBe(true);
    expect(ranking.options.filter((option) => option.best)).toHaveLength(1);
    for (let i = 1; i < ranking.options.length; i++) expect(ranking.options[i].unitCost).toBeGreaterThanOrEqual(ranking.options[i - 1].unitCost);
    expect(ranking.direct.recipe).toBeNull();
    expect(ranking.direct.unitCost).toBe(1 / kuudraRate("t5", Infinity, null));
    expect(ranking.minCost).toBe(result.minCost);
    const recipes = new Set(buildRecipes(data, KRAKEN)!.madeFrom.map((recipe) => recipe.key));
    for (const option of ranking.options) if (option.recipe) expect(recipes.has(option.recipe.key)).toBe(true);
  });

  it("prices in coins on a Normal profile, and knows which outputs the shard's pick feeds", async () => {
    const coin = makeParams({ rateAsCoinValue: true, customRates: coinValueRates() });
    const ranking = rankRecipes(data, GHOST, await answer(GHOST, coin), true);
    expect(ranking.unit).toBe("coins");
    expect(ranking.direct.unitCost).toBe(coinValueRates()[GHOST]);
    const result = await answer(GHOST, coin);
    expect([...ranking.chosenUses]).toEqual(result.chosenUses);
  });
});

describe("market", () => {
  const BAZAAR_URL = "https://api.hypixel.net/v2/skyblock/bazaar";
  const SNAPSHOT = readFileSync(new URL("../../test/bazaar/bazaar-snapshot-2026-12-05.json", import.meta.url), "utf8");
  const fallbackFetch = globalThis.fetch;
  beforeAll(() => {
    vi.stubGlobal("fetch", (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === BAZAAR_URL) return new Response(SNAPSHOT, { headers: { "content-type": "application/json" } });
      return fallbackFetch(input, init);
    }) as typeof fetch);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  const load = async (): Promise<MarketSnapshot> => {
    const ds = DataService.getInstance();
    const [instantBuy, instantSell, volumes, books, updatedAt] = await Promise.all([
      ds.loadShardCosts(true),
      ds.loadShardCosts(false),
      ds.loadShardVolumes(),
      ds.loadShardOrderBooks(),
      ds.loadBazaarUpdatedAt(),
    ]);
    return { instantBuy, instantSell, volumes, books, updatedAt };
  };
  const prices = (id: string) => ({ buyOrder: new Map([[id, 1234]]), instantBuy: new Map<string, number>() });

  it("summarises a listed shard: instant prices, spread, volumes, the top of the book, your prices", async () => {
    const snapshot = await load();
    const listed = ids.find((id) => snapshot.books[id]?.sellOffers.length && snapshot.books[id]?.buyOrders.length)!;
    const summary = buildMarketSummary(listed, snapshot, prices(listed))!;
    expect(summary.instantBuy).toBe(snapshot.instantBuy[listed]);
    expect(summary.instantSell).toBe(snapshot.instantSell[listed]);
    expect(summary.spread!.coins).toBe(summary.instantBuy! - summary.instantSell!);
    expect(summary.spread!.fraction).toBe((summary.instantBuy! - summary.instantSell!) / summary.instantSell!);
    expect(summary.volume).toEqual(snapshot.volumes[listed]);
    expect(summary.book.sellOffers).toEqual(snapshot.books[listed].sellOffers.slice(0, 5));
    expect(summary.book.depth.buyOrders).toBe(snapshot.books[listed].buyOrders.length);
    expect(summary.updatedAt).toBe(snapshot.updatedAt);
    expect(summary.overrides).toEqual({ buyOrder: 1234, instantBuy: null });
    expect(buildMarket(listed, { status: "ready", snapshot }, prices(listed))).toMatchObject({ status: "ready", reason: null });
  });

  it("says why there is no summary: loading, Bazaar failed, not listed", async () => {
    const snapshot = await load();
    const unlisted = ids.find((id) => !(id in snapshot.books) && !(id in snapshot.instantBuy) && !(id in snapshot.volumes));
    if (unlisted) expect(buildMarket(unlisted, { status: "ready", snapshot }, prices("x"))).toEqual({ status: "ready", summary: null, reason: "not-listed" });
    expect(buildMarket("nope", { status: "ready", snapshot }, prices("x"))).toEqual({ status: "ready", summary: null, reason: "not-listed" });
    expect(buildMarket(GHOST, { status: "loading", snapshot: null }, prices(GHOST))).toEqual({ status: "loading", summary: null, reason: null });
    expect(buildMarket(GHOST, { status: "failed", snapshot: null }, prices(GHOST))).toEqual({ status: "failed", summary: null, reason: "bazaar-failed" });
  });
});

describe("yours", () => {
  const you = (patch: Partial<YouInput> = {}): YouInput => ({
    inventory: new Map(),
    ownedAttributes: new Map(),
    disabledShards: new Set(),
    customRates: {},
    customPrices: { buyOrder: new Map(), instantBuy: new Map() },
    ...patch,
  });

  it("owned, fused → level, what is left to max (the quantity Calculate carries, like the calculator's picker)", () => {
    const yours = buildYours(data, GHOST, you({ inventory: new Map([[GHOST, 37]]), ownedAttributes: new Map([[GHOST, 9]]) }))!;
    expect(yours).toMatchObject({ owned: 37, fused: 9, level: 5, maxFused: 32, toMax: 23, maxed: false, calculateQuantity: 23, excluded: false });
    // Nothing fused: the full max, as remainingToMax gives the picker.
    expect(buildYours(data, GHOST, you())).toMatchObject({ fused: 0, level: 0, toMax: 32, calculateQuantity: 32 });
    expect(buildYours(data, GHOST, you({ ownedAttributes: new Map([[GHOST, 31]]) }))).toMatchObject({ toMax: 1, calculateQuantity: 1 });
    // Maxed (exactly or above the cap): no quantity in the link.
    for (const fused of [32, 40]) {
      expect(buildYours(data, GHOST, you({ ownedAttributes: new Map([[GHOST, fused]]) }))).toMatchObject({
        level: 10,
        toMax: 0,
        maxed: true,
        calculateQuantity: null,
      });
    }
  });

  it("excluded, your rate and your prices", () => {
    const yours = buildYours(
      data,
      GHOST,
      you({ disabledShards: new Set([GHOST]), customRates: { [GHOST]: 900 }, customPrices: { buyOrder: new Map([[GHOST, 5]]), instantBuy: new Map() } }),
    )!;
    expect(yours.excluded).toBe(true);
    expect(yours.customRate).toEqual({ rate: 900, defaultRate: rates[GHOST] });
    expect(yours.customPrices).toEqual({ buyOrder: 5, instantBuy: null });
    expect(buildYours(data, "nope", you())).toBeNull();
  });

  it("links carry the shard as a slug (and the quantity left to max)", () => {
    expect(sheetLinks(buildHeader(data, GHOST)!.shard, 23)).toEqual({
      calculate: "/?shard=ghost&qty=23",
      recipes: "/recipes?out=ghost",
      usedIn: "/recipes?in=ghost",
      fusionLine: "/fusion-lines?shard=ghost",
      market: "/profits?shard=ghost",
      depthChart: "/profits?shard=ghost&book=1",
      page: "/shards/ghost",
    });
    expect(sheetLinks({ name: "Ghost" }).calculate).toBe("/?shard=ghost");
    const linkFor = (fused: number) =>
      sheetLinks({ name: "Ghost" }, buildYours(data, GHOST, you({ ownedAttributes: new Map([[GHOST, fused]]) }))!.calculateQuantity).calculate;
    expect([linkFor(0), linkFor(9), linkFor(32)]).toEqual(["/?shard=ghost&qty=32", "/?shard=ghost&qty=23", "/?shard=ghost"]);
  });
});
