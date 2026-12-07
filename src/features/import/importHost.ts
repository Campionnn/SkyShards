import { useSyncExternalStore } from "react";

/**
 * Who shows "Import from Hypixel" (IMP-09): the calculator's import card, the header profile chip and Manage
 * Inventory's import line all call `openHypixelImport`, and the one app-wide dialog (its host, mounted once in the
 * layout) shows whatever was asked last. Like `features/profile/manageInventory.ts`, without React state, so any code
 * can ask. Nothing is fetched until a request says so (`autoStart`) or the player presses Import.
 */

export interface HypixelImportOptions {
  /** Fill in this username (default: the last import's). */
  username?: string;
  /** Ask for this profile instead of Hypixel's active one. */
  profileId?: string;
  /** Fetch right away (when the username is valid), e.g. "Refresh" on the last import. */
  autoStart?: boolean;
}

export interface HypixelImportRequest extends HypixelImportOptions {
  /** Changes with every `openHypixelImport` call, so asking again (even for the same thing) starts over. */
  id: number;
}

let request: HypixelImportRequest | null = null;
let lastId = 0;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of [...listeners]) listener();
};

/** For `useSyncExternalStore` (and tests). */
export const subscribeHypixelImport = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The open request, or null while the dialog is closed. */
export const getHypixelImportRequest = (): HypixelImportRequest | null => request;

/** Opens the import dialog, or starts it over with these options when it is open already. */
export const openHypixelImport = (options: HypixelImportOptions = {}): void => {
  const username = options.username?.trim();
  request = {
    id: ++lastId,
    ...(username ? { username } : {}),
    ...(options.profileId ? { profileId: options.profileId } : {}),
    ...(options.autoStart ? { autoStart: true } : {}),
  };
  emit();
};

/** Closes the import dialog. */
export const closeHypixelImport = (): void => {
  if (request === null) return;
  request = null;
  emit();
};

/** The open request (null = closed); the host renders the dialog while there is one. */
export const useHypixelImportRequest = (): HypixelImportRequest | null =>
  useSyncExternalStore(subscribeHypixelImport, getHypixelImportRequest, getHypixelImportRequest);
