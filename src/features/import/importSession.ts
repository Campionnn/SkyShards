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
import type { AppliedImport, ImportPreview, ImportTicks, PreviewDetail } from "./preview";

// ─── Ticks ───

/**
 * The player's own ticks: row key or shard-level form key → ticked. A row or level they didn't touch follows its
 * `defaultTicked`, so it updates when a manual setting changes what it would do; one they touched keeps their choice.
 * Cleared for a new answer. Shard Levels has no tick of its own: it is on, off or mixed by its changed levels' ticks.
 */
export type TickOverrides = ReadonlyMap<string, boolean>;

export type RowTickState = "on" | "off" | "mixed";

/** The changed levels of the Shard Levels row (the ones with a tick). */
const changedLevels = (preview: ImportPreview | null): PreviewDetail[] =>
  preview?.rows.find((row) => row.key === "shardLevels")?.detail.filter((level) => level.changed) ?? [];

/** The ticked shard levels (form keys); only changed levels have a tick. */
export const tickedLevels = (preview: ImportPreview | null, overrides: TickOverrides): Set<string> =>
  new Set(
    changedLevels(preview)
      .filter((level) => overrides.get(level.id) ?? level.defaultTicked ?? false)
      .map((level) => level.id),
  );

/** The ticked rows of a preview; Shard Levels counts as ticked while any of its levels is. */
export const tickedKeys = (preview: ImportPreview | null, overrides: TickOverrides): Set<ImportRowKey> => {
  const levels = tickedLevels(preview, overrides);
  return new Set(
    (preview?.rows ?? []).filter((row) => (row.key === "shardLevels" ? levels.size > 0 : (overrides.get(row.key) ?? row.defaultTicked))).map((row) => row.key),
  );
};

/** A row's checkbox: on, off, or mixed (Shard Levels with some levels ticked). */
export const rowTickState = (preview: ImportPreview | null, overrides: TickOverrides, key: ImportRowKey): RowTickState => {
  if (key === "shardLevels") {
    const total = changedLevels(preview).length;
    const ticked = tickedLevels(preview, overrides).size;
    return ticked === 0 ? "off" : ticked === total ? "on" : "mixed";
  }
  return tickedKeys(preview, overrides).has(key) ? "on" : "off";
};

/** Ticks (true), unticks (false) or flips (undefined) one row; Shard Levels: all its changed levels (mixed → all on). */
export const withTick = (overrides: TickOverrides, preview: ImportPreview | null, key: ImportRowKey, value?: boolean): Map<string, boolean> => {
  const next = new Map(overrides);
  const on = value ?? rowTickState(preview, overrides, key) !== "on";
  if (key === "shardLevels") for (const level of changedLevels(preview)) next.set(level.id, on);
  else next.set(key, on);
  return next;
};

/** Ticks, unticks or flips one shard level (form key). */
export const withLevelTick = (overrides: TickOverrides, preview: ImportPreview | null, levelKey: string, value?: boolean): Map<string, boolean> =>
  new Map(overrides).set(levelKey, value ?? !tickedLevels(preview, overrides).has(levelKey));

/** What `applyPreview` writes for these ticks. */
export const ticksOf = (preview: ImportPreview | null, overrides: TickOverrides): ImportTicks => ({
  rows: tickedKeys(preview, overrides),
  levels: tickedLevels(preview, overrides),
});

/** How many ticked rows would change something (the Apply button's count; a mixed Shard Levels row is one). */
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

/** While rate limited: when importing works again (ms since epoch), else null. */
export const rateLimitedUntil = (error: ImportErrorState | null, now: number = Date.now()): number | null =>
  error?.retryAt != null && error.retryAt > now ? error.retryAt : null;

/** Whole seconds left until `at` (the countdown on the Import button), 0 once it has passed. */
export const secondsUntil = (at: number | null, now: number = Date.now()): number => (at === null ? 0 : Math.max(0, Math.ceil((at - now) / 1000)));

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
