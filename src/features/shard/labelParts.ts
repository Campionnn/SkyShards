import { createElement, useCallback, useContext } from "react";
import { Calculator, ChartCandlestick, Copy, FlaskConical, Link2, PanelRightOpen, Waypoints, type LucideIcon } from "lucide-react";
import { remainingToMax } from "../../components/calculator/targetQuantity";
import type { ContextMenuEntry } from "../../components/ui/contextMenuContext";
import { ToastContext } from "../../components/ui/toastContext";
import { maxQuantityForRarity } from "../../constants";
import { SITE_URL } from "../../seo/routes";
import type { Shard } from "../../types/types";
import { copyText } from "../../utilities/clipboard";
import { getYouSnapshot } from "../profile";
import { sheetLinks } from "./sheetLinks";
import { useShardSheet } from "./sheetContext";

// The ShardLabel's look and its right-click menu (connected-site S-LABEL). No JSX here: ShardLabel.tsx stays a
// component-only file for react-refresh.

/** What a label shows: enough to draw the icon and the rarity-coloured name. */
export type LabelShard = Pick<Shard, "id" | "name" | "rarity">;

export type LabelSize = "s" | "m" | "l";

/** s: tables and dense rows · m: trees, lists, recipes (default) · l: card and grid headers. Full literal class strings. */
export const LABEL_SIZES: Readonly<Record<LabelSize, { icon: string; text: string; gap: string; quantity: string }>> = {
  s: { icon: "size-4", text: "text-secondary font-medium", gap: "gap-1", quantity: "text-secondary" },
  m: { icon: "size-5", text: "text-body font-medium", gap: "gap-1.5", quantity: "text-body" },
  l: { icon: "size-7", text: "text-title", gap: "gap-2", quantity: "text-title font-normal" },
};

/** Rarity colour, on shard names only. Full literal class strings (Tailwind must find them). */
const RARITY_TEXT: Readonly<Record<string, string>> = {
  common: "text-rarity-common",
  uncommon: "text-rarity-uncommon",
  rare: "text-rarity-rare",
  epic: "text-rarity-epic",
  legendary: "text-rarity-legendary",
};

export const rarityText = (rarity: string): string => RARITY_TEXT[rarity] ?? RARITY_TEXT.common;

/** "24x", "1,250x", "2.5x"; a string is shown as given; null: no quantity. */
export const quantityText = (quantity: number | string | null | undefined): string | null => {
  if (quantity === null || quantity === undefined || quantity === "") return null;
  if (typeof quantity === "string") return quantity;
  return Number.isFinite(quantity) ? `${quantity.toLocaleString("en-US", { maximumFractionDigits: 2 })}x` : null;
};

/** The calculator's quantity for a shard, as the sheet's Calculate carries it: what is left to max its attribute (none once maxed). */
export const calculateQuantity = (shard: Pick<Shard, "id" | "rarity">): number | null => {
  const fused = getYouSnapshot().ownedAttributes.get(shard.id) ?? 0;
  return fused >= maxQuantityForRarity(shard.rarity) ? null : remainingToMax(shard.rarity, fused);
};

/** The shard's address to share: always the canonical site, whichever host the page runs on. */
export const shareUrl = (shard: Pick<Shard, "name">): string => `${SITE_URL}${sheetLinks(shard).page}`;

/** Copies `text` and says so in a toast (when the page has a ToastProvider). */
export const useCopyWithToast = () => {
  const toasts = useContext(ToastContext);
  return useCallback(
    (text: string, done: string) =>
      copyText(text).then(
        () => toasts?.toast({ title: done, variant: "success" }),
        () => toasts?.toast({ title: "Couldn’t copy", description: "The browser didn’t allow it.", variant: "error" }),
      ),
    [toasts],
  );
};

const icon = (component: LucideIcon) => createElement(component);

/**
 * The right-click menu of every shard name (S-LABEL): Details · Calculate · Recipes · Fusion line · Market · Copy name ·
 * Copy link. The same actions as the sheet's buttons; the ones that go to a page are links. A shortcut, never the only way.
 * `anchor`: the label it was opened on (Details opens the peek there).
 */
export const useShardMenu = () => {
  const sheet = useShardSheet();
  const copy = useCopyWithToast();
  return useCallback(
    (shard: LabelShard, anchor?: HTMLElement | null): ContextMenuEntry[] => {
      const links = sheetLinks(shard, calculateQuantity(shard));
      const details: ContextMenuEntry[] = sheet.available
        ? [{ label: "Details", icon: icon(PanelRightOpen), shortcut: "Enter", onSelect: () => sheet.openShard(shard.id, { anchor }) }, { separator: true }]
        : [];
      return [
        { heading: shard.name },
        ...details,
        { label: "Calculate", icon: icon(Calculator), href: links.calculate },
        { label: "Recipes", icon: icon(FlaskConical), href: links.recipes },
        { label: "Fusion line", icon: icon(Waypoints), href: links.fusionLine },
        { label: "Market", icon: icon(ChartCandlestick), href: links.market },
        { separator: true },
        { label: "Copy name", icon: icon(Copy), onSelect: () => void copy(shard.name, `Copied “${shard.name}”`) },
        { label: "Copy link", icon: icon(Link2), onSelect: () => void copy(shareUrl(shard), `Copied the link to ${shard.name}`) },
      ];
    },
    [sheet, copy],
  );
};
