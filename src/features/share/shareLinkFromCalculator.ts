// The Share popover's model (research/share/mockup/NOTES.md "The popover"; docs/revamp/share-links.md §4): the player's
// calculator → the link to copy, and the options that apply. Pure and synchronous, so the popover can build the link and
// write the clipboard inside the click (Copy must happen in the user gesture). A link over 1,900 characters isn't ready
// here: `url` is null and the popover asks the API for the /s/ link (shareClient.makeShareLink) while it says "Making a
// short link…".
//
// Options only when they apply, i.e. when the shown result used them: the custom rates (Ironman) / prices (Normal), on by
// default (without them the link's numbers differ from the player's), and the inventory, off by default (D12: anyone with
// the link sees every shard the player owns).

import { shareInputFromState, type InventoryState, type ShareShardRef } from "../../share/appState";
import { encodeShare, needsStoredLink, SHARE_SITE_URL, shareCodeUrl } from "../../share/codec";
import type { ShareInput } from "../../share/types";
import type { CalculationFormData } from "../../schemas";
import type { RecipeOverride } from "../../types/types";
import type { Target } from "../calculator/targets";
import { plural, SHARE_OPTION_TEXT, SHARE_TEXT } from "./shareText";

export interface ShareOptions {
  /** Include the custom rates (Ironman) / prices (Normal), when the result used them. */
  includeCustom: boolean;
  /** Include the inventory, when the result used it. */
  includeInventory: boolean;
}

/** The popover's defaults: custom rates / prices on (they apply only when used), the inventory off (D12). */
export const DEFAULT_SHARE_OPTIONS: ShareOptions = { includeCustom: true, includeInventory: false };

export interface CalculatorShareSource {
  form: CalculationFormData;
  /** The target list (CalculatorApi.targets), in the player's order. */
  targets: readonly Target[];
  /** Pinned recipes (CalculatorApi.overrides). */
  pins: readonly RecipeOverride[];
  /** The loaded shards (display id ↔ internal id). */
  shards: readonly ShareShardRef[];
  /** The player's custom rates (the You store). */
  customRates: Readonly<Record<string, number | undefined>>;
  /** The player's custom prices for the form's price source. */
  customPrices: ReadonlyMap<string, number>;
  /** What the shown result was planned against: CalculatorApi.inventory's `forResult` (an optimizer step's own, B16), `disabled`, `attributes`. */
  inventory: InventoryState;
  /** The shown result's flags: it used the custom rates / prices (`customUsed`), it used the inventory (CalculatorApi.outcomeUsedInventory). */
  used: { custom: boolean; inventory: boolean };
  /** The build's data version (`__SHARE_DATA_VERSION__`). */
  dataVersion: string;
  /** Now, in ms (Date.now()): the link's "shared" date. */
  now: number;
  /** The origin links point to; default https://skyshards.com. */
  site?: string;
}

export interface ShareOptionModel {
  key: "custom" | "inventory";
  /** "Include my custom rates (12)", "Include my custom prices (3)", "Include my inventory (240 types)". */
  label: string;
  hint: string;
  /** The count in the label: "12", "240 types". */
  count: string;
  on: boolean;
}

export type ShareLinkModel =
  /** Share is unavailable; `reason` is its tooltip ("Pick a target shard first"). */
  | { ok: false; reason: string }
  | {
      ok: true;
      input: ShareInput;
      code: string;
      /** https://skyshards.com/c/<code>: what is copied when the API can't make a short link (it still works). */
      codeUrl: string;
      /** The link to copy now: the /c/ link, or null while a long one waits for its /s/ link. */
      url: string | null;
      /** Over 1,900 characters: Discord shows no preview, so the API stores it as /s/<id>. */
      long: boolean;
      /** codeUrl's length (the "it is 1,928 characters long" note when no short link could be made). */
      length: number;
      /** Only the options that apply, custom first. */
      options: ShareOptionModel[];
    };

const definedRates = (rates: Readonly<Record<string, number | undefined>>, known: ReadonlySet<string>): Record<string, number> =>
  Object.fromEntries(Object.entries(rates).filter((entry): entry is [string, number] => Number.isFinite(entry[1]) && known.has(entry[0])));

const knownPrices = (prices: ReadonlyMap<string, number>, known: ReadonlySet<string>): Map<string, number> =>
  new Map([...prices].filter(([id, price]) => Number.isFinite(price) && known.has(id)));

/**
 * Whether a calculation with this form used custom values: Ironman reads the custom rates, Normal the custom prices of its
 * price source, whenever any are set (services/calculationParams.ts). For `used.custom` from the shown result's form.
 */
export const customUsed = (
  form: Pick<CalculationFormData, "ironManView">,
  customRates: Readonly<Record<string, number | undefined>>,
  customPrices: ReadonlyMap<string, number>,
): boolean => (form.ironManView ? Object.values(customRates).some((rate) => typeof rate === "number") : customPrices.size > 0);

/**
 * The popover's link and options for the calculator as it is. Unavailable without a target (nothing to calculate). The
 * link carries the targets, the settings that differ from the defaults, the pins, and only the overlays that apply and
 * are on; the inventory goes with its excluded shards and attribute levels (what the result was planned with).
 */
export const shareLinkFromCalculator = (source: CalculatorShareSource, options: ShareOptions = DEFAULT_SHARE_OPTIONS): ShareLinkModel => {
  const known = new Set(source.shards.map((shard) => shard.id));
  if (!source.targets.some((target) => known.has(target.shard))) return { ok: false, reason: SHARE_TEXT.noTarget };

  const ironman = source.form.ironManView;
  const rates = ironman ? definedRates(source.customRates, known) : {};
  const prices = ironman ? new Map<string, number>() : knownPrices(source.customPrices, known);
  const customCount = ironman ? Object.keys(rates).length : prices.size;
  const customApplies = source.used.custom && customCount > 0;
  const inventoryApplies = source.used.inventory && source.inventory.owned.size > 0;
  const includeCustom = customApplies && options.includeCustom;
  const includeInventory = inventoryApplies && options.includeInventory;

  const input = shareInputFromState({
    form: source.form,
    targets: source.targets,
    pins: source.pins,
    shards: source.shards,
    dataVersion: source.dataVersion,
    now: source.now,
    customRates: includeCustom && ironman ? rates : null,
    customPrices: includeCustom && !ironman ? prices : null,
    inventory: includeInventory ? source.inventory : null,
  });
  const code = encodeShare(input);
  const codeUrl = shareCodeUrl(code, (source.site ?? SHARE_SITE_URL).replace(/\/+$/, ""));
  const long = needsStoredLink(code);

  const custom = ironman ? SHARE_OPTION_TEXT.customRates : SHARE_OPTION_TEXT.customPrices;
  const types = source.inventory.owned.size;
  const shown: ShareOptionModel[] = [
    ...(customApplies
      ? [{ key: "custom" as const, label: custom.label(customCount), hint: custom.hint, count: customCount.toLocaleString("en-US"), on: includeCustom }]
      : []),
    ...(inventoryApplies
      ? [
          {
            key: "inventory" as const,
            label: SHARE_OPTION_TEXT.inventory.label(types),
            hint: SHARE_OPTION_TEXT.inventory.hint,
            count: plural(types, "type"),
            on: includeInventory,
          },
        ]
      : []),
  ];

  return { ok: true, input, code, codeUrl, url: long ? null : codeUrl, long, length: codeUrl.length, options: shown };
};
