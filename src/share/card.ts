// The card of a share (docs/revamp/share-links.md §3): one model, built from the link's inputs (D12: never a result), that
// the Discord embed (embed.ts), the images (image.ts) and the Share dialog's preview all draw. Pure: the Pages Function
// builds it from a decoded code and the build's ShareMeta.
//
// Its words are the calculator's own: the settings rows' labels and values (settings/values.ts `sectionLabel` /
// `sectionValue`), quantities as the tree and Materials Needed write them ("2x Caiman"), pages as the nav names them.
// values.ts pulls the utilities barrel, which the Function can't type-check, so its texts are copied here and card.test.ts
// compares them with the originals.

import { KUUDRA_TIERS, LEVELED_SHARDS } from "../constants/calculator";
import { formatNumberText } from "../components/ui/numberText";
import { fusionLinesLink, recipesLink } from "../features/links/shardLinks";
import { formatLargeNumber } from "../utilities/format";
import { shareDefaultCraftPenalty } from "./codec";
import { utf8Bytes } from "./componentEmbed";
import type { CardButton, CardModel, CardTarget, ShareInput, ShareMeta } from "./types";

/** Discord cuts link-preview titles past this many bytes. */
export const CARD_TITLE_MAX_BYTES = 70;

const thousands = (n: number): string => n.toLocaleString("en-US");

const plural = (n: number, one: string, many = `${one}s`): string => `${thousands(n)} ${n === 1 ? one : many}`;

/** A quantity as the site writes it: "64x", "1,000x". */
export const quantityText = (quantity: number): string => `${thousands(quantity)}x`;

/** "1x Tiamat", "1,000x Grove" (the tree rows' and Materials Needed's form). */
export const targetText = (name: string, quantity: number): string => `${quantityText(quantity)} ${name}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "shared 16 Dec 2026" (UTC, from unix minutes). */
export const sharedDateText = (sharedAt: number): string => {
  const date = new Date(sharedAt * 60_000);
  return Number.isNaN(date.getTime()) ? "shared" : `shared ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

// ─── The settings line (the settings rows' labels and values, settings/values.ts) ─────────────────

/** features/calculator/format.ts `coinsText`: "1,000 coins", "29.02K coins", "1 coin". */
const coinsText = (value: number): string => {
  const abs = Math.abs(value);
  const n = abs < 10_000 ? (abs < 10 ? String(Math.round(abs * 100) / 100) : Math.round(abs).toLocaleString("en-US")) : formatLargeNumber(abs);
  return `${value < 0 ? "−" : ""}${n} ${n === "1" ? "coin" : "coins"}`;
};

/** values.ts `craftText`: "0.8 s" (Ironman), "1,000 coins" (Normal). */
const craftText = (input: ShareInput): string => {
  const ironman = input.profile !== "normal";
  const penalty = input.settings.craftPenalty ?? shareDefaultCraftPenalty(ironman);
  return ironman ? `${Math.round(penalty * 100) / 100} s` : coinsText(penalty);
};

/** values.ts `moneySet`: Money per Hour counts only when finite and above 0. */
const moneySet = (money: number | undefined): money is number => typeof money === "number" && Number.isFinite(money) && money > 0;

/**
 * The settings as the calculator's rows show them, label first, leaving out rows that say nothing is set; the profile's
 * rows only (values.ts `railSections`). Ironman: "Hunting Fortune 145", "Safari Hunting Fortune 40", "Shard Levels 5/9
 * maxed", "Kraken T5" (+ " (2.5m coins / hr)"), "Craft Penalty 0.8 s", "Exclude Chameleon, Wooden Bait". Normal:
 * "Crocodile level 10", "Craft Penalty 1,000 coins", "Instant Buy prices" / "Buy Order prices". Craft Penalty always shows.
 */
export const cardSettingsParts = (input: ShareInput): string[] => {
  const s = input.settings;
  const level = (key: (typeof LEVELED_SHARDS)[number]["key"]) => Number(s[key] ?? 0);
  const craft = `Craft Penalty ${craftText(input)}`;
  if (input.profile === "normal") {
    const crocodile = level("crocodileLevel");
    return [...(crocodile > 0 ? [`Crocodile level ${crocodile}`] : []), craft, input.instantBuyPrices ? "Instant Buy prices" : "Buy Order prices"];
  }
  const parts: string[] = [];
  if (s.hunterFortune) parts.push(`Hunting Fortune ${s.hunterFortune.toLocaleString("en-US")}`);
  if (s.safariFortune) parts.push(`Safari Hunting Fortune ${s.safariFortune.toLocaleString("en-US")}`);
  const levels = LEVELED_SHARDS.map(({ key }) => level(key));
  if (levels.some((value) => value > 0)) parts.push(`Shard Levels ${levels.filter((value) => value >= 10).length}/${levels.length} maxed`);
  const tier = s.kuudraTier ?? "none";
  if (tier !== "none") {
    const label = KUUDRA_TIERS.find((t) => t.value === tier)?.label ?? tier;
    parts.push(`Kraken ${label}${moneySet(s.moneyPerHour) ? ` (${formatNumberText(s.moneyPerHour, "coins")} coins / hr)` : ""}`);
  }
  parts.push(craft);
  const excluded = [s.excludeChameleon && "Chameleon", s.noWoodenBait && "Wooden Bait"].filter((word): word is string => !!word);
  if (excluded.length) parts.push(`Exclude ${excluded.join(", ")}`);
  return parts;
};

/** The card's settings line: "Ironman · Hunting Fortune 145 · Shard Levels 5/9 maxed · Kraken T5 · Craft Penalty 0.8 s". */
export const cardSettingsLine = (input: ShareInput): string => [input.profile === "normal" ? "Normal" : "Ironman", ...cardSettingsParts(input)].join(" · ");

// ─── The card ─────────────────────────────────────────────────────────────────────────────────────

/**
 * "1x Tiamat"; several: "5 shards: 64x Python, 2x Tiamat +3 more", as many names as fit in 70 bytes. Targets this build
 * can't name count in the total and in "+N more".
 */
export const cardTitle = (targets: readonly Pick<CardTarget, "name" | "quantity">[], unknownTargets = 0): string => {
  const total = targets.length + unknownTargets;
  if (total === 0) return "Shared calculation";
  const items = targets.map((target) => targetText(target.name, target.quantity));
  if (total === 1 && items.length === 1 && utf8Bytes(items[0]) <= CARD_TITLE_MAX_BYTES) return items[0];
  const prefix = `${plural(total, "shard")}: `;
  let length = utf8Bytes(prefix);
  let fits = 0;
  // The longest run of names that fits with its "+N more" tail.
  for (let k = 1; k <= items.length; k++) {
    length += utf8Bytes(items[k - 1]) + (k > 1 ? 2 : 0);
    const rest = total - k;
    if (length + (rest > 0 ? utf8Bytes(` +${thousands(rest)} more`) : 0) > CARD_TITLE_MAX_BYTES) break;
    fits = k;
  }
  if (fits === 0) return plural(total, "shard");
  const rest = total - fits;
  return `${prefix}${items.slice(0, fits).join(", ")}${rest > 0 ? ` +${thousands(rest)} more` : ""}`;
};

/** The counts as words, in this order: "2 pinned recipes", "custom rates (12)", "custom prices (3)", "uses an inventory". */
export const cardNotes = (counts: CardModel["counts"]): string[] => [
  ...(counts.pins > 0 ? [plural(counts.pins, "pinned recipe")] : []),
  ...(counts.customRates > 0 ? [`custom rates (${thousands(counts.customRates)})`] : []),
  ...(counts.customPrices > 0 ? [`custom prices (${thousands(counts.customPrices)})`] : []),
  ...(counts.inventoryIncluded ? ["uses an inventory"] : []),
];

export interface CardUrls {
  /** The site origin, "https://skyshards.com". */
  site: string;
  /** The API origin (images); not used by the card itself. */
  api?: string;
  /** The share's path: "/c/<code>" or "/s/<id>". */
  path: string;
}

/**
 * The card for a share: its title, settings line, targets (with names, rarities and icons from `meta`), counts, date and
 * buttons, named as the nav names the pages ("Open in Calculator", "<first target> Recipes", "Fusion Lines"). Never shows the
 * inventory's contents.
 * `extra.unknownTargets`: targets the decoder already dropped (decodeShare's `droppedTargets`), counted with the rest.
 */
export const shareCard = (input: ShareInput, meta: ShareMeta, urls: CardUrls, extra: { unknownTargets?: number } = {}): CardModel => {
  const site = urls.site.replace(/\/+$/, "");
  const url = `${site}${urls.path.startsWith("/") ? "" : "/"}${urls.path}`;
  const targets: CardTarget[] = [];
  let unknownTargets = Math.max(0, Math.floor(extra.unknownTargets ?? 0));
  for (const target of input.targets) {
    const shard = meta.shards[target.internalId];
    if (!shard) {
      unknownTargets++;
      continue;
    }
    const [displayId, name, rarity, slug] = shard;
    targets.push({ internalId: target.internalId, displayId, name, rarity, slug, quantity: target.quantity, iconPath: `/shardIcons/${displayId}.png` });
  }
  const counts = {
    pins: input.pins.length,
    customRates: Object.keys(input.customRates ?? {}).length,
    customPrices: Object.keys(input.customPrices ?? {}).length,
    inventoryIncluded: input.inventory !== undefined,
  };
  const first = targets[0];
  const buttons: CardButton[] = [{ label: "Open in Calculator", url }];
  if (first)
    buttons.push({ label: `${first.name} Recipes`, url: `${site}${recipesLink(first)}` }, { label: "Fusion Lines", url: `${site}${fusionLinesLink(first)}` });
  return {
    title: cardTitle(targets, unknownTargets),
    settingsLine: cardSettingsLine(input),
    targets,
    unknownTargets,
    counts,
    notes: cardNotes(counts),
    profile: input.profile,
    sharedDate: sharedDateText(input.sharedAt),
    sharedAt: input.sharedAt,
    dataVersion: input.dataVersion,
    dataChanged: input.dataVersion !== meta.dataVersion,
    url,
    siteUrl: site,
    buttons,
  };
};
