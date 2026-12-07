import { lazy, Suspense } from "react";
import { useManageInventoryHostOpen } from "./manageInventory";

// The dialog, the import code and the calculator link load when first opened: the header is on every page, the dialog
// only when asked for.
const ManageInventoryDialog = lazy(() => import("./ManageInventoryDialog").then((m) => ({ default: m.ManageInventoryDialog })));

/**
 * The app-wide Manage Inventory (connected-site S-YOU-02), for the header chip on pages without their own (every page but
 * the calculator, which registers its own with `useOwnManageInventory`): ManageInventoryDialog, while open.
 */
export const ManageInventoryHost = () => {
  const open = useManageInventoryHostOpen();
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <ManageInventoryDialog />
    </Suspense>
  );
};
