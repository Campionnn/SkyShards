// The Share popover's model (research/share/mockup/NOTES.md "The popover"; docs/revamp/share-links.md §4): the player's
// calculator → the link to copy, and the options that apply. Pure and synchronous, so the popover can build the link and
// write the clipboard inside the click (Copy must happen in the user gesture). A link over 1,900 characters isn't ready
// here: `url` is null and the popover asks the API for the /s/ link (shareClient.makeShareLink) while it says "Making a
// short link…".
//
// Options only when they apply, i.e. when the shown result used them: the custom rates (Ironman) / prices (Normal), on by
// default (without them the link's numbers differ from the player's). Never the inventory (owner, 2026-12-16: "there
// should be no reason to share links with an inventory"): a result that used it still shares its inputs, and the popover
// says the link opens without it (`inventoryNote`). The codec keeps its inventory field; the app never writes it.

import { shareInputFromState, type ShareShardRef } from "../../share/appState";
import { encodeShare, needsStoredLink, SHARE_SITE_URL, shareCodeUrl } from "../../share/codec";
import type { ShareInput } from "../../share/types";
import type { CalculationFormData } from "../../schemas";
import type { RecipeOverride } from "../../types/types";
import type { Target } from "../calculator/targets";
import { SHARE_OPTION_TEXT, SHARE_TEXT } from "./shareText";

export interface ShareOptions {
  /** Include the custom rates (Ironman) / prices (Normal), when the result used them. */
  includeCustom: boolean;
}

/** The popover's defaults: custom rates / prices on (they apply only when used). */
export const DEFAULT_SHARE_OPTIONS: ShareOptions = { includeCustom: true };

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
  key: "custom";
  /** "Include my custom rates (12)", "Include my custom prices (3)". */
  label: string;
  hint: string;
  /** The count in the label: "12". */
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
      /** Only the options that apply. */
      options: ShareOptionModel[];
      /** The shown result used the inventory, which links never carry: "Links never include your inventory: it opens without it." */
      inventoryNote: string | null;
    };

const definedRates = (rates: Readonly<Record<string, number | undefined>>, known: ReadonlySet<string>): Record<string, number> =>
  Object.fromEntries(Object.entries(rates).filter((entry): entry is [string, number] => Number.isFinite(entry[1]) && known.has(entry[0])));

const knownPrices = (prices: ReadonlyMap<string, number>, known: ReadonlySet<string>): Map<string, number> =>
  new Map([...prices].filter(([id, price]) => Number.isFinite(price) && known.has(id)));

/** `used.custom` from the shown result's form (lives with the button's light helpers, which can't import this module). */
export { customUsed } from "./shareButtonModel";

/**
 * The popover's link and options for the calculator as it is. Unavailable without a target (nothing to calculate). The
 * link carries the targets, the settings that differ from the defaults, the pins and, when they apply and are on, the
 * custom rates / prices; never the inventory.
 */
export const shareLinkFromCalculator = (source: CalculatorShareSource, options: ShareOptions = DEFAULT_SHARE_OPTIONS): ShareLinkModel => {
  const known = new Set(source.shards.map((shard) => shard.id));
  if (!source.targets.some((target) => known.has(target.shard))) return { ok: false, reason: SHARE_TEXT.noTarget };

  const ironman = source.form.ironManView;
  const rates = ironman ? definedRates(source.customRates, known) : {};
  const prices = ironman ? new Map<string, number>() : knownPrices(source.customPrices, known);
  const customCount = ironman ? Object.keys(rates).length : prices.size;
  const customApplies = source.used.custom && customCount > 0;
  const includeCustom = customApplies && options.includeCustom;

  const input = shareInputFromState({
    form: source.form,
    targets: source.targets,
    pins: source.pins,
    shards: source.shards,
    dataVersion: source.dataVersion,
    now: source.now,
    customRates: includeCustom && ironman ? rates : null,
    customPrices: includeCustom && !ironman ? prices : null,
  });
  const code = encodeShare(input);
  const codeUrl = shareCodeUrl(code, (source.site ?? SHARE_SITE_URL).replace(/\/+$/, ""));
  const long = needsStoredLink(code);

  const custom = ironman ? SHARE_OPTION_TEXT.customRates : SHARE_OPTION_TEXT.customPrices;
  const shown: ShareOptionModel[] = customApplies
    ? [{ key: "custom", label: custom.label(customCount), hint: custom.hint, count: customCount.toLocaleString("en-US"), on: includeCustom }]
    : [];

  return {
    ok: true,
    input,
    code,
    codeUrl,
    url: long ? null : codeUrl,
    long,
    length: codeUrl.length,
    options: shown,
    inventoryNote: source.used.inventory ? SHARE_TEXT.inventoryNote : null,
  };
};
