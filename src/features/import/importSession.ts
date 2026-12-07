/**
 * The import dialog's rules that don't need React (useHuntingImport.ts holds the state): which rows are ticked, which
 * username to start from, what an error says, and the one batch that writes an import, with its Undo.
 */
import type { Dispatch, SetStateAction } from "react";
import type { CalculationFormData } from "../../schemas";
import type { HypixelProfileMeta, ImportedFormFields, ImportedFormKey } from "../../utilities";
import type { ImportRowKey } from "./fields";
import { HuntingImportError, type HuntingStatsResponse } from "./huntingImport";
import type { HypixelImportOptions } from "./importHost";
import type { ManualChoices } from "./manualSources";
import type { AppliedImport, ImportPreview } from "./preview";

// ─── Ticks ───

/**
 * The player's own ticks (row → ticked). A row they didn't touch follows its `defaultTicked`, so it updates when a
 * manual setting changes what the row would do; a row they touched keeps their choice. Cleared for a new answer.
 */
export type TickOverrides = ReadonlyMap<ImportRowKey, boolean>;

/** The ticked rows of a preview. */
export const tickedKeys = (preview: ImportPreview | null, overrides: TickOverrides): Set<ImportRowKey> =>
  new Set((preview?.rows ?? []).filter((row) => overrides.get(row.key) ?? row.defaultTicked).map((row) => row.key));

/** Ticks (true), unticks (false) or flips (undefined) one row. */
export const withTick = (overrides: TickOverrides, ticked: ReadonlySet<ImportRowKey>, key: ImportRowKey, value?: boolean): Map<ImportRowKey, boolean> =>
  new Map(overrides).set(key, value ?? !ticked.has(key));

/** How many ticked rows would change something (the Apply button's count). */
export const tickedChangeCount = (preview: ImportPreview | null, ticked: ReadonlySet<ImportRowKey>): number =>
  (preview?.rows ?? []).filter((row) => row.changed && ticked.has(row.key)).length;

// ─── Username and answers ───

/** The username the dialog starts with: the one asked for, else the last import's, else empty. */
export const initialUsername = (request: HypixelImportOptions | null, meta: HypixelProfileMeta | null): string =>
  request?.username?.trim() || meta?.username || "";

/** Whether an answer stays on screen while another loads: only for the same player (a profile switch, a refresh). */
export const keepsResponse = (response: HuntingStatsResponse | null, username: string): response is HuntingStatsResponse =>
  response !== null && response.username.toLowerCase() === username.trim().toLowerCase();

// ─── Errors ───

export interface ImportErrorState {
  message: string;
  /** HTTP status; 0 = unreachable, -1 = the site's own shard data failed to load. */
  status: number;
  /** 429: seconds to wait, and when that is over (ms since epoch). */
  retryAfter: number | null;
  retryAt: number | null;
}

const isAbort = (error: unknown): boolean => typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";

/** What the dialog says for a failed load; null for an abort (a newer load or closing the dialog: nothing to say). */
export const importErrorOf = (error: unknown, now: number = Date.now()): ImportErrorState | null => {
  if (isAbort(error)) return null;
  if (error instanceof HuntingImportError) {
    return {
      message: error.message,
      status: error.status,
      retryAfter: error.retryAfter,
      retryAt: error.retryAfter === null ? null : now + error.retryAfter * 1000,
    };
  }
  return { message: "Couldn't load the shard data. Check your connection and try again.", status: -1, retryAfter: null, retryAt: null };
};

// ─── Writing an import, and undoing it ───

/** What the player had before an apply, for Undo: only the parts the apply changed. */
export interface ImportUndoSnapshot {
  /** The previous values of the form fields the apply set. */
  form: ImportedFormFields;
  inventory?: Map<string, number>;
  ownedAttributes?: Map<string, number>;
  meta: HypixelProfileMeta | null;
}

export interface ImportBefore {
  form: CalculationFormData;
  inventory: ReadonlyMap<string, number>;
  ownedAttributes: ReadonlyMap<string, number>;
  meta: HypixelProfileMeta | null;
}

export const undoSnapshot = (applied: AppliedImport, before: ImportBefore): ImportUndoSnapshot => {
  const form: Record<string, unknown> = {};
  for (const key of Object.keys(applied.formPatch) as ImportedFormKey[]) form[key] = before.form[key];
  return {
    form: form as ImportedFormFields,
    ...(applied.inventory ? { inventory: new Map(before.inventory) } : {}),
    ...(applied.ownedAttributes ? { ownedAttributes: new Map(before.ownedAttributes) } : {}),
    meta: before.meta,
  };
};

/** The setters an import writes through: the calculator form (context) and the You store. */
export interface ImportWriters {
  setForm: Dispatch<SetStateAction<CalculationFormData>>;
  setInventory: (inventory: Map<string, number>) => void;
  setOwnedAttributes: (attributes: Map<string, number>) => void;
  setProfileMeta: (meta: HypixelProfileMeta | null) => void;
  rememberChoices: (choices: ManualChoices) => void;
}

/**
 * Writes an applied import in one synchronous batch (one React commit, so the open calculator recalculates once):
 * the form fields over the latest form, the inventory and owned attributes when their rows were ticked, the import
 * meta and the manual settings. Returns Undo: puts back the previous form fields (over the form as it is then), the
 * previous maps and meta; the manual settings stay remembered. Undo works once; later calls do nothing.
 */
export const writeImport = (applied: AppliedImport, choices: ManualChoices, before: ImportBefore, writers: ImportWriters): (() => void) => {
  const snapshot = undoSnapshot(applied, before);
  if (Object.keys(applied.formPatch).length > 0) writers.setForm((form) => ({ ...form, ...applied.formPatch }));
  if (applied.inventory) writers.setInventory(applied.inventory);
  if (applied.ownedAttributes) writers.setOwnedAttributes(applied.ownedAttributes);
  writers.setProfileMeta(applied.meta);
  writers.rememberChoices(choices);
  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    if (Object.keys(snapshot.form).length > 0) writers.setForm((form) => ({ ...form, ...snapshot.form }));
    if (snapshot.inventory) writers.setInventory(snapshot.inventory);
    if (snapshot.ownedAttributes) writers.setOwnedAttributes(snapshot.ownedAttributes);
    writers.setProfileMeta(snapshot.meta);
  };
};
