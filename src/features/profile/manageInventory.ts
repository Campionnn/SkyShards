import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * Who opens Manage Inventory when the header profile chip asks for it (connected-site S-YOU-02). A page that already
 * shows its own `InventoryManagementModal` with page behaviour (the calculator: an attribute click sets its target, the
 * import sets the form's levels and recalculates) registers itself with `useOwnManageInventory`; everywhere else the
 * app-wide `ManageInventoryHost` opens one. So there is only ever one Manage Inventory dialog, and nothing the page's
 * own dialog does is lost.
 */

type Opener = () => void;

/** Pages that open their own dialog; the last one registered wins. */
const openers: Opener[] = [];
let hostOpen = false;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of [...listeners]) listener();
};

/** For `useSyncExternalStore` (and tests). */
export const subscribeManageInventoryHost = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether the app-wide dialog is open. */
export const isManageInventoryHostOpen = (): boolean => hostOpen;

/** Opens Manage Inventory: the page's own dialog when it has one, else the app-wide one. */
export const openManageInventory = (): void => {
  const opener = openers[openers.length - 1];
  if (opener) return opener();
  if (hostOpen) return;
  hostOpen = true;
  emit();
};

/** Closes the app-wide dialog. */
export const closeManageInventoryHost = (): void => {
  if (!hostOpen) return;
  hostOpen = false;
  emit();
};

/** A page's own dialog takes the chip's requests until the returned function is called. */
export const registerManageInventoryOpener = (open: Opener): (() => void) => {
  const entry: Opener = () => open();
  openers.push(entry);
  return () => {
    const at = openers.indexOf(entry);
    if (at >= 0) openers.splice(at, 1);
  };
};

/** Whether the app-wide dialog is open (ManageInventoryHost). */
export const useManageInventoryHostOpen = (): boolean =>
  useSyncExternalStore(subscribeManageInventoryHost, isManageInventoryHostOpen, isManageInventoryHostOpen);

/** While mounted, `openManageInventory()` calls `open` (the latest one) instead of the app-wide dialog. */
export const useOwnManageInventory = (open: Opener): void => {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => registerManageInventoryOpener(() => latest.current()), []);
};
