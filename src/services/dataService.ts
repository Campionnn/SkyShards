import type { BazaarData, ElectionData } from "../types/hypixelApiTypes";
import type { FusionJson, Shard } from "../types/types";
import { sortShardsByNameWithPrefixAwareness, filterShards, BASIC_FILTER_CONFIG, NAME_ONLY_FILTER_CONFIG, type ShardFilterConfig } from "../utilities";
import { loadShardDescriptions } from "../data/shardDescriptions";

/** Name-only search found nothing: fall back to the shard's description text. */
const DESCRIPTION_FILTER_CONFIG: ShardFilterConfig = { title: true, description: true };

const fetchJson = async <T>(url: string, errorPrefix: string): Promise<T> => {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return await response.json();
  } catch (error) {
    throw new Error(`${errorPrefix}: ${error}`);
  }
};

/** Static data files under public/. */
const fetchPublicFile = <T>(filename: string) => fetchJson<T>(`${import.meta.env.BASE_URL}${filename}`, `Failed to load ${filename}`);

/** Public Hypixel Skyblock API (no key needed). */
const fetchSkyblockApi = <T>(endpoint: string) => fetchJson<T>(`https://api.hypixel.net/v2/skyblock${endpoint}`, `Failed to fetch API endpoint ${endpoint}`);

const HOURS_PER_WEEK = 7 * 24;

/** Bazaar trade volume of one shard, in units per hour. */
export interface ShardVolume {
  /** Bought instantly from sell offers: how fast sell offers fill. */
  instantBuy: number;
  /** Sold instantly into buy orders: how fast buy orders fill. */
  instantSell: number;
}

/** One price level of the Bazaar order book: all orders at the same price. */
export interface OrderLevel {
  price: number;
  amount: number;
  orders: number;
}

/** The top (up to 30) price levels on each side of a shard's Bazaar order book, best price first. */
export interface OrderBook {
  /** What you buy from when buying instantly. Cheapest first. */
  sellOffers: OrderLevel[];
  /** What you sell into when selling instantly. Highest first. */
  buyOrders: OrderLevel[];
}

/** Loads and caches the shard data files and Bazaar prices. */
export class DataService {
  private static instance: DataService | undefined;

  public static getInstance(): DataService {
    return (DataService.instance ??= new DataService());
  }

  private shardsCache: Shard[] | null = null;
  private shardNameToKeyCache: Record<string, string> | null = null;
  private fusionJsonCache: Promise<FusionJson> | null = null;
  private defaultRatesCache: Promise<Record<string, number>> | null = null;
  private bazaarPriceCache: Record<string, Record<string, number>> | null = null;
  private bazaarVolumeCache: Record<string, ShardVolume> | null = null;
  private orderBookCache: Record<string, OrderBook> | null = null;
  // One Bazaar request per page load, shared by prices and volumes (promise-cached like fusion-data).
  private bazaarCache: Promise<BazaarData> | null = null;
  private electionCache: Promise<ElectionData> | null = null;

  private loadBazaar(): Promise<BazaarData> {
    this.bazaarCache ??= fetchSkyblockApi<BazaarData>("/bazaar").catch((error) => {
      this.bazaarCache = null;
      throw error;
    });
    return this.bazaarCache;
  }

  /**
   * Drops the cached Bazaar snapshot and everything derived from it, so the next load
   * fetches fresh prices. Hypixel updates the endpoint about once a minute.
   */
  refreshBazaar(): void {
    this.bazaarCache = null;
    this.bazaarPriceCache = null;
    this.bazaarVolumeCache = null;
    this.orderBookCache = null;
  }

  /**
   * When Hypixel last updated the cached Bazaar snapshot (ms since epoch), loading it if needed;
   * null when the response doesn't say, so callers can show the age as unknown.
   */
  async loadBazaarUpdatedAt(): Promise<number | null> {
    const bazaar = await this.loadBazaar();
    return typeof bazaar.lastUpdated === "number" && Number.isFinite(bazaar.lastUpdated) ? bazaar.lastUpdated : null;
  }

  /**
   * The current mayor and minister, for perks that change Bazaar tax. A failed request is
   * not retried within the page load; callers treat it as "no tax change".
   */
  loadElection(): Promise<ElectionData> {
    this.electionCache ??= fetchJson<ElectionData>("https://api.hypixel.net/v2/resources/skyblock/election", "Failed to fetch the SkyBlock election");
    return this.electionCache;
  }

  async loadShards(): Promise<Shard[]> {
    if (this.shardsCache) {
      return this.shardsCache;
    }

    const [fusionData, defaultRates] = await Promise.all([this.loadFusionJson(), this.loadDefaultRates()]);

    this.shardsCache = Object.entries(fusionData.shards).map(([id, shard]: [string, Shard]) => ({
      ...shard,
      id,
      rate: defaultRates[id] || 0,
    }));

    return this.shardsCache;
  }

  async getShardNameToKeyMap(): Promise<Record<string, string>> {
    if (this.shardNameToKeyCache) {
      return this.shardNameToKeyCache;
    }

    const shards = await this.loadShards();
    this.shardNameToKeyCache = shards.reduce(
      (acc, shard) => {
        acc[shard.name.toLowerCase()] = shard.id;
        return acc;
      },
      {} as Record<string, string>,
    );

    return this.shardNameToKeyCache;
  }

  /**
   * The raw `fusion-data.json`, memoised. The file is ~6.5 MB, so this caches the
   * in-flight promise rather than the result: concurrent callers on a cold cache share
   * one request and one parse instead of racing to do both twice.
   *
   * A failed load clears the cache so the next caller retries rather than being handed
   * a permanently rejected promise.
   */
  async loadFusionJson(): Promise<FusionJson> {
    if (!this.fusionJsonCache) {
      this.fusionJsonCache = fetchPublicFile<FusionJson>("fusion-data.json").catch((error) => {
        this.fusionJsonCache = null;
        throw error;
      });
    }
    return this.fusionJsonCache;
  }

  /**
   * Promise-cached like `loadFusionJson`: caching the awaited result instead leaves a
   * window where two concurrent callers both see an empty cache and both fetch.
   */
  async loadDefaultRates(): Promise<Record<string, number>> {
    if (!this.defaultRatesCache) {
      this.defaultRatesCache = fetchPublicFile<Record<string, number>>("rates.json").catch((error) => {
        this.defaultRatesCache = null;
        throw error;
      });
    }
    return this.defaultRatesCache;
  }

  async loadShardCosts(useInstantBuyPrices: boolean): Promise<Record<string, number>> {
    const cacheKey = useInstantBuyPrices ? "instant_buy" : "buy_offer";

    if (this.bazaarPriceCache?.[cacheKey]) {
      return this.bazaarPriceCache[cacheKey];
    }

    const bazaarData = await this.loadBazaar();
    const shards = await this.loadShards();
    this.bazaarPriceCache = this.bazaarPriceCache ?? {};
    this.bazaarPriceCache[cacheKey] = {};

    for (const shard of shards) {
      const product = bazaarData.products[shard.internal_id];
      // Annotated as optional because the index signatures lie: shards absent from the
      // Bazaar response, and products with an empty order book on one side, both resolve
      // to `undefined` at runtime.
      const order: { pricePerUnit: number } | undefined = useInstantBuyPrices ? product?.buy_summary?.[0] : product?.sell_summary?.[0];
      // Leave the key unset rather than storing `undefined` in a Record<string, number>,
      // so consumers' `?? fallback` fires as intended.
      if (order !== undefined) {
        this.bazaarPriceCache[cacheKey][shard.id] = order.pricePerUnit;
      }
    }

    return this.bazaarPriceCache[cacheKey];
  }

  /** Each shard's order book. Shards the Bazaar doesn't list are left out. */
  async loadShardOrderBooks(): Promise<Record<string, OrderBook>> {
    if (this.orderBookCache) return this.orderBookCache;

    const toLevels = (summary: Record<number, { amount: number; pricePerUnit: number; orders: number }>) =>
      Object.values(summary).map((level) => ({ price: level.pricePerUnit, amount: level.amount, orders: level.orders }));

    const [bazaarData, shards] = await Promise.all([this.loadBazaar(), this.loadShards()]);
    const books: Record<string, OrderBook> = {};
    for (const shard of shards) {
      const product = bazaarData.products[shard.internal_id];
      if (!product) continue;
      // Hypixel names the sides from the order's point of view: buy_summary holds the sell
      // offers a buyer takes, sell_summary the buy orders a seller fills.
      books[shard.id] = {
        sellOffers: toLevels(product.buy_summary).sort((a, b) => a.price - b.price),
        buyOrders: toLevels(product.sell_summary).sort((a, b) => b.price - a.price),
      };
    }
    return (this.orderBookCache = books);
  }

  /** Units traded per hour on each side of the Bazaar, averaged over the last 7 days. Shards without data are left out. */
  async loadShardVolumes(): Promise<Record<string, ShardVolume>> {
    if (this.bazaarVolumeCache) return this.bazaarVolumeCache;

    const [bazaarData, shards] = await Promise.all([this.loadBazaar(), this.loadShards()]);
    const volumes: Record<string, ShardVolume> = {};
    for (const shard of shards) {
      const status = bazaarData.products[shard.internal_id]?.quick_status;
      if (status) volumes[shard.id] = { instantBuy: status.buyMovingWeek / HOURS_PER_WEEK, instantSell: status.sellMovingWeek / HOURS_PER_WEEK };
    }
    return (this.bazaarVolumeCache = volumes);
  }

  private sortShardsByQuery(shards: Shard[], query: string): Shard[] {
    const lowerQuery = query.toLowerCase();
    return shards.sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aKey = a.id.toLowerCase();
      const bKey = b.id.toLowerCase();
      const aStarts = aName.startsWith(lowerQuery) || aKey.startsWith(lowerQuery);
      const bStarts = bName.startsWith(lowerQuery) || bKey.startsWith(lowerQuery);

      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;
      return sortShardsByNameWithPrefixAwareness(a, b);
    });
  }

  /** Shards, with the descriptions loaded for title/description search (search goes on without them if they fail). */
  private async loadSearchable(): Promise<Shard[]> {
    const [shards] = await Promise.all([this.loadShards(), loadShardDescriptions().catch(() => null)]);
    return shards;
  }

  async searchShards(query: string): Promise<Shard[]> {
    const shards = await this.loadSearchable();
    return this.sortShardsByQuery(filterShards(shards, { query, searchConfig: BASIC_FILTER_CONFIG }), query);
  }

  async searchShardsByNameOnly(query: string): Promise<Shard[]> {
    const shards = await this.loadSearchable();
    let filtered = filterShards(shards, { query, searchConfig: NAME_ONLY_FILTER_CONFIG });
    if (filtered.length === 0) {
      filtered = filterShards(shards, { query, searchConfig: DESCRIPTION_FILTER_CONFIG });
    }
    return this.sortShardsByQuery(filtered, query);
  }
}
