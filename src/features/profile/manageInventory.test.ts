import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeManageInventoryHost,
  isManageInventoryHostOpen,
  openManageInventory,
  registerManageInventoryOpener,
  subscribeManageInventoryHost,
} from "./manageInventory";

describe("Manage Inventory from the header chip", () => {
  afterEach(() => closeManageInventoryHost());

  it("opens the app-wide dialog when no page has its own (once), and closes it", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeManageInventoryHost(listener);
    openManageInventory();
    openManageInventory();
    expect(isManageInventoryHostOpen()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    closeManageInventoryHost();
    closeManageInventoryHost();
    expect(isManageInventoryHostOpen()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("a page's own dialog takes the request instead (never two dialogs), until it unregisters", () => {
    const own = vi.fn();
    const unregister = registerManageInventoryOpener(own);
    openManageInventory();
    expect(own).toHaveBeenCalledTimes(1);
    expect(isManageInventoryHostOpen()).toBe(false);
    unregister();
    unregister(); // twice is harmless
    openManageInventory();
    expect(own).toHaveBeenCalledTimes(1);
    expect(isManageInventoryHostOpen()).toBe(true);
  });

  it("the last page registered wins; the earlier one takes over again when it leaves", () => {
    const first = vi.fn();
    const second = vi.fn();
    const leaveFirst = registerManageInventoryOpener(first);
    const leaveSecond = registerManageInventoryOpener(second);
    openManageInventory();
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
    leaveSecond();
    openManageInventory();
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
    leaveFirst();
  });
});
