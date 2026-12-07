import { useState, useEffect, useCallback } from "react";
import { DataService } from "../services";
import { resetCustomPrices, resetCustomRates, setCustomPrice, setCustomRate, useYou, type PriceSource } from "../features/profile";

/** Ironman acquisition-rate overrides on top of rates.json (the You store: one copy for every page). */
export const useCustomRates = () => {
  const customRates: Record<string, number | undefined> = useYou((you) => you.customRates);
  const [defaultRates, setDefaultRates] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    DataService.getInstance()
      .loadDefaultRates()
      .then((defaults) => {
        if (active) setDefaultRates(defaults);
      })
      .catch((error) => console.error("Failed to load rates:", error))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Keeps (and saves) only defined values that differ from the defaults.
  const updateRate = useCallback((shardId: string, rate: number | undefined) => setCustomRate(shardId, rate, defaultRates), [defaultRates]);

  return {
    customRates,
    defaultRates,
    loading,
    updateRate,
    resetRates: resetCustomRates,
  };
};

/** Bazaar price overrides for the price source selected by `instantBuy` (the You store). */
export const useCustomPrices = (instantBuy: boolean) => {
  const source: PriceSource = instantBuy ? "instantBuy" : "buyOrder";
  const customPrices = useYou((you) => you.customPrices[source]);

  const updatePrice = useCallback((id: string, price: number | undefined) => setCustomPrice(source, id, price), [source]);
  const resetPrices = useCallback(() => resetCustomPrices(source), [source]);

  return { customPrices, updatePrice, resetPrices };
};
