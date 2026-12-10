import { createElement, useCallback } from "react";
import { Copy, FlaskConical, Maximize2, PackageX, Pickaxe, Route, ShoppingCart } from "lucide-react";
import type { ContextMenuEntry } from "../../../components/ui";
import { useCopyWithToast } from "../../shard/labelParts";
import { sheetLinks } from "../../shard/sheetLinks";
import { useCalculator } from "../context";
import { useTreeState } from "./treeState";
import { viewWays } from "./ways";
import { useDontUseInventory } from "./waysActions";

// A tree row's / step's right-click menu (also Shift+F10 on the focused row; mockup-spec §3): Ways to make <Shard>… ·
// All other ways… (the Alternative Recipes dialog in one step, like the old gear; judge 2026-12-09) · Farm instead / Buy
// instead · Don't use my inventory for this · Copy name · Open in Recipes. Shortcuts only: every item is also in the
// inspector or on the shard's own label. Items that don't apply are left out (no disabled item with a title-only reason).

export interface RowMenuTarget {
  shard: string;
  /** Made by a recipe now (Farm / Buy instead only makes sense then). */
  made: boolean;
  /** Opens the inspector on this row. */
  onWays: () => void;
}

export const useRowMenu = () => {
  const { labels, ironManView, useInventory, inventory } = useCalculator();
  const { options, pin, setAll } = useTreeState();
  const copy = useCopyWithToast();
  const dontUse = useDontUseInventory();
  return useCallback(
    ({ shard, made, onWays }: RowMenuTarget): ContextMenuEntry[] => {
      const name = labels[shard]?.name;
      if (!name) return [];
      const ways = viewWays(options.get(shard));
      const entries: ContextMenuEntry[] = [
        { heading: name },
        { label: `Ways to make ${name}…`, icon: createElement(Route), shortcut: "Enter", onSelect: onWays },
      ];
      // Not when it is priced and has no other way (before pricing the dialog opens once it is).
      if (!ways || ways.others.length > 0)
        entries.push({
          label: "All other ways…",
          icon: createElement(Maximize2),
          onSelect: () => {
            // The inspector of this row, then its dialog on top.
            onWays();
            setAll(shard);
          },
        });
      if (made && ways?.direct)
        entries.push({
          label: ironManView ? "Farm instead" : "Buy instead",
          icon: createElement(ironManView ? Pickaxe : ShoppingCart),
          onSelect: () => pin(shard, null),
        });
      if (useInventory && (inventory.owned.get(shard) ?? 0) > 0 && !inventory.disabled.has(shard))
        entries.push({
          label: "Don’t use my inventory for this",
          icon: createElement(PackageX),
          onSelect: () => dontUse(shard),
        });
      entries.push(
        { separator: true },
        { label: "Copy name", icon: createElement(Copy), onSelect: () => void copy(name, `Copied “${name}”`) },
        { label: "Open in Recipes", icon: createElement(FlaskConical), href: sheetLinks({ name }).recipes },
      );
      return entries;
    },
    [labels, ironManView, useInventory, inventory, options, pin, setAll, copy, dontUse],
  );
};
