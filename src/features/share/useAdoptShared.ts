import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "../../components/ui";
// The file, not the hooks barrel: the barrel's useCustomRates imports the profile feature.
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { loadRecipeOverrides } from "../../utilities";
import { replaceSavedPins } from "../calculator/savedPins";
import { getYouSnapshot, resetCustomPrices, resetCustomRates, setCustomPrice, setCustomRate } from "../profile/youStore";
import { useYou } from "../profile/useYou";
import { adoptPlan, takeCustomOffer, type CalculatorWrite, type CustomOffer, type OwnCalculator } from "./adopt";
import type { SharedSession } from "./sharedSession";
import { SHARED_TEXT } from "./shareText";

// "Use in my calculator" in the shared view (research/share/mockup/NOTES.md; the plan is adopt.ts): the link's targets,
// settings and pinned recipes (+ its custom rates / prices with the tick) go into the player's own calculator through the
// real stores — the target list and the form (CalculatorStateContext: saved while Auto Save is on, like any edit there),
// the pinned recipes (`recipe_overrides`, savedPins.ts) and the You store — then "/" opens with them and a toast offers
// Undo, which writes back exactly what was replaced.

export interface AdoptShared {
  /** The tick's offer ("Also take their 12 custom rates (replaces your 4)"), or null without custom rates / prices in the link. */
  customOffer: CustomOffer | null;
  adopt: (takeCustom: boolean) => void;
}

/** The player's own calculator for adoptPlan: the form and list above the router, the saved pins, the You store's overrides. */
const ownCalculator = (form: OwnCalculator["form"], targets: OwnCalculator["targets"]): OwnCalculator => {
  const you = getYouSnapshot();
  return { form, targets, pins: loadRecipeOverrides(), customRates: you.customRates, customPrices: you.customPrices };
};

export const useAdoptShared = (session: SharedSession | null): AdoptShared => {
  const { form, targets, setForm, setTargets } = useCalculatorState();
  const { toast } = useToast();
  const navigate = useNavigate();
  const customRates = useYou((you) => you.customRates);
  const customPrices = useYou((you) => you.customPrices);

  const customOffer = useMemo(
    () => (session ? takeCustomOffer(session, { form, targets, pins: [], customRates, customPrices }) : null),
    [session, form, targets, customRates, customPrices],
  );

  const write = useCallback(
    (change: CalculatorWrite) => {
      setTargets(change.targets);
      setForm((previous) => ({ ...previous, ...change.form }));
      replaceSavedPins(change.pins);
      if (change.customRates) {
        resetCustomRates();
        // `{}`: keep every rate as given (they were the sender's own, or the player's own before).
        for (const [shardId, rate] of Object.entries(change.customRates)) setCustomRate(shardId, rate, {});
      }
      if (change.customPrices) {
        const { source, prices } = change.customPrices;
        resetCustomPrices(source);
        for (const [shardId, price] of prices) setCustomPrice(source, shardId, price);
      }
    },
    [setForm, setTargets],
  );

  const adopt = useCallback(
    (takeCustom: boolean) => {
      if (!session) return;
      const plan = adoptPlan(session, ownCalculator(form, targets), takeCustom);
      write(plan.write);
      toast({
        id: "share-adopted",
        title: plan.toast.title,
        description: plan.toast.description,
        variant: "success",
        action: { label: SHARED_TEXT.undo, onClick: () => write(plan.undo) },
      });
      navigate("/");
    },
    [session, form, targets, write, toast, navigate],
  );

  return { customOffer, adopt };
};
