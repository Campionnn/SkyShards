// The share feature's words, in one place (S8; research/share/mockup/NOTES.md "The full list", the mockup the owner is
// approving): a rename is one edit here. Apostrophes are typographic, as the mockup renders them and as the site's newer
// strings write them ("Don’t use my inventory for this"). Nothing here renames an existing label.
//
// Words the NOTES list doesn't have are marked NEW (proposed by share-logic, for the owner): the "unavailable" error, the
// custom part of the Use-in-my-calculator toast and the note for shards newer than this build; and (share-popover, after the
// owner's 2026-12-16 "no inventory in links at all", which dropped the "Include my inventory" option) the popover's note
// that a link opens without the player's inventory.

import type { ShareDecodeError, ShareProfile } from "../../share/types";

const count = (n: number): string => n.toLocaleString("en-US");

/** "1 type", "240 types", "1,234 pinned recipes". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;

/** "a", "a and b", "a, b and c" (the site writes lists without an Oxford comma). */
const listText = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

// ─── Share button / popover / sheet ───────────────────────────────────────────────────────────────

export const SHARE_TEXT = {
  /** The button (phone bar: an icon button with this name). */
  button: "Share",
  /** Share unavailable (no target yet): its KitTooltip under the name. */
  noTarget: "Pick a target shard first",
  /** The popover's and the sheet's title, and the field's name. */
  title: "Share link",
  discordPreview: "Discord preview",
  aboutLabel: "About share links",
  about:
    "Anyone with the link opens this calculation: your targets, settings and pinned recipes, calculated again when they open it (it never holds results). Discord shows a card for it.",
  copyLink: "Copy link",
  /** Under the options. */
  optionsChange: "Changing an option makes a new link and copies it.",
  /** NEW: the shown result used the inventory, which links never carry (owner, 2026-12-16). */
  inventoryNote: "Links never include your inventory: it opens without it.",
  tryAgain: "Try again",
} as const;

/** The popover's status line. */
export const SHARE_STATUS = {
  copied: "Copied",
  newLinkCopied: "New link copied",
  copyBelow: "Copy it below",
  shortening: "Making a short link…",
} as const;

export const SHARE_TOASTS = {
  /** Greenhouse's words. */
  copied: { title: "Share link copied!", description: "Paste this link in Discord or share with others" },
  refused: { title: "Couldn’t copy", description: "The link is selected: copy it with Ctrl+C." },
} as const;

/** The options (only when the shown result used them). No inventory option: links never carry one (owner, 2026-12-16). */
export const SHARE_OPTION_TEXT = {
  customRates: {
    label: (n: number) => `Include my custom rates (${count(n)})`,
    hint: "This result used your own rates. Without them the link opens with the default rates, so its numbers differ from yours.",
  },
  customPrices: {
    label: (n: number) => `Include my custom prices (${count(n)})`,
    hint: "This result used your own Bazaar prices for some shards. Without them the link uses live Bazaar prices for every shard.",
  },
} as const;

/** The API couldn't store a long link: the long /c/ link is copied anyway, with this instead of the preview (+ Try again). */
export const noDiscordCardText = (length: number): string =>
  `Discord won’t show a card for this link: it is ${count(length)} characters long and a short one couldn’t be made.`;

// ─── Shared view ──────────────────────────────────────────────────────────────────────────────────

export const SHARED_TEXT = {
  /** The banner's title (+ "?"). */
  title: "Shared calculation",
  hint: "Someone shared the inputs of a calculation: targets, settings and pinned recipes. The numbers are calculated now, with today’s data. Nothing here changes your calculator unless you choose Use in my calculator (you can undo it).",
  /** Primary (the one decision on the page); also the phone bar's button in the shared view. */
  use: "Use in my calculator",
  open: "Open my calculator",
  /** Right under the two buttons. */
  replaces: "Replaces your targets, settings and pinned recipes. You can undo.",
  /** The pill by the h1. */
  pill: "Shared",
  /** /s/ while the API answers. */
  loading: "Opening the link…",
  /** The settings column's INVENTORY meta without an inventory in the link. */
  inventoryNone: "Not in this link",
  /** The error states' way out. */
  openCalculator: "Open the calculator",
  reload: "Reload",
  tryAgain: "Try again",
  undo: "Undo",
} as const;

/** "Ironman" / "Normal" (the profile switch's words). */
export const profileText = (profile: ShareProfile): string => (profile === "normal" ? "Normal" : "Ironman");

/** The banner's line: "1x Tiamat · Ironman · shared 16 Dec 2026" (`title` = share-core's cardTitle, `sharedDate` = sharedDateText). */
export const sharedMetaText = (title: string, profile: ShareProfile, sharedDate: string): string => `${title} · ${profileText(profile)} · ${sharedDate}`;

/** The settings column's INVENTORY meta for the link's inventory: "Theirs · 240 types · 120 attributes". */
export const sharedInventoryMeta = (types: number, attributes: number): string =>
  ["Theirs", plural(types, "type"), ...(attributes > 0 ? [plural(attributes, "attribute")] : [])].join(" · ");

/** The banner's notes (one line each, only when they apply; "their" = the sender, "your" = the reader). */
export const SHARED_NOTES = {
  dataChanged: "Fusion data or rates changed since this link was made: the numbers are today’s.",
  livePrices: "Prices are today’s Bazaar prices.",
  /** A dropped target the page can name: "64x Python no longer exists and was left out." */
  droppedNamed: (target: string) => `${target} no longer exists and was left out.`,
  /** Dropped targets the page can't name. */
  droppedCount: (n: number) => `${plural(n, "shard")} in this link no longer ${n === 1 ? "exists" : "exist"} and ${n === 1 ? "was" : "were"} left out.`,
  /** NEW: targets past this build's registry (the link was made by a newer SkyShards; they don't exist *yet* here). */
  droppedNewer: (n: number) =>
    `${plural(n, "shard")} in this link ${n === 1 ? "is" : "are"} newer than this version of SkyShards: reload to see ${n === 1 ? "it" : "them"}.`,
  droppedPins: (n: number) => `${plural(n, "pinned recipe")} no longer ${n === 1 ? "works" : "work"} and ${n === 1 ? "was" : "were"} left out.`,
  customRates: (n: number) => `Uses their custom rates (${count(n)}).`,
  customPrices: (n: number) => `Uses their custom prices (${count(n)}).`,
  inventory: (types: number) => `Uses their inventory (${plural(types, "type")}) for this view only: it never replaces yours.`,
  notSaved: "Changes here aren’t saved.",
} as const;

export type CustomKind = "rates" | "prices";

const customWord = (kind: CustomKind): string => (kind === "prices" ? "custom prices" : "custom rates");

/** The tick under the banner's buttons: "Also take their 12 custom rates (replaces your 4)"; without own ones, no parenthesis. */
export const takeCustomText = (kind: CustomKind, theirs: number, yours: number): string =>
  `Also take their ${count(theirs)} ${customWord(kind)}${yours > 0 ? ` (replaces your ${count(yours)})` : ""}`;

/**
 * The toast after "Use in my calculator", counting what of the player's it replaced (Undo brings that back): "It replaced
 * your targets, settings and 2 pinned recipes."; without own pins "It replaced your targets and settings.". NEW: with the
 * tick, their custom rates / prices too ("…, 2 pinned recipes and 4 custom rates.").
 */
export const adoptedToast = (pinsReplaced: number, custom: { kind: CustomKind; replaced: number } | null) => ({
  title: "Now using the shared calculation",
  description: `It replaced your ${listText([
    "targets",
    "settings",
    ...(pinsReplaced > 0 ? [plural(pinsReplaced, "pinned recipe")] : []),
    ...(custom && custom.replaced > 0 ? [plural(custom.replaced, custom.kind === "prices" ? "custom price" : "custom rate")] : []),
  ])}.`,
});

// ─── Errors (they replace the page body: h1 "Calculator", the kit ErrorState, the way out) ─────

/** What went wrong with a link: a code that doesn't decode (the decoder's reason), a short link the API doesn't know or couldn't answer for. */
export type SharedErrorReason = ShareDecodeError | "not-found" | "unavailable";

export type SharedErrorKind = "broken" | "newer" | "gone" | "unavailable";

export const SHARED_ERROR_TEXT: Record<SharedErrorKind, { title: string; message: string }> = {
  broken: { title: "This link can’t be opened", message: "Part of it is missing: it may have been cut off when it was copied. Ask for the link again." },
  newer: { title: "This link is from a newer version of SkyShards", message: "Reload the page to update SkyShards, then open the link again." },
  gone: { title: "This link wasn’t found", message: "SkyShards couldn’t find this short link. Ask for the link again." },
  // NEW: the API didn't answer for a short link (network, timeout, 5xx). Not in the mockup; for the owner.
  unavailable: { title: "This link can’t be opened right now", message: "SkyShards couldn’t reach its server to open this short link. Try again in a moment." },
};

/** The reason in words, for the small detail line ("Share link: incomplete"). */
export const SHARED_REASON_WORDS: Record<SharedErrorReason, string> = {
  empty: "empty",
  "too-long": "too long",
  newer: "newer version",
  malformed: "incomplete",
  bounds: "out of range",
  "not-found": "not found",
  // NEW (see SHARED_ERROR_TEXT.unavailable).
  unavailable: "server unavailable",
};

export const sharedReasonDetail = (reason: SharedErrorReason): string => `Share link: ${SHARED_REASON_WORDS[reason]}`;
