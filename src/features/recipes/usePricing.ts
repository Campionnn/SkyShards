import { useEffect, useMemo, useState } from "react";
import { stableStringify } from "../../engine/data/engineData";
import { DEFAULT_KEEP_VALUE_SHARE } from "../../engine/plan/keepValue";
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { buildCalculationParams } from "../../services/calculationParams";
import { DataService } from "../../services/dataService";
import { engineClient, isAbortError } from "../../services/engineClient";
import type { CalculationParams } from "../../types/types";
import { loadRecipeOverrides, loadSpareValuePercent } from "../../utilities/localStorage";
import { useYou } from "../profile/useYou";
import type { Side } from "./model";
import { fromShardSheet, fromShardUses, unpriced, type Pricing } from "./pricing";

// The engine's prices for one case, at the player's settings (the calculator's form + the You store's rates and prices,
// exactly as the shard sheet builds them; recipe overrides are only read, per request, like the sheet).
// · How to make X: the `shardSheet` job (on the "recipes" channel, not the sheet's): the sheet's own ranking.
// · What can you make with X: the `shardUses` job (channel "recipes": a peek or the inspector never cancels it), with X
//   valued as the calculator values an owned shard (pages/calculator/calculations.ts `valuation`, decision D5): Ironman
//   the "Value of spare shards" share of its min cost, Normal its instant-sell price after tax (or 25 % of its min cost
//   when the Bazaar doesn't list it), nothing once its fusion line is maxed.

type ParamsState = { status: "loading" } | { status: "ready"; params: CalculationParams; key: string } | { status: "failed" };

/** The calculator's params for the player's settings; equal params keep their identity (a target change re-ranks nothing). */
const useRecipeParams = (): ParamsState => {
  const { form } = useCalculatorState();
  const customRates = useYou((you) => you.customRates);
  const customPrices = useYou((you) => you.customPrices);
  const [state, setState] = useState<ParamsState>({ status: "loading" });
  const prices = customPrices[form.instantBuyPrices ? "instantBuy" : "buyOrder"];
  useEffect(() => {
    let live = true;
    buildCalculationParams(form, customRates, new Map(prices)).then(
      (params) => {
        if (!live) return;
        const key = stableStringify(params);
        setState((previous) => (previous.status === "ready" && previous.key === key ? previous : { status: "ready", params, key }));
      },
      // Normal profiles need the Bazaar: nothing to rank by without it.
      () => live && setState({ status: "failed" }),
    );
    return () => {
      live = false;
    };
  }, [form, customRates, prices]);
  return state;
};

/** How to make X: the sheet's own ranking, on the page's channel ("recipes"), so a peek opened from a row (channel "sheet")
 *  and this ranking never supersede each other. */
const sheetJob = (params: CalculationParams, shardId: string, signal: AbortSignal) =>
  engineClient.request({ kind: "shardSheet", params, overrides: loadRecipeOverrides(), shardId }, { signal, channel: "recipes" });

/** What you can make with X: X valued as the calculator values an owned shard. */
const usesJob = async (params: CalculationParams, shardId: string, ownedAttributes: Map<string, number>, signal: AbortSignal) => {
  const share = params.rateAsCoinValue ? DEFAULT_KEEP_VALUE_SHARE : loadSpareValuePercent() / 100;
  const sellPrices = params.rateAsCoinValue ? await DataService.getInstance().loadShardCosts(false) : undefined;
  const answer = await engineClient.request(
    { kind: "shardUses", params, overrides: loadRecipeOverrides(), shardId, ownedAttributes, keepValueShare: share, sellPrices },
    { signal },
  );
  return { answer, share };
};

interface Answer {
  key: string;
  /** side:shard, without the params: a re-rank of the same case (your settings changed) keeps this answer showing. */
  caseKey: string;
  ironman: boolean;
  pricing: Pricing;
}

/** Prices for one case; `side`/`shardId` null = nothing picked. */
export const usePricing = (side: Side | null, shardId: string | null): Pricing => {
  const { form } = useCalculatorState();
  const ironman = form.ironManView;
  const ownedAttributes = useYou((you) => you.ownedAttributes);
  const paramsState = useRecipeParams();
  const params = paramsState.status === "ready" && paramsState.params.rateAsCoinValue === !ironman ? paramsState.params : null;
  const caseKey = `${side}:${shardId}`;
  const key = `${caseKey}:${paramsState.status === "ready" ? paramsState.key : ""}`;
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!side || !shardId || !params) return;
    const controller = new AbortController();
    const asked = key;
    const askedCase = caseKey;
    const ironmanNow = !params.rateAsCoinValue;
    const fail = (error: unknown) => {
      // Aborted (the case changed) or superseded on the channel by this page's newer request: nobody wants this answer.
      if (controller.signal.aborted || isAbortError(error)) return;
      console.error("Recipes: the engine couldn't rank the recipes", error);
      setAnswer({ key: asked, caseKey: askedCase, ironman: ironmanNow, pricing: unpriced(ironmanNow, "failed") });
    };
    if (side === "out")
      sheetJob(params, shardId, controller.signal).then(
        (result) => setAnswer({ key: asked, caseKey: askedCase, ironman: ironmanNow, pricing: fromShardSheet(shardId, result, ironmanNow) }),
        fail,
      );
    else
      usesJob(params, shardId, ownedAttributes, controller.signal).then(
        ({ answer: result, share }) =>
          setAnswer({
            key: asked,
            caseKey: askedCase,
            ironman: ironmanNow,
            pricing: fromShardUses(shardId, result, ironmanNow, { xFuse: result.data.shards[shardId]?.fuse_amount ?? 2, share }),
          }),
        fail,
      );
    return () => controller.abort();
    // `key` stands for side, shardId and the params' content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, params, ownedAttributes]);

  return useMemo(() => {
    if (paramsState.status === "failed") return unpriced(ironman, "unavailable");
    if (answer && answer.key === key) return answer.pricing;
    // Re-ranking the same case (your stats, rates or prices changed): the last ranking stays until the new one arrives, so the
    // rows don't drop to bones under an open peek or a focused row (design rule 8; S6 verifier P2).
    if (answer && answer.caseKey === caseKey && answer.ironman === ironman && answer.pricing.status !== "failed") return answer.pricing;
    return unpriced(ironman);
  }, [paramsState.status, answer, key, caseKey, ironman]);
};
