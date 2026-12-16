// "Use in my calculator" (the shared view's primary; research/share/mockup/NOTES.md): the link's targets, settings and pinned
// recipes replace the player's, with Undo. Pure: this file says WHAT gets written and what Undo writes back; share-ui
// writes it (targets → setTargets, form → setForm + a run, pins → setOverrides, custom → the You store).
//
// Not adopted silently: the link's custom rates / prices only with the tick ("Also take their 12 custom rates (replaces
// your 4)", off by default), and the link's inventory never (it is used for the view only: "it never replaces yours").
// Form fields that aren't settings stay the player's: the target fields (the calculator projects them from the target
// list) and anything outside the form (Auto Save, Use Inventory, the inventory itself).

import type { CalculationFormData } from "../../schemas";
import type { RecipeOverride } from "../../types/types";
import { replaceTargets, type Target } from "../calculator/targets";
import type { PriceSource } from "../profile/youStore";
import type { SharedSession } from "./sharedSession";
import { adoptedToast, takeCustomText, type CustomKind } from "./shareText";

/** The calculator's settings: every one is written, defaults included, so the player's form ends up with the link's settings. */
export const SETTING_KEYS = [
  "hunterFortune",
  "safariFortune",
  "newtLevel",
  "salamanderLevel",
  "lizardKingLevel",
  "leviathanLevel",
  "pythonLevel",
  "kingCobraLevel",
  "seaSerpentLevel",
  "tiamatLevel",
  "crocodileLevel",
  "kuudraTier",
  "moneyPerHour",
  "customKuudraTime",
  "kuudraTimeSeconds",
  "noWoodenBait",
  "excludeChameleon",
  "frogBonus",
  "craftPenalty",
] as const satisfies readonly (keyof CalculationFormData)[];

/** The profile and its price source. */
export const PROFILE_KEYS = ["ironManView", "instantBuyPrices"] as const satisfies readonly (keyof CalculationFormData)[];

/** The form's target fields: a projection of the target list (formWithTargets), never written here. */
export const TARGET_FIELD_KEYS = [
  "shard",
  "quantity",
  "materialsOnly",
  "selectedShardKeys",
  "shardQuantities",
] as const satisfies readonly (keyof CalculationFormData)[];

/** The player's own calculator, as the shell and the You store hold it. */
export interface OwnCalculator {
  form: CalculationFormData;
  targets: readonly Target[];
  pins: readonly RecipeOverride[];
  /** Ironman rate overrides (the You store's `customRates`). */
  customRates: Readonly<Record<string, number | undefined>>;
  /** Bazaar price overrides per price source (the You store's `customPrices`). */
  customPrices: Readonly<Record<PriceSource, ReadonlyMap<string, number>>>;
}

/** One write to the calculator: what "Use in my calculator" writes, or what its Undo writes back. */
export interface CalculatorWrite {
  /** Replaces the target list. */
  targets: Target[];
  /** Merged into the form: the settings and the profile, never the target fields. */
  form: Partial<CalculationFormData>;
  /** Replaces the pinned recipes. */
  pins: RecipeOverride[];
  /** Replaces every custom rate; absent = untouched. */
  customRates?: Record<string, number>;
  /** Replaces one price source's custom prices; absent = untouched. */
  customPrices?: { source: PriceSource; prices: Map<string, number> };
}

export interface AdoptPlan {
  write: CalculatorWrite;
  /** The player's values before, for exactly what `write` changes (the toast's Undo). */
  undo: CalculatorWrite;
  /** "Now using the shared calculation" / "It replaced your targets, settings and 2 pinned recipes." (+ Undo). */
  toast: { title: string; description: string };
}

/** The tick under the banner's buttons, when the link has custom rates / prices its profile uses. */
export interface CustomOffer {
  kind: CustomKind;
  /** The link's. */
  theirs: number;
  /** The player's own, which taking theirs replaces. */
  yours: number;
  /** "Also take their 12 custom rates (replaces your 4)". */
  label: string;
}

/** The price source the shared form uses (the one its custom prices belong to). */
const sourceOf = (form: CalculationFormData): PriceSource => (form.instantBuyPrices ? "instantBuy" : "buyOrder");

const definedRates = (rates: Readonly<Record<string, number | undefined>>): Record<string, number> =>
  Object.fromEntries(Object.entries(rates).filter((entry): entry is [string, number] => typeof entry[1] === "number"));

const pick = (form: CalculationFormData, keys: readonly (keyof CalculationFormData)[]): Partial<CalculationFormData> =>
  Object.fromEntries(keys.map((key) => [key, form[key]])) as Partial<CalculationFormData>;

/** The tick's offer: the link's custom rates (Ironman) or prices (Normal, its price source), or null when it has none. */
export const takeCustomOffer = (session: Pick<SharedSession, "state" | "custom">, own: OwnCalculator): CustomOffer | null => {
  if (!session.custom) return null;
  const { kind, count: theirs } = session.custom;
  const yours = kind === "rates" ? Object.keys(definedRates(own.customRates)).length : own.customPrices[sourceOf(session.state.form)].size;
  return { kind, theirs, yours, label: takeCustomText(kind, theirs, yours) };
};

/**
 * What "Use in my calculator" writes and what Undo writes back. The targets go through the target list's own rules
 * (replaceTargets: duplicates merged, Chameleon single-only); the pins are the loaded recipe objects; the form gets every
 * setting and the profile. Ironman links don't carry a price source (shareInputFromState writes the hidden switch as
 * false), so the player's stays. `takeCustom` (the tick) also replaces the custom rates / the link's price source's prices.
 * A link whose every target is gone still adopts its settings and an empty list (the UI may offer nothing to adopt then).
 */
export const adoptPlan = (session: Pick<SharedSession, "state" | "custom">, own: OwnCalculator, takeCustom: boolean): AdoptPlan => {
  const shared = session.state;
  const keys: (keyof CalculationFormData)[] = [...SETTING_KEYS, "ironManView", ...(shared.form.ironManView ? [] : (["instantBuyPrices"] as const))];
  const write: CalculatorWrite = { targets: replaceTargets(own.targets, shared.targets).next, form: pick(shared.form, keys), pins: [...shared.pins] };
  const undo: CalculatorWrite = { targets: [...own.targets], form: pick(own.form, keys), pins: [...own.pins] };

  const offer = takeCustom ? takeCustomOffer(session, own) : null;
  if (offer?.kind === "rates") {
    write.customRates = { ...(shared.customRates ?? {}) };
    undo.customRates = definedRates(own.customRates);
  } else if (offer?.kind === "prices") {
    const source = sourceOf(shared.form);
    write.customPrices = { source, prices: new Map(shared.customPrices ?? []) };
    undo.customPrices = { source, prices: new Map(own.customPrices[source]) };
  }

  return { write, undo, toast: adoptedToast(own.pins.length, offer ? { kind: offer.kind, replaced: offer.yours } : null) };
};
