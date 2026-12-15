import { useEffect, useState } from "react";
import { requestChainTree } from "../../../components/profit/profitClient";
import type { Loaded } from "../../../components/profit/types";
import type { MarketSettings } from "../../../services";
import type { RecipeTree } from "../../../types/types";

/**
 * The quantified cheapest tree of a best path (a Fusions → Best path row), from the profit worker; null until its first
 * answer. A new market or new settings keep the last tree on screen until the new one arrives (recalculation keeps the
 * last result visible).
 */
export const useChainTree = (loaded: Loaded, settings: MarketSettings, outputId: string): RecipeTree | null => {
  const [tree, setTree] = useState<{ id: string; tree: RecipeTree } | null>(null);
  useEffect(() => {
    let current = true;
    requestChainTree(loaded, settings, outputId)
      .then((result) => {
        if (current && result) setTree({ id: outputId, tree: result });
      })
      .catch((error: unknown) => console.error(error));
    return () => {
      current = false;
    };
  }, [loaded, settings, outputId]);
  return tree && tree.id === outputId ? tree.tree : null;
};
