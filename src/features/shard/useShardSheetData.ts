import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { useShardDescriptions } from "../../data/useShardDescriptions";
import { stableStringify } from "../../engine/data/engineData";
import type { ShardFusionLine } from "../../engine/engine";
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { useFusionData } from "../../hooks/useFusionData";
import { useShards } from "../../hooks/useShards";
import type { CalculationFormData } from "../../schemas";
import { buildCalculationParams } from "../../services/calculationParams";
import { DataService } from "../../services/dataService";
import { engineClient, isAbortError } from "../../services/engineClient";
import type { CalculationParams } from "../../types/types";
import { loadRecipeOverrides } from "../../utilities/localStorage";
import { resolveShardParam } from "../links";
import { setCustomPrice, setCustomRate, setShardDisabled, useYou } from "../profile";
import {
  buildFusionLine,
  buildHeader,
  buildMarket,
  buildOverview,
  buildPrice,
  buildRate,
  buildRecipes,
  buildYours,
  rankRecipes,
  sheetLinks,
  type MarketSnapshot,
  type MarketStatus,
  type PriceSource,
  type SheetData,
  type SheetFusionLine,
  type SheetHeader,
  type SheetLinks,
  type SheetMarket,
  type SheetOverview,
  type SheetRate,
  type SheetRecipeRanking,
  type SheetRecipes,
  type SheetYours,
  type ShardRecipesAnswer,
} from "./model";

// Everything one ShardSheet (or /shards/<slug> page) shows for a shard, from the app's own hooks and stores. Cheap
// sections are built here (a few ms for the biggest shards); the recipe ranking and the Fusion Lines neighbours come
// from the engine worker on its own "sheet" channel and cancel when the shard changes; the Bazaar loads once and fails
// on its own.

/** The "Made from" ranking: loads separately (engine worker); Normal profiles need Bazaar prices for it. */
export type SheetRanking =
  | { status: "loading"; ranking: null; reason: null }
  | { status: "ready"; ranking: SheetRecipeRanking; reason: null }
  /** The engine failed (worker error); the unranked lists still show. */
  | { status: "failed"; ranking: null; reason: "engine-failed" }
  /** Normal profile without Bazaar prices: nothing to rank by. */
  | { status: "unavailable"; ranking: null; reason: "no-prices" };

export type SheetRecipesSection = SheetRecipes & { ranking: SheetRanking };

/** The Fusion Lines neighbours, from the engine worker with the ranking; `line` null when ready = no neighbour (leave the section out). */
export type SheetFusionLineState = { status: "loading"; line: null } | { status: "ready"; line: SheetFusionLine | null } | { status: "failed"; line: null };

export interface SheetActions {
  /** Your Ironman rate before Hunting Fortune; null = back to rates.json. */
  setCustomRate: (rate: number | null) => void;
  /** Your price for one calculator price source; null = the live Bazaar price again. */
  setCustomPrice: (source: PriceSource, price: number | null) => void;
  /** Leave the owned shards out of inventory-aware calculations ("Use in calculations" off). */
  setExcluded: (excluded: boolean) => void;
}

export interface ShardSheetData {
  /**
   * loading: the data files aren't loaded yet · ready: a shard, sections below · unknown: nothing matches the query
   * ("No shard called …"; also a null query) · failed: the data files couldn't be loaded.
   */
  status: "loading" | "ready" | "unknown" | "failed";
  /** What was asked for. */
  query: string | null;
  /** The display id it resolved to. */
  shardId: string | null;
  profile: "ironman" | "normal";
  header: SheetHeader | null;
  /** Description status "loading" until desc.json arrives (it loads lazily). */
  overview: SheetOverview | null;
  /** Ironman: rate + steps (null while the settings are read); Normal: the price. */
  rate: SheetRate | null;
  recipes: SheetRecipesSection | null;
  /** Loads and fails on its own; `retryMarket` refetches. */
  market: SheetMarket;
  /** Loads with the ranking (engine worker). */
  fusionLine: SheetFusionLineState;
  yours: SheetYours | null;
  links: SheetLinks | null;
  actions: SheetActions | null;
  retryMarket: () => void;
}

// ─── The Bazaar snapshot (DataService caches it: one request per page load) ──────────────────────────

interface MarketLoad {
  attempt: number;
  status: Exclude<MarketStatus, "loading">;
  snapshot: MarketSnapshot | null;
}

const loadMarketSnapshot = async (): Promise<MarketSnapshot> => {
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

const useMarketSnapshot = () => {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<MarketLoad | null>(null);
  useEffect(() => {
    let active = true;
    loadMarketSnapshot().then(
      (snapshot) => active && setLoad({ attempt, status: "ready", snapshot }),
      () => active && setLoad({ attempt, status: "failed", snapshot: null }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  const retry = useCallback(() => {
    DataService.getInstance().refreshBazaar();
    setAttempt((a) => a + 1);
  }, []);
  const current = load?.attempt === attempt ? load : null;
  const market = useMemo(() => ({ status: current?.status ?? ("loading" as MarketStatus), snapshot: current?.snapshot ?? null }), [current]);
  return { market, retry };
};

// ─── The calculator's params (buildCalculationParams, exactly as the calculator builds them) ──────────

type ParamsState = { status: "loading"; params: null } | { status: "ready"; params: CalculationParams; key: string } | { status: "failed"; params: null };

/**
 * Params for the player's settings. Equal params keep their identity (a target or quantity change in the form doesn't
 * re-rank anything). Normal profiles need the Bazaar: "failed" without it, retried when the market comes back.
 */
const useSheetParams = (
  form: CalculationFormData,
  customRates: Readonly<Record<string, number>>,
  prices: ReadonlyMap<string, number>,
  marketStatus: MarketStatus,
) => {
  const [state, setState] = useState<ParamsState>({ status: "loading", params: null });
  // Ironman params don't read the Bazaar: its state matters only on a Normal profile.
  const bazaar = form.ironManView ? "unused" : marketStatus;
  useEffect(() => {
    let active = true;
    buildCalculationParams(form, customRates, new Map(prices)).then(
      (params) => {
        if (!active) return;
        const key = stableStringify(params);
        setState((previous) => (previous.status === "ready" && previous.key === key ? previous : { status: "ready", params, key }));
      },
      () => active && setState({ status: "failed", params: null }),
    );
    return () => {
      active = false;
    };
  }, [form, customRates, prices, bazaar]);
  return state;
};

// ─── The engine's part (worker, channel "sheet"): the ranking and the Fusion Lines neighbours ─────────

type EngineResult = { ok: true; ranking: ShardRecipesAnswer; line: ShardFusionLine } | { ok: false };

interface EngineAnswer {
  shardId: string;
  params: CalculationParams;
  result: EngineResult;
}

/** `exact`: the answer for this shard and these params; `shard`: the latest for this shard (the neighbours don't depend on params). */
const useEngineAnswer = (shardId: string | null, params: CalculationParams | null): { exact: EngineResult | null; shard: EngineResult | null } => {
  const [answer, setAnswer] = useState<EngineAnswer | null>(null);
  useEffect(() => {
    if (!shardId || !params) return;
    const controller = new AbortController();
    // The calculator's own overrides, so its cached context answers (and "Fastest" is what it picks). Read from storage
    // per request: CalculatorPage keeps them in page state, so an edit while the sheet is open applies on the next shard
    // or settings change. They move into the You store with the inspector (S3/S4).
    engineClient.request({ kind: "shardSheet", params, overrides: loadRecipeOverrides(), shardId }, { signal: controller.signal }).then(
      ({ options, minCost, pinned, chosenUses, line }) =>
        setAnswer({ shardId, params, result: { ok: true, ranking: { options, minCost, pinned, chosenUses }, line } }),
      (error: unknown) => {
        if (isAbortError(error)) return;
        console.error("The shard sheet's engine request failed:", error);
        setAnswer({ shardId, params, result: { ok: false } });
      },
    );
    // A newer shard or settings: the stale request is cancelled in the worker (latest request wins on "sheet").
    return () => controller.abort();
  }, [shardId, params]);
  // The ranking counts only for exactly this shard and these params; anything older reads as loading.
  const shard = answer && answer.shardId === shardId ? answer.result : null;
  return { exact: shard && answer?.params === params ? shard : null, shard };
};

// ─── The hook ─────────────────────────────────────────────────────────────────────────────────────

const LOADING_MARKET: SheetMarket = { status: "loading", summary: null, reason: null };
const LOADING_RANKING: SheetRanking = { status: "loading", ranking: null, reason: null };
const LOADING_LINE: SheetFusionLineState = { status: "loading", line: null };

/**
 * Everything the sheet shows for `shardIdOrQuery` (an id, slug, name or internal id; null = nothing). Sections are
 * null while their inputs load; `recipes.ranking` and `market` carry their own status.
 */
export const useShardSheetData = (shardIdOrQuery: string | null): ShardSheetData => {
  const { form } = useCalculatorState();
  const { shards, error: shardsError } = useShards();
  const { fusionData, rates, loading: dataLoading } = useFusionData();
  const descriptions = useShardDescriptions();
  const inventory = useYou((you) => you.inventory);
  const ownedAttributes = useYou((you) => you.ownedAttributes);
  const disabledShards = useYou((you) => you.disabledShards);
  const customRates = useYou((you) => you.customRates);
  const customPrices = useYou((you) => you.customPrices);
  const { market: marketLoad, retry: retryMarket } = useMarketSnapshot();

  const ironman = form.ironManView;
  const priceSource: PriceSource = form.instantBuyPrices ? "instantBuy" : "buyOrder";
  const paramsState = useSheetParams(form, customRates, customPrices[priceSource], marketLoad.status);

  const loaded = fusionData !== null && rates !== null && shards.length > 0;
  const shardId = useMemo(() => (loaded && shardIdOrQuery ? (resolveShardParam(shardIdOrQuery, shards)?.id ?? null) : null), [loaded, shardIdOrQuery, shards]);
  const data = useMemo<SheetData | null>(() => (fusionData && rates ? { fusion: fusionData, rates, descriptions } : null), [fusionData, rates, descriptions]);
  const files = useMemo(() => (fusionData && rates ? { fusion: fusionData, rates } : null), [fusionData, rates]);

  const header = useMemo(() => (data && shardId ? buildHeader(data, shardId) : null), [data, shardId]);
  const overview = useMemo(() => (data && shardId ? buildOverview(data, shardId) : null), [data, shardId]);
  const lists = useMemo(() => (files && shardId ? buildRecipes(files, shardId) : null), [files, shardId]);
  const yours = useMemo(
    () => (files && shardId ? buildYours(files, shardId, { inventory, ownedAttributes, disabledShards, customRates, customPrices }) : null),
    [files, shardId, inventory, ownedAttributes, disabledShards, customRates, customPrices],
  );
  // Every level of the book: the sheet shows the top 5 and "Show all N levels".
  const market = useMemo(() => (shardId ? buildMarket(shardId, marketLoad, customPrices, Infinity) : LOADING_MARKET), [shardId, marketLoad, customPrices]);

  const params = paramsState.status === "ready" && paramsState.params.rateAsCoinValue === !ironman ? paramsState.params : null;
  const rate = useMemo<SheetRate | null>(() => {
    if (!files || !shardId) return null;
    if (!ironman) return buildPrice(shardId, priceSource, marketLoad, customPrices);
    return params ? buildRate(files, shardId, params) : null;
  }, [files, shardId, ironman, priceSource, marketLoad, customPrices, params]);

  // Normal profile without Bazaar prices: nothing to rank by, but the neighbours don't depend on params (neutral graph).
  const noPrices = !ironman && paramsState.status === "failed";
  const engineParams = noPrices ? DEFAULT_CALCULATION_PARAMS : params;
  const { exact: engineResult, shard: shardResult } = useEngineAnswer(shardId, engineParams);
  const ranking = useMemo<SheetRanking>(() => {
    if (noPrices) return { status: "unavailable", ranking: null, reason: "no-prices" };
    if (!engineResult || !files || !shardId || !engineParams) return LOADING_RANKING;
    if (!engineResult.ok) return { status: "failed", ranking: null, reason: "engine-failed" };
    return { status: "ready", ranking: rankRecipes(files, shardId, engineResult.ranking, engineParams.rateAsCoinValue), reason: null };
  }, [noPrices, engineResult, files, shardId, engineParams]);
  const recipes = useMemo(() => (lists ? { ...lists, ranking } : null), [lists, ranking]);
  const fusionLine = useMemo<SheetFusionLineState>(() => {
    if (!shardResult) return LOADING_LINE;
    if (!shardResult.ok) return { status: "failed", line: null };
    return { status: "ready", line: buildFusionLine(shardResult.line) };
  }, [shardResult]);

  const calculateQuantity = yours?.calculateQuantity ?? null;
  const links = useMemo(() => (header ? sheetLinks(header.shard, calculateQuantity) : null), [header, calculateQuantity]);
  // The You store's actions: persisted at once and seen by every mounted page.
  const actions = useMemo<SheetActions | null>(
    () =>
      shardId
        ? {
            // Like the Shards page: a rate equal to rates.json is not kept.
            setCustomRate: (rate) => setCustomRate(shardId, rate ?? undefined, rates ?? {}),
            setCustomPrice: (source, price) => setCustomPrice(source, shardId, price ?? undefined),
            setExcluded: (excluded) => setShardDisabled(shardId, excluded),
          }
        : null,
    [shardId, rates],
  );

  const status: ShardSheetData["status"] = shardId
    ? "ready"
    : loaded
      ? "unknown"
      : (!dataLoading && !fusionData) || shardsError !== null
        ? "failed"
        : "loading";

  return {
    status,
    query: shardIdOrQuery,
    shardId,
    profile: ironman ? "ironman" : "normal",
    header,
    overview,
    rate,
    recipes,
    market,
    fusionLine,
    yours,
    links,
    actions,
    retryMarket,
  };
};
