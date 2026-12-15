import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCalculatorState, useCustomRates } from "../../../hooks";
import { useYou } from "../../profile";
import { isStale } from "../../../components/profit/freshness";
import type { ProfitSettings } from "../../../components/profit/profitSettings";
import { taxMultiplierFrom, taxMultiplierSource } from "../../../components/profit/tax";
import type { Loaded } from "../../../components/profit/types";
import {
  CalculationService,
  DataService,
  buildCalculationParams,
  farmingCosts,
  marketPrices,
  type MarketSettings,
  type PriceOverrides,
} from "../../../services";
import { calculateMultipliers } from "../../../services/fusionMath";
import type { ElectionData } from "../../../types/hypixelApiTypes";
import type { ProfitsMarket } from "../context";

// The Profits page's market (today's pages/ProfitPage.tsx load, unchanged): the live Bazaar, the player's own rates from the
// Calculator (Ironman rates with its Hunting Fortune, pets and rate overrides; Kuudra keys charged in coins), the inventory
// and price overrides from the You store, and the election (Derpy's ×4 tax). Refresh drops the cached Bazaar; a Refresh
// that brings back the snapshot already shown says so ("Already the newest prices", final-verify P2); coming back to the
// browser tab after a minute refetches.

const NO_PRICE_OVERRIDES: PriceOverrides = { instantBuy: new Map(), buyOrder: new Map() };

type MarketInputs = Pick<ProfitSettings, "buyMode" | "sellMode" | "useOverrides" | "taxPercent" | "applyMayorTax" | "marketSharePercent">;

export const useProfitsMarket = (settings: MarketInputs): ProfitsMarket => {
  const { form } = useCalculatorState();
  const { customRates } = useCustomRates();
  // The player's own data (the You store): the same inventory and price overrides the Calculator and Shards pages edit.
  const inventory = useYou((you) => you.inventory);
  const customPrices = useYou((you) => you.customPrices);
  const { buyMode, sellMode, useOverrides } = settings;
  // Price overrides are stored per calculator price source and only change what you pay.
  const priceOverrides: PriceOverrides = useOverrides ? customPrices : NO_PRICE_OVERRIDES;

  // Everything but the inventory, which is added below so importing it doesn't refetch the Bazaar.
  const [market, setMarket] = useState<Omit<Loaded, "inventory"> | null>(null);
  // The last load failed; the rows (if any) still show the prices loaded before.
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Bumped to refetch the Bazaar; the load effect runs again whenever it changes.
  const [reloadKey, setReloadKey] = useState(0);
  const [unchanged, setUnchanged] = useState(false);
  const [election, setElection] = useState<ElectionData | null>(null);
  /** The snapshot shown, and whether the load under way was the player's Refresh (only that one says "Already the newest"). */
  const shownAt = useRef<number | null>(null);
  const refreshAsked = useRef(false);

  const reload = useCallback((byPlayer: boolean) => {
    DataService.getInstance().refreshBazaar();
    refreshAsked.current = byPlayer;
    setRefreshing(true);
    setUnchanged(false);
    setReloadKey((key) => key + 1);
  }, []);
  const refresh = useCallback(() => reload(true), [reload]);

  // The mayor only changes Bazaar tax through a perk (Derpy), so a failed request just means no change.
  useEffect(() => {
    let cancelled = false;
    DataService.getInstance()
      .loadElection()
      .then((result) => !cancelled && setElection(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    (async () => {
      // Rates always come from the player's own hunting rates (ironman mode), with the calculator's Hunting Fortune, pets
      // and rate overrides applied. Kuudra keys are charged in coins here (farmingCosts), so the Kraken rate must not also
      // pay for them in time.
      const params = await buildCalculationParams({ ...form, ironManView: true, moneyPerHour: Infinity }, customRates);
      const dataService = DataService.getInstance();
      // loadShardCosts(true) is the lowest sell offer (instant buy / sell offer price), loadShardCosts(false) the highest
      // buy order (buy order / instant sell price).
      const [data, sellOfferPrices, buyOrderPrices, volumes, orderBooks, updatedAt] = await Promise.all([
        CalculationService.getInstance().parseData(params),
        dataService.loadShardCosts(true),
        dataService.loadShardCosts(false),
        dataService.loadShardVolumes(),
        dataService.loadShardOrderBooks(),
        dataService.loadBazaarUpdatedAt(),
      ]);
      if (cancelled) return;
      // A Refresh that brought back the snapshot already shown: say so instead of doing nothing (final-verify P2).
      if (refreshAsked.current && shownAt.current !== null && shownAt.current === updatedAt) setUnchanged(true);
      refreshAsked.current = false;
      shownAt.current = updatedAt;
      setMarket({
        data,
        ...marketPrices({ sellOffer: sellOfferPrices, buyOrder: buyOrderPrices }, priceOverrides, buyMode, sellMode),
        volumes,
        orderBooks,
        crocodileMultiplier: calculateMultipliers(params).crocodileMultiplier,
        crocodileLevel: params.crocodileLevel,
        farmCosts: farmingCosts(params.kuudraTier),
        updatedAt,
      });
    })()
      .catch((loadError: unknown) => {
        console.error(loadError);
        if (!cancelled) {
          refreshAsked.current = false;
          setFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form, customRates, buyMode, sellMode, priceOverrides, reloadKey]);

  const loaded: Loaded | null = useMemo(() => market && { ...market, inventory }, [market, inventory]);

  // Coming back to the browser tab after a while: the prices are probably stale, so fetch new ones (no "Already the newest"
  // line for this one: the player didn't ask).
  const updatedAt = loaded?.updatedAt;
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && updatedAt !== undefined && isStale(updatedAt, Date.now())) reload(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [updatedAt, reload]);

  const taxMultiplier = settings.applyMayorTax ? taxMultiplierFrom(election) : 1;
  const effectiveTax = Math.min(settings.taxPercent * taxMultiplier, 100);
  const marketSettings = useMemo<MarketSettings>(
    () => ({ buyMode, sellMode, taxPercent: effectiveTax, marketShare: settings.marketSharePercent / 100 }),
    [buyMode, sellMode, effectiveTax, settings.marketSharePercent],
  );

  return useMemo(
    () => ({
      loaded,
      failed,
      refreshing,
      refresh,
      unchanged,
      mayorTaxSource: taxMultiplierSource(election),
      taxMultiplier,
      effectiveTax,
      marketSettings,
    }),
    [loaded, failed, refreshing, refresh, unchanged, election, taxMultiplier, effectiveTax, marketSettings],
  );
};
