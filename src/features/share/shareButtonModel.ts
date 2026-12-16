// The Share button's own rules (S8 lane share-popover), React-free and light: the button sits in the calculator's first
// chunk, so nothing here may import the codec (shareLinkFromCalculator, shareClient: they load with the popover, see
// shareRun.ts). Whether Share is available, which site a link points to, and the calculator's state as the popover's
// source (CalculatorShareSource), read at the click.

import type { CalculationFormData } from "../../schemas";
import type { RecipeOverride, Shard } from "../../types/types";
import type { Target } from "../calculator/targets";
import type { CustomPrices } from "../profile/youStore";
import type { CalculatorShareSource } from "./shareLinkFromCalculator";

/** The production site every link points to (share/codec SHARE_SITE_URL, repeated here to keep the codec out of this chunk). */
export const SHARE_PRODUCTION_SITE = "https://skyshards.com";

/** Share needs a target the loaded data knows (shareLinkFromCalculator's rule: else "Pick a target shard first"). */
export const shareAvailable = (targets: readonly Pick<Target, "shard">[], byId: ReadonlyMap<string, unknown>): boolean =>
  targets.some((target) => byId.has(target.shard));

/**
 * The origin a link is built on: https://skyshards.com on skyshards.com (www too), else the page's own origin and base
 * (a dev server, a preview deployment, the GitHub Pages build), so a link opens where it was made.
 */
export const shareSiteFor = (location: Pick<Location, "origin" | "hostname">, base: string): string =>
  /^(www\.)?skyshards\.com$/i.test(location.hostname) ? SHARE_PRODUCTION_SITE : `${location.origin}${base}`.replace(/\/+$/, "");

/**
 * Whether a calculation with this form used custom values: Ironman reads the custom rates, Normal the custom prices of its
 * price source, whenever any are set (services/calculationParams.ts). For `used.custom` from the shown result's form.
 */
export const customUsed = (
  form: Pick<CalculationFormData, "ironManView">,
  customRates: Readonly<Record<string, number | undefined>>,
  customPrices: ReadonlyMap<string, number>,
): boolean => (form.ironManView ? Object.values(customRates).some((rate) => typeof rate === "number") : customPrices.size > 0);

/** The custom prices a form reads: its price source's (Use Instant Buy Prices). */
export const pricesFor = (form: Pick<CalculationFormData, "instantBuyPrices">, prices: CustomPrices): ReadonlyMap<string, number> =>
  form.instantBuyPrices ? prices.instantBuy : prices.buyOrder;

/** What the button reads from the calculator (CalculatorApi) and the You store. */
export interface ShareButtonState {
  form: CalculationFormData;
  targets: readonly Target[];
  overrides: readonly RecipeOverride[];
  shards: readonly Shard[];
  /** The shown result's form (null while nothing is shown: the first run, an error). */
  outcomeForm: CalculationFormData | null;
  outcomeUsedInventory: boolean;
  useInventory: boolean;
  /** Owned shard types the shown result was planned against (CalculatorApi.inventory.forResult.size). */
  inventoryTypes: number;
  customRates: Readonly<Record<string, number | undefined>>;
  customPrices: CustomPrices;
}

/**
 * The popover's source at the click: the live form, targets and pins; the custom rates / prices the form reads; and what
 * the shown result used (custom values by its own form; the inventory when the result used one that isn't empty). Before
 * a result is shown, the live form and Use Inventory say what the coming one will use.
 */
export const shareSourceOf = (state: ShareButtonState, now: number, site?: string): CalculatorShareSource => {
  const usedForm = state.outcomeForm ?? state.form;
  return {
    form: state.form,
    targets: state.targets,
    pins: state.overrides,
    shards: state.shards,
    customRates: state.customRates,
    customPrices: pricesFor(state.form, state.customPrices),
    used: {
      custom: customUsed(usedForm, state.customRates, pricesFor(usedForm, state.customPrices)),
      inventory: (state.outcomeForm ? state.outcomeUsedInventory : state.useInventory) && state.inventoryTypes > 0,
    },
    dataVersion: __SHARE_DATA_VERSION__,
    now,
    ...(site ? { site } : {}),
  };
};
