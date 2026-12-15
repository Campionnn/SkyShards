import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_PROFIT_SETTINGS, type ProfitSettings } from "../components/profit/profitSettings";
import {
  chainModel as chainTable,
  farmFusionModel as farmFusionTable,
  farmingModel as farmingTable,
  flipModel as flipTable,
  fusionModel as fusionTable,
  inventoryModel as inventoryTable,
  type TableModel,
} from "../components/profit/tableModels";
import { PAGE_SIZE, filterRows, sortRowsBy } from "../components/profit/tableState";
import { computeView, createProfitServer, type ProfitResponse, type ViewQuery } from "../components/profit/tableView";
import { TAX_PRESETS, taxMultiplierFrom } from "../components/profit/tax";
import type { Loaded } from "../components/profit/types";
import { COLUMN_SPECS } from "../features/profits/columnSpecs";
import type { CalculationFormData } from "../schemas";
import { loadFusionJson } from "../test/fixtures";
import type { ElectionData } from "../types/hypixelApiTypes";
import type { Data } from "../types/types";
import { buildCalculationParams } from "./calculationParams";
import { CalculationService } from "./calculationService";
import type { ChainRow } from "./chainProfit";
import { DataService } from "./dataService";
import { calculateMultipliers } from "./fusionMath";
import {
  farmingCosts,
  marketPrices,
  type FarmFusionRow,
  type FarmingRow,
  type FlipRow,
  type FusionRow,
  type InventoryRow,
  type MarketSettings,
} from "./profitCalculator";

/*
 * Golden rows of the Profits page on a committed, trimmed REAL Bazaar snapshot
 * (src/test/bazaar/bazaar-snapshot-2026-12-05.json: shard products only, top 5 order-book
 * levels per side, which covers every order-book walk at the default 10 % market share).
 *
 * The snapshot goes through the page's own load path: DataService fetches it (fetch is stubbed
 * for the Bazaar URL only), CalculationService builds the Ironman rates from the real
 * public/*.json, the market is assembled exactly like ProfitPage.tsx:121-182, and each tab is
 * built, filtered and sorted with its TableModel and the tableState helpers like the page (since P6.4 in the profit worker).
 * The snapshots are the first page (PAGE_SIZE rows) a player sees with the default filters.
 *
 * These pin TODAY's numbers, including behaviour the review in
 * research/revamp-audit/pages-audit.md §1.5 flags as wrong. P6 fixes are expected to change those
 * snapshots: review the diff, then update it in the same commit as the fix. Fixed so far: A1
 * (chains blind spot), A3 (chain liquidity), A4 (chain loops), A5 (one batch model), B1 (overrides
 * only on buying), B3 (fill time at your market share), B5 (Kuudra key cost).
 * Like the engine goldens they also move with public/fusion-data.json (update-fusions.yml
 * refreshes every __snapshots__ folder under src/ on a data sync).
 */

const BAZAAR_URL = "https://api.hypixel.net/v2/skyblock/bazaar";
const BAZAAR_SNAPSHOT = readFileSync(new URL("../test/bazaar/bazaar-snapshot-2026-12-05.json", import.meta.url), "utf8");

const fallbackFetch = globalThis.fetch;
beforeAll(() => {
  vi.stubGlobal("fetch", (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === BAZAAR_URL) return new Response(BAZAAR_SNAPSHOT, { headers: { "content-type": "application/json" } });
    return fallbackFetch(input, init);
  }) as typeof fetch);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

/** CalculatorStateContext's DEFAULT_FORM (not exported): a fresh visitor's calculator settings. */
const DEFAULT_FORM: CalculationFormData = {
  shard: "",
  quantity: 1,
  hunterFortune: 0,
  excludeChameleon: false,
  frogBonus: false,
  newtLevel: 0,
  salamanderLevel: 0,
  lizardKingLevel: 0,
  leviathanLevel: 0,
  pythonLevel: 0,
  kingCobraLevel: 0,
  seaSerpentLevel: 0,
  tiamatLevel: 0,
  crocodileLevel: 0,
  kuudraTier: "none",
  moneyPerHour: Infinity,
  customKuudraTime: false,
  kuudraTimeSeconds: null,
  noWoodenBait: false,
  ironManView: true,
  instantBuyPrices: false,
  craftPenalty: 0.8,
  materialsOnly: false,
  selectedShardKeys: [],
  shardQuantities: [],
};

/** Shards by internal id, so the scenarios survive display-id renumbering in data syncs. */
const ID_BY_INTERNAL_ID = new Map(Object.entries(loadFusionJson().shards).map(([id, shard]) => [shard.internal_id, id]));
const idOf = (internalId: string): string => {
  const id = ID_BY_INTERNAL_ID.get(internalId);
  if (!id) throw new Error(`No shard with internal id ${internalId} in fusion-data.json`);
  return id;
};

/** A fixed inventory: stacks of several sizes, one shard that isn't on the Bazaar (Rainbug). */
const INVENTORY: [internalId: string, owned: number][] = [
  ["SHARD_SALMON", 640],
  ["SHARD_BAMBULEAF", 64],
  ["SHARD_BAMBLOOM", 10],
  ["SHARD_WIKI_TIKI", 3],
  ["SHARD_ABYSSAL_LANTERN", 2],
  ["SHARD_KRAKEN", 1],
  ["SHARD_RAINBUG", 5],
];

const DERPY: ElectionData = { success: true, mayor: { name: "Derpy", perks: [{ name: "QUAD TAXES!!!" }] } };

interface Scenario {
  form?: Partial<CalculationFormData>;
  settings?: Partial<ProfitSettings>;
  election?: ElectionData;
  /** Shards-page price overrides by internal id, per stored side (custom_prices_instant_buy / custom_prices_buy_order). */
  overrides?: { instantBuy?: Record<string, number>; buyOrder?: Record<string, number> };
}

const overrideMap = (byInternalId: Record<string, number> | undefined) =>
  new Map(Object.entries(byInternalId ?? {}).map(([internalId, price]) => [idOf(internalId), price]));

/** ProfitPage.tsx's load effect and tax without React: the same calls in the same order; overrides come from the scenario instead of localStorage. */
const loadScenario = async (scenario: Scenario): Promise<{ loaded: Loaded; market: MarketSettings; settings: ProfitSettings }> => {
  const form = { ...DEFAULT_FORM, ...scenario.form };
  const settings: ProfitSettings = { ...DEFAULT_PROFIT_SETTINGS, ...scenario.settings };
  const { buyMode, sellMode, useOverrides } = settings;
  const params = await buildCalculationParams({ ...form, ironManView: true, moneyPerHour: Infinity }, {}, new Map());
  const dataService = DataService.getInstance();
  const [data, sellOfferPrices, buyOrderPrices, volumes, orderBooks, updatedAt] = await Promise.all([
    CalculationService.getInstance().parseData(params),
    dataService.loadShardCosts(true),
    dataService.loadShardCosts(false),
    dataService.loadShardVolumes(),
    dataService.loadShardOrderBooks(),
    dataService.loadBazaarUpdatedAt(),
  ]);
  const overrides = useOverrides
    ? { instantBuy: overrideMap(scenario.overrides?.instantBuy), buyOrder: overrideMap(scenario.overrides?.buyOrder) }
    : { instantBuy: new Map<string, number>(), buyOrder: new Map<string, number>() };
  const loaded: Loaded = {
    data,
    ...marketPrices({ sellOffer: sellOfferPrices, buyOrder: buyOrderPrices }, overrides, buyMode, sellMode),
    volumes,
    orderBooks,
    crocodileMultiplier: calculateMultipliers(params).crocodileMultiplier,
    crocodileLevel: params.crocodileLevel,
    farmCosts: farmingCosts(params.kuudraTier),
    updatedAt,
    inventory: new Map(INVENTORY.map(([internalId, owned]) => [idOf(internalId), owned])),
  };
  const taxMultiplier = settings.applyMayorTax ? taxMultiplierFrom(scenario.election ?? null) : 1;
  const market: MarketSettings = {
    buyMode,
    sellMode,
    taxPercent: Math.min(settings.taxPercent * taxMultiplier, 100),
    marketShare: settings.marketSharePercent / 100,
  };
  return { loaded, market, settings };
};

// ─── Compact row lines ───

/** 8 significant figures: a real change shows, float reassociation mostly doesn't. */
const n = (value: number | null): string => (value === null ? "null" : Number.isFinite(value) ? String(Number(value.toPrecision(8))) : String(value));
const name = (data: Data, id: string | null) => (id === null ? "-" : (data.shards[id]?.name ?? id));
/** The shard a row is about, with its id. */
const subject = (data: Data, id: string) => `${name(data, id)} (${id})`;

const farmingLine = (data: Data, r: FarmingRow) =>
  `${subject(data, r.shardId)}: rate ${n(r.rate)}, price ${n(r.price)}${r.farmCost ? `, farmCost ${n(r.farmCost)}` : ""}, vol ${n(r.volume)}, ` +
  `realistic/h ${n(r.realisticCoinsPerHour)}, ` +
  `realPrice ${n(r.realPrice)}, real/h ${n(r.realCoinsPerHour)}, max/h ${n(r.coinsPerHour)}, competitors ${r.competitors}, sellH ${n(r.sellHours)}`;

const fusionLine = (data: Data, r: FusionRow) =>
  `${r.inputAmounts[0]} ${name(data, r.inputs[0])} + ${r.inputAmounts[1]} ${name(data, r.inputs[1])} -> ${n(r.outputQuantity)} ${subject(data, r.outputId)}: ` +
  `cost ${n(r.cost)}, value ${n(r.revenue)}, profit ${n(r.profit)}, vol ${n(r.volume)}, max/h ${n(r.fusionsPerHour)}, ` +
  `realProfit ${n(r.realProfit)}, realMax/h ${n(r.realFusionsPerHour)}, realProfit/h ${n(r.realProfitPerHour)}, fillH ${n(r.fillHours)}, ` +
  `spread ${n(r.maxSpread)}, instant ${n(r.instantProfit)}, patient ${n(r.patientProfit)}`;

/**
 * `shoppingList` is the batch's materials at the buy prices (what the shopping list in a row's
 * details totals); `x10` sells what the batch's whole fusions make (`made` when that isn't 10)
 * and pays the shopping list (pages-audit A5).
 */
const chainLine = (loaded: Loaded) => (r: ChainRow) => {
  const { data } = loaded;
  const [a, b] = r.recipe.inputs;
  const shoppingList = [...r.materials].reduce((sum, [id, amount]) => sum + amount * (loaded.buyPrices[id] ?? 0), 0);
  const made = r.batchShards === 10 ? "" : ` (made ${n(r.batchShards)})`;
  return (
    `${subject(data, r.outputId)} <- ${data.shards[a]?.fuse_amount} ${name(data, a)} + ${data.shards[b]?.fuse_amount} ${name(data, b)} x${n(r.outputQuantity)}: ` +
    `steps ${r.depth}, cost/shard ${n(r.costPerShard)}, price ${n(r.price)}, profit ${n(r.profit)}, x10 ${n(r.batchProfit)}${made}, shoppingList ${n(shoppingList)}, ` +
    `fusions ${r.fusionsPerBatch}, materials ${r.materials.size}, vol ${n(r.volume)}, max/h ${n(r.shardsPerHour)}, profit/h ${n(r.profitPerHour)}, ` +
    `fillH ${n(r.fillHours)}, spread ${n(r.maxSpread)}, override ${r.usesOverride}`
  );
};

const flipLine = (data: Data, r: FlipRow) =>
  `${subject(data, r.shardId)}: buy ${n(r.buyOrder)}, sell ${n(r.sellOffer)}, profit ${n(r.profit)}, vol ${n(r.volume)}, flips/h ${n(r.flipsPerHour)}, ` +
  `profit/h ${n(r.profitPerHour)}, profit10% ${n(r.tenPercentProfit)}, orders ${r.buyOrderCount}/${r.sellOfferCount}, fillH ${n(r.fillHours)}`;

const farmFusionLine = (data: Data, r: FarmFusionRow) =>
  `${r.boughtAmount} ${name(data, r.boughtId)} + ${r.farmedAmount} ${name(data, r.farmedId)} (farmed) -> ${n(r.outputQuantity)} ${subject(data, r.outputId)}: ` +
  `farm/h ${n(r.farmRate)}, sellValue ${n(r.sellValue)}, buyCost ${n(r.boughtCost)}, value ${n(r.revenue)}, gain ${n(r.gain)}, vol ${n(r.volume)}, ` +
  `fusions/h ${n(r.fusionsPerHour)}, gain/h ${n(r.gainPerHour)}, spread ${n(r.maxSpread)}`;

const inventoryLine = (data: Data, r: InventoryRow) =>
  `${subject(data, r.shardId)}: owned ${r.owned}, price ${n(r.price)}, value ${n(r.value)}, realPrice ${n(r.realPrice)}, realValue ${n(r.realValue)}, ` +
  `vol ${n(r.volume)}, sellH ${n(r.sellHours)}`;

// ─── What ActiveTable shows ───

type ScenarioState = Awaited<ReturnType<typeof loadScenario>>;

/**
 * The page's first page (before P6.2: ActiveTable.tsx) with no search, "Only profitable" on (its default) and the scenario's
 * filters, sorted by the tab's default column. `filters: false` shows every row, as with the
 * filters switched off (for pinning one particular row).
 */
const firstPage = <R extends { volume: number }>(
  config: TableModel<R>,
  { loaded, market, settings }: ScenarioState,
  line: (row: R) => string,
  { limit = PAGE_SIZE, where = () => true, filters = true }: { limit?: number; where?: (row: R) => boolean; filters?: boolean } = {},
): string[] => {
  const rows = config.rows(loaded, market);
  const lowerNames = new Map(Object.entries(loaded.data.shards).map(([id, shard]) => [id, shard.name.toLowerCase()]));
  const filtered = filterRows(rows, config, {
    query: "",
    lowerNames,
    onlyProfitable: filters && config.profitOf !== undefined,
    minVolume: filters ? settings.minVolume : 0,
    maxSpreadPercent: filters && config.spreadOf ? settings.maxSpreadPercent : 0,
  }).filter(where);
  const sortKey = config.sortKeys[config.initialSort];
  const sorted = sortRowsBy(filtered, "desc", (row) => sortKey(row, loaded.data));
  return [
    `${config.id}: ${rows.length} rows, ${filtered.length} shown, sorted by ${config.initialSort} desc (tax ${market.taxPercent} %, share ${market.marketShare})`,
    ...sorted.slice(0, limit).map(line),
  ];
};

type Tab = "farming" | "fusions" | "chains" | "flips" | "farmFusions" | "inventory";

const TAB_VIEWS: Record<Tab, (s: ScenarioState, limit: number) => string[]> = {
  farming: (s, limit) => firstPage(farmingTable, s, (r) => farmingLine(s.loaded.data, r), { limit }),
  fusions: (s, limit) => firstPage(fusionTable, s, (r) => fusionLine(s.loaded.data, r), { limit }),
  chains: (s, limit) => firstPage(chainTable, s, chainLine(s.loaded), { limit }),
  flips: (s, limit) => firstPage(flipTable, s, (r) => flipLine(s.loaded.data, r), { limit }),
  farmFusions: (s, limit) => firstPage(farmFusionTable, s, (r) => farmFusionLine(s.loaded.data, r), { limit }),
  inventory: (s, limit) => firstPage(inventoryTable, s, (r) => inventoryLine(s.loaded.data, r), { limit }),
};

/** Loads a scenario once for the tests of the surrounding describe. */
const useScenario = (definition: Scenario) => {
  const state = {} as { current: ScenarioState };
  beforeAll(async () => {
    state.current = await loadScenario(definition);
  });
  return state;
};

/** One describe per scenario; each tab's first page is one snapshot. */
const scenario = (title: string, definition: Scenario, tabs: Partial<Record<Tab, number>>) =>
  describe(title, () => {
    const state = useScenario(definition);
    for (const [tab, limit] of Object.entries(tabs) as [Tab, number][]) {
      it(`${tab} (top ${limit})`, () => {
        expect(TAB_VIEWS[tab](state.current, limit)).toMatchSnapshot();
      });
    }
  });

// ─── The goldens ───

describe("fixture", () => {
  it("is the trimmed 2026-12-05 snapshot, read through DataService", async () => {
    const dataService = DataService.getInstance();
    const [updatedAt, books, volumes, sellOffer, buyOrder] = await Promise.all([
      dataService.loadBazaarUpdatedAt(),
      dataService.loadShardOrderBooks(),
      dataService.loadShardVolumes(),
      dataService.loadShardCosts(true),
      dataService.loadShardCosts(false),
    ]);
    expect(updatedAt === null ? null : new Date(updatedAt).toISOString()).toBe("2026-12-05T19:20:56.793Z");
    expect({
      books: Object.keys(books).length,
      volumes: Object.keys(volumes).length,
      sellOfferPrices: Object.keys(sellOffer).length,
      buyOrderPrices: Object.keys(buyOrder).length,
    }).toMatchSnapshot();
    // Hypixel names the sides from the order's point of view (dataService.ts:209-214): buy_summary
    // holds the sell offers (cheapest first), sell_summary the buy orders (highest first).
    const wikiTiki = idOf("SHARD_WIKI_TIKI");
    expect(books[wikiTiki].sellOffers[0].price).toBeGreaterThan(books[wikiTiki].buyOrders[0].price);
    expect(sellOffer[wikiTiki]).toBe(books[wikiTiki].sellOffers[0].price);
    expect(buyOrder[wikiTiki]).toBe(books[wikiTiki].buyOrders[0].price);
  });

  it("uses the Bazaar tax presets 1.25 % − 0.125 % per Bazaar Flipper level, ×4 under Derpy", () => {
    expect(TAX_PRESETS.map((preset) => preset.percent)).toEqual([1.25, 1.125, 1]);
    expect(taxMultiplierFrom(DERPY)).toBe(4);
  });
});

scenario(
  "defaults: instant buy, instant sell, 1.25 % tax, 10 % share",
  {},
  { farming: 25, fusions: 25, chains: 25, flips: 25, farmFusions: 25, inventory: 25 },
);

describe("sorting by any column (defaults, no filters)", () => {
  const state = useScenario({});

  /**
   * The first rows (by row key) each sortable column puts on top, both ways: pins every column's sort key. Columns in
   * the tables' own order (COLUMN_SPECS: today's column lists), sortable when the model has a sort key for them.
   */
  const sortTops = <R extends { volume: number }>(config: TableModel<R>): string[] => {
    const { loaded, market } = state.current;
    const rows = config.rows(loaded, market);
    return COLUMN_SPECS[config.id]
      .filter((column) => Object.hasOwn(config.sortKeys, column.id))
      .map((column) => {
        const sortKey = config.sortKeys[column.id];
        const top = (direction: "asc" | "desc", count: number) =>
          sortRowsBy(rows, direction, (row) => sortKey(row, loaded.data))
            .slice(0, count)
            .map(config.rowKey)
            .join(", ");
        return `${column.id}: desc ${top("desc", 3)} | asc ${top("asc", 2)}`;
      });
  };

  it.each(["farming", "fusions", "chains", "flips", "farmFusions", "inventory"] as const)(
    "%s",
    (tab) => {
      const config = {
        farming: farmingTable,
        fusions: fusionTable,
        chains: chainTable,
        flips: flipTable,
        farmFusions: farmFusionTable,
        inventory: inventoryTable,
      }[tab] as unknown as TableModel<{ volume: number }>;
      expect(sortTops(config)).toMatchSnapshot();
      // 130,000+ rows sorted both ways by every column: ~2 s alone, more under the full suite's parallel load.
    },
    30_000,
  );
});

// Before A1 was fixed, the chains tab missed outputs here whose buy-order price is below their best
// fusion cost even when a sell offer makes them profitable (see "chains blind spot").
// Flips don't depend on the Buy/Sell modes, so they are only pinned with the defaults.
scenario(
  "patient: buy order, sell offer",
  { settings: { buyMode: "order", sellMode: "offer" } },
  { farming: 10, fusions: 25, chains: 25, farmFusions: 10, inventory: 25 },
);
scenario("instant buy, sell offer", { settings: { sellMode: "offer" } }, { fusions: 10, chains: 10 });
scenario("buy order, instant sell", { settings: { buyMode: "order" } }, { fusions: 10, chains: 10 });

scenario("Bazaar Flipper II: 1 % tax", { settings: { taxPercent: 1 } }, { fusions: 10, chains: 10, flips: 10, farmFusions: 10 });
scenario("Derpy's QUAD TAXES: 1.25 % × 4", { election: DERPY }, { fusions: 10, chains: 10, flips: 10, farmFusions: 10 });
scenario("Derpy's QUAD TAXES switched off", { election: DERPY, settings: { applyMayorTax: false } }, { flips: 3 });

describe("chains blind spot (pages-audit A1)", () => {
  /** Outputs with a profitable one-step fusion (Fusions tab, no filters) but no Fusion chains row. */
  const blindSpot = async (settings: Partial<ProfitSettings>) => {
    const { loaded, market } = await loadScenario({ settings });
    const chainOutputs = new Set(chainTable.rows(loaded, market).map((row) => row.outputId));
    const missing = new Map<string, number>();
    for (const row of fusionTable.rows(loaded, market)) {
      if (row.profit > 0 && !chainOutputs.has(row.outputId)) missing.set(row.outputId, (missing.get(row.outputId) ?? 0) + 1);
    }
    return {
      chainRows: chainOutputs.size,
      outputsWithoutChainRow: missing.size,
      profitableFusionsForThem: [...missing.values()].reduce((sum, count) => sum + count, 0),
      outputs: [...missing.keys()].map((id) => name(loaded.data, id)).sort(),
    };
  };

  // 0 in every mode since chains fuse the result even when buying it is cheaper. Before that fix,
  // Buy order + Sell offer missed 22 outputs (1,112 profitable fusions): an output's buy price
  // (its bid) could be below a fusion cost that its sale price (its ask) still beat.
  it.each([
    ["instant", "instant"],
    ["instant", "offer"],
    ["order", "instant"],
    ["order", "offer"],
  ] as const)("buy %s, sell %s", async (buyMode, sellMode) => {
    expect(await blindSpot({ buyMode, sellMode })).toMatchSnapshot();
  });
});

describe("Crocodile 10 (reptile output x1.2)", () => {
  const state = useScenario({ form: { crocodileLevel: 10 } });

  it("reptile fusions (top 10)", () => {
    const s = state.current;
    const reptile = (r: FusionRow) => !Number.isInteger(r.outputQuantity);
    expect(firstPage(fusionTable, s, (r) => fusionLine(s.loaded.data, r), { limit: 10, where: reptile })).toMatchSnapshot();
  });

  it("chains (top 10)", () => {
    expect(TAB_VIEWS.chains(state.current, 10)).toMatchSnapshot();
  });
});

describe("Kraken with Kuudra T5 (pages-audit B5)", () => {
  // The Farming rate comes from Kuudra run times (1.5 Kraken per T5 run, 43.2/h) and every run's
  // key (2.328 M) is charged per shard: 1.552 M per Kraken, more than it sells for. The calculator's
  // Money per Hour (which turns key costs into time) is ignored here, so they count only once.
  it.each([
    ["default Money per Hour", Infinity],
    ["Money per Hour 50 M", 50_000_000],
  ])("farming row, %s", async (_, moneyPerHour) => {
    const s = await loadScenario({ form: { kuudraTier: "t5", moneyPerHour } });
    const kraken = idOf("SHARD_KRAKEN");
    expect(firstPage(farmingTable, s, (r) => farmingLine(s.loaded.data, r), { where: (r) => r.shardId === kraken })).toMatchSnapshot();
  });
});

describe("price overrides (pages-audit B1)", () => {
  // Shards-page overrides mean "what I pay" per calculator price source: instant buy, or buy order.
  // They only replace the buying price of their own source; sales always use the live Bazaar.
  // (Before that fix, a buy-order override became an instant-SELL price, and an instant-buy
  // override a sell-OFFER price.)
  const overrides = { instantBuy: { SHARD_BAMBULEAF: 1 }, buyOrder: { SHARD_BAMBLOOM: 1_000_000 } };

  it.each([
    ["instant", "instant"],
    ["order", "offer"],
  ] as const)("buy %s, sell %s", async (buyMode, sellMode) => {
    const s = await loadScenario({ settings: { buyMode, sellMode }, overrides });
    const { data } = s.loaded;
    const bambloom = idOf("SHARD_BAMBLOOM");
    const bambuleaf = idOf("SHARD_BAMBULEAF");
    const touchesOverride = (r: FusionRow) => r.outputId === bambloom || r.inputs.includes(bambuleaf);
    expect({
      buyOverrides: [...s.loaded.buyOverrides].map((id) => name(data, id)),
      farming: firstPage(farmingTable, s, (r) => farmingLine(data, r), { where: (r) => r.shardId === bambuleaf, filters: false }),
      fusions: firstPage(fusionTable, s, (r) => fusionLine(data, r), { limit: 5, where: touchesOverride, filters: false }),
      chain: firstPage(chainTable, s, chainLine(s.loaded), { where: (r) => r.outputId === bambloom, filters: false }),
      // Flips never use overrides.
      flip: firstPage(flipTable, s, (r) => flipLine(data, r), { where: (r) => r.shardId === bambloom, filters: false }),
    }).toMatchSnapshot();
  });
});

describe("profit worker (P6.2): the same rows as building them on the page", () => {
  const state = useScenario({});
  const patient = useScenario({ settings: { buyMode: "order", sellMode: "offer" } });
  const TABS = { farming: farmingTable, fusions: fusionTable, chains: chainTable, flips: flipTable, farmFusions: farmFusionTable, inventory: inventoryTable };

  /** What the worker answers for a tab with the page's default filters. */
  const viewOf = (s: ScenarioState, tab: keyof typeof TABS, extra: Partial<ViewQuery> = {}) =>
    computeView(s.loaded, {
      tab,
      settings: s.market,
      query: "",
      onlyProfitable: true,
      minVolume: s.settings.minVolume,
      maxSpreadPercent: s.settings.maxSpreadPercent,
      sort: undefined,
      limit: PAGE_SIZE,
      ...extra,
    });

  it.each(Object.keys(TABS) as (keyof typeof TABS)[])("%s, defaults and Buy order + Sell offer", (tab) => {
    for (const s of [state.current, patient.current]) {
      const config = TABS[tab] as unknown as TableModel<{ volume: number }>;
      const page = firstPage(config, s, config.rowKey);
      const view = viewOf(s, tab);
      expect(view.rows.map((row) => config.rowKey(row as { volume: number }))).toEqual(page.slice(1));
      expect(page[0]).toContain(`${view.total} rows, ${view.shown} shown`);
    }
  });

  it("applies a search, a saved sort and the filters being off like the page", () => {
    const s = state.current;
    const config = fusionTable;
    const rows = config.rows(s.loaded, s.market);
    const lowerNames = new Map(Object.entries(s.loaded.data.shards).map(([id, shard]) => [id, shard.name.toLowerCase()]));
    const filtered = filterRows(rows, config, { query: "salmon", lowerNames, onlyProfitable: false, minVolume: 0, maxSpreadPercent: 0 });
    const expected = sortRowsBy(filtered, "asc", (row) => config.sortKeys.cost(row, s.loaded.data)).slice(0, 10);
    const view = viewOf(s, "fusions", {
      query: "  Salmon ",
      onlyProfitable: false,
      maxSpreadPercent: 0,
      sort: { column: "cost", direction: "asc" },
      limit: 10,
    });
    expect(view.rows).toEqual(expected);
    expect(view.shown).toBe(filtered.length);
    // A saved sort on a column that no longer exists falls back to the tab's default.
    expect(viewOf(s, "fusions", { sort: { column: "removed", direction: "asc" } }).sort).toEqual({ column: "realProfitPerHour", direction: "desc" });
  });

  it("answers only the newest of the views that queued up, and builds chain trees", () => {
    const responses: ProfitResponse[] = [];
    const scheduled: (() => void)[] = [];
    const server = createProfitServer(
      (response) => responses.push(response),
      (run) => scheduled.push(run),
    );
    const query: ViewQuery = {
      tab: "flips",
      settings: state.current.market,
      query: "",
      onlyProfitable: true,
      minVolume: 0,
      maxSpreadPercent: 100,
      sort: undefined,
      limit: 3,
    };
    server.receive({ type: "market", marketId: 1, loaded: state.current.loaded });
    server.receive({ type: "view", id: 1, marketId: 1, query });
    server.receive({ type: "view", id: 2, marketId: 1, query: { ...query, limit: 5 } });
    expect(responses).toEqual([{ type: "skipped", id: 1 }]);
    scheduled.forEach((run) => run());
    const answer = responses[1];
    expect(answer.type === "view" && answer.id === 2 && answer.view.rows.length).toBe(5);

    server.receive({ type: "chainTree", id: 3, marketId: 1, settings: state.current.market, outputId: idOf("SHARD_STARBORN") });
    const tree = responses[2];
    expect(tree.type === "chainTree" && tree.tree.method).toBe("recipe");
    server.receive({ type: "chainTree", id: 4, marketId: 9, settings: state.current.market, outputId: idOf("SHARD_STARBORN") });
    expect(responses[3]).toEqual({ type: "error", id: 4, message: "No market 9" });
  });

  it("keeps views on different channels apart: each channel's newest view is answered", () => {
    const responses: ProfitResponse[] = [];
    const scheduled: (() => void)[] = [];
    const server = createProfitServer(
      (response) => responses.push(response),
      (run) => scheduled.push(run),
    );
    const query: ViewQuery = {
      tab: "flips",
      settings: state.current.market,
      query: "",
      onlyProfitable: true,
      minVolume: 0,
      maxSpreadPercent: 100,
      sort: undefined,
      limit: 3,
    };
    server.receive({ type: "market", marketId: 1, loaded: state.current.loaded });
    server.receive({ type: "view", id: 1, marketId: 1, query });
    server.receive({ type: "view", id: 2, marketId: 1, query: { ...query, limit: 1 }, channel: "headline" });
    server.receive({ type: "view", id: 3, marketId: 1, query: { ...query, limit: 4 } });
    // Only the table channel's older view is dropped; one run answers both channels.
    expect(responses).toEqual([{ type: "skipped", id: 1 }]);
    expect(scheduled).toHaveLength(1);
    scheduled.forEach((run) => run());
    const answered = responses.slice(1).map((response) => (response.type === "view" ? [response.id, response.view.rows.length] : response));
    expect(answered).toEqual([
      [3, 4],
      [2, 1],
    ]);
  });
});
