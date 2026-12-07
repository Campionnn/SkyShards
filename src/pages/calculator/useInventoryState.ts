import { setDisabledShards, setInventory, setOwnedAttributes, setUseInventory, useYou } from "../../features/profile";

/** The player's imported shards and attributes, and the inventory toggle: the You store, persisted to localStorage and shared by every page. */
export const useInventoryState = () => {
  const useInventory = useYou((you) => you.useInventory);
  const inventory = useYou((you) => you.inventory);
  const ownedAttributes = useYou((you) => you.ownedAttributes);
  /** Owned shards the player excluded from inventory-aware calculations. */
  const disabledShards = useYou((you) => you.disabledShards);

  return { useInventory, setUseInventory, inventory, setInventory, ownedAttributes, setOwnedAttributes, disabledShards, setDisabledShards };
};
