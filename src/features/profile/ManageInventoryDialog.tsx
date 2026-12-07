import { useNavigate } from "react-router-dom";
import { remainingToMax } from "../../components/calculator/targetQuantity";
// The file, not the modals barrel.
import { InventoryManagementModal } from "../../components/modals/InventoryManagementModal";
// The file, not the hooks barrel: the barrel's useCustomRates imports this feature.
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { DataService } from "../../services";
import { calculatorLink } from "../links";
import { closeManageInventoryHost } from "./manageInventory";
import { setDisabledShards, setInventory, setOwnedAttributes } from "./youStore";
import { useYou } from "./useYou";

/**
 * The app-wide Manage Inventory dialog (ManageInventoryHost loads this chunk when the chip first asks for it). Same dialog,
 * same You store as the pages': the import sets the calculator form's shard levels (as Profits' does), and an attribute
 * click opens the calculator with that shard as the target for what is left to max it (`/?shard=…&qty=…`), like the
 * calculator's own dialog does in place.
 */
export const ManageInventoryDialog = () => {
  const inventory = useYou((you) => you.inventory);
  const ownedAttributes = useYou((you) => you.ownedAttributes);
  const disabledShards = useYou((you) => you.disabledShards);
  const { form, setForm } = useCalculatorState();
  const navigate = useNavigate();

  const openInCalculator = async (shardId: string) => {
    try {
      const shard = (await DataService.getInstance().loadShards()).find((s) => s.id === shardId);
      if (shard) navigate(calculatorLink(shard, remainingToMax(shard.rarity, ownedAttributes.get(shardId))));
    } catch (error) {
      console.error("Failed to open the shard in the calculator:", error);
    }
  };

  return (
    <InventoryManagementModal
      open
      onClose={closeManageInventoryHost}
      inventory={inventory}
      ownedAttributes={ownedAttributes}
      onInventoryChange={setInventory}
      onOwnedAttributesChange={setOwnedAttributes}
      disabledShards={disabledShards}
      onDisabledShardsChange={setDisabledShards}
      onShardClick={(shardId) => void openInCalculator(shardId)}
      onShardLevelsImport={(levels) => setForm({ ...form, ...levels })}
    />
  );
};
