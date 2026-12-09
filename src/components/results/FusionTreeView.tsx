import { useMemo, useState } from "react";
import type { CalculationResult, CalculationParams, Data, InventoryCalculationResult, RecipeOverride } from "../../types/types";
import { InventoryRecipeTreeNode, RecipeTreeNode, useTreeExpansion } from "../tree";
import { useCopyToClipboard } from "../../hooks";
import { CopyTreeModal } from "../modals";
import { FusionTreePanel } from "./FusionTreePanel";
import { noFrillsTreeString, skyHanniTreeString, skyOceanInventoryTreeString, skyOceanTreeString } from "./treeExport";

interface FusionTreeViewProps {
  /** A standard result, or an inventory one (multi-shard mode with Use Inventory: a tree with inventory leaves). */
  result: CalculationResult | InventoryCalculationResult;
  data: Data;
  params: CalculationParams;
  recipeOverrides: RecipeOverride[];
  onRecipeOverridesUpdate: (overrides: RecipeOverride[]) => void;
  onShowActiveAlternatives: () => void;
  ironManView: boolean;
}

/** An inventory result carries what is left of the inventory; a standard one doesn't. */
const isInventoryResult = (result: CalculationResult | InventoryCalculationResult): result is InventoryCalculationResult => "remainingInventory" in result;

/** The fusion tree of one result, with copy-to-mod export. */
export const FusionTreeView = ({
  result,
  data,
  params,
  recipeOverrides,
  onRecipeOverridesUpdate,
  onShowActiveAlternatives,
  ironManView,
}: FusionTreeViewProps) => {
  // Keyed by content, not identity: a recalculation that yields the same tree keeps what the user expanded.
  const treeKey = useMemo(() => JSON.stringify(result.tree), [result.tree]);
  const { expandedStates, toggle, expandAll, collapseAll } = useTreeExpansion(treeKey);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const copyToClipboard = useCopyToClipboard();

  if (!result.tree) return null;
  const treeProps = {
    data,
    isTopLevel: true,
    totalShardsProduced: result.totalShardsProduced,
    nodeId: "root",
    expandedStates,
    onToggle: toggle,
    ironManView,
  };

  // Inventory trees: SkyOcean gets the inventory form (owned shards as plain nodes; it counts the Hunting Box
  // itself), and "count owned" is offered, as for a single target.
  const inventoryResult = isInventoryResult(result) ? result : null;
  const standardTree = isInventoryResult(result) ? null : result.tree;
  const tree = result.tree;

  return (
    <>
      <FusionTreePanel
        params={params}
        recipeOverrides={recipeOverrides}
        onRecipeOverridesUpdate={onRecipeOverridesUpdate}
        onShowActiveAlternatives={onShowActiveAlternatives}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        onCopyTree={() => setCopyModalOpen(true)}
      >
        {(showAlternatives) =>
          standardTree ? (
            <RecipeTreeNode tree={standardTree} onShowAlternatives={showAlternatives} {...treeProps} />
          ) : (
            <InventoryRecipeTreeNode
              tree={tree}
              onShowAlternatives={showAlternatives}
              remainingInventory={inventoryResult?.remainingInventory}
              {...treeProps}
            />
          )
        }
      </FusionTreePanel>
      <CopyTreeModal
        open={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        onCopySkyOcean={() => void copyToClipboard(standardTree ? skyOceanTreeString(standardTree) : skyOceanInventoryTreeString(tree), "SkyOcean")}
        onCopyNoFrills={(options) => void copyToClipboard(noFrillsTreeString(tree, data, options), "NoFrills")}
        onCopySkyHanni={(options) => void copyToClipboard(skyHanniTreeString(tree, data, options), "SkyHanni")}
        inventoryMode={!!inventoryResult}
      />
    </>
  );
};
