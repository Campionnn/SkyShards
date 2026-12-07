/**
 * The import preview (IMP-05/06): an answer becomes one row per registry field, current → imported, ticked when it
 * changes something; nothing is written until `applyPreview`, which returns everything to write at once. Provenance
 * ("Hypixel" / "edited" badges) is derived from the import meta: a form value equal to what the last import applied
 * came from Hypixel, a different one was edited since. A field edited after the last import of the same player and
 * profile starts unticked on re-import, so the player's own value survives unless they choose otherwise.
 */
import { LEVELED_SHARDS } from "../../constants";
import type { CalculationFormData } from "../../schemas";
import { compareShardKeys, IMPORTED_FORM_KEYS, type HypixelProfileMeta, type ImportedFormFields, type ImportedFormKey } from "../../utilities";
import { IMPORT_FIELDS, type CappedCount, type CountsImportField, type FormImportField, type ImportField, type ImportRowKey } from "./fields";
import { answeredProfile, type HuntingStatsResponse } from "./huntingImport";
import { applyManual, applyManualToBreakdown, type ManualChoices } from "./manualSources";
import type { ImportContext } from "./mapping";

/** What the import would change. */
export interface ImportCurrent {
  form: CalculationFormData;
  inventory: ReadonlyMap<string, number>;
  ownedAttributes: ReadonlyMap<string, number>;
}

/**
 * One line under a row: a shard level (id = its form key; each changed level has its own tick) or one shard's count
 * (id = site shard id; 0 = not owned).
 */
export interface PreviewDetail {
  id: string;
  label: string;
  from: number;
  to: number;
  changed: boolean;
  /** Levels: whether its tick starts on (changed and not edited since). */
  defaultTicked?: boolean;
  /** Levels: changed by hand after the last import of this profile, and the import would overwrite it. */
  edited?: boolean;
  /** Levels: the import lowers it (flagged like a removal). */
  lowered?: true;
  /** Counts: a new type, one that goes, or a different count. */
  change?: "added" | "removed" | "changed";
  /** Attributes: Hypixel's count was above the rarity's cap; `to` is the cap. */
  capped?: { count: number; cap: number };
}

export interface CountsDiff {
  typesBefore: number;
  typesAfter: number;
  addedTypes: number;
  removedTypes: number;
  changedTypes: number;
  totalBefore: number;
  totalAfter: number;
}

/** Removing this many types (or attributes) adds a warning (owner decision 5: warn only, the row stays ticked). */
export const MANY_REMOVED = 10;

/** Why a changed row starts unticked: edited by hand since the last import, or only a suggestion (Kuudra tier). */
export type PreviewReason = "edited" | "suggestion";

interface PreviewRowBase {
  key: ImportRowKey;
  label: string;
  /** Current value, as text ("0", "Normal", "Crocodile 4, Python 0 (+5 more)", "82 types · 1,204 shards"). */
  from: string;
  /** Imported value, as text. */
  to: string;
  /** Levels: all 9; counts: the biggest changes (capped attributes first), `more` not listed. */
  detail: PreviewDetail[];
  changed: boolean;
  /** Shard Levels: on when any of its levels starts ticked (its state is its levels'; see importSession.ts). */
  defaultTicked: boolean;
  /** Why a changed row (or, for Shard Levels, some level) starts unticked. */
  reason: PreviewReason | null;
}

export interface FormPreviewRow extends PreviewRowBase {
  kind: "form";
  /** The form values it writes (Shard Levels: all 9; only the ticked levels are written). */
  patch: ImportedFormFields;
}

export interface CountsPreviewRow extends PreviewRowBase {
  kind: "inventory" | "ownedAttributes";
  /** The new map (replaces the current one). */
  counts: ReadonlyMap<string, number>;
  diff: CountsDiff;
  /** `diff.removedTypes` ≥ `MANY_REMOVED`: warn ("Removes 72 shard types you have now"). */
  removesMany: boolean;
  /** Attributes above their rarity's cap, stored as the cap (A7); the ones that change are marked in `detail`. */
  cappedCount: number;
  /** Changes not listed in `detail`. */
  more: number;
}

export type PreviewRow = FormPreviewRow | CountsPreviewRow;

export interface ImportPreview {
  username: string;
  uuid: string;
  profileId: string;
  profileName: string;
  gameMode: string | null;
  rows: PreviewRow[];
  /** Hypixel ids the site's data doesn't know yet ("not recognised yet"). */
  unknown: { shards: string[]; attributes: string[] };
  /** What couldn't be read, from the server. */
  missing: string[];
  /** The Sources breakdown with the manual settings applied. */
  breakdown: Record<string, Record<string, number>>;
  /** The stats with the manual settings applied. */
  stats: Readonly<Record<string, unknown>>;
  /** The last import's form values when it was the same player and profile (merged into the new meta), else {}. */
  previousFields: ImportedFormFields;
}

/** How many of the biggest count changes a counts row lists. */
export const TOP_CHANGES = 8;

/** Old forms can lack `safariFortune` (optional in the schema): it reads as 0, its default. */
const formValue = (form: CalculationFormData, key: ImportedFormKey): ImportedFormFields[ImportedFormKey] =>
  key === "safariFortune" ? (form.safariFortune ?? 0) : form[key];

const LEVEL_LABEL = new Map<string, string>(LEVELED_SHARDS.map((shard) => [shard.key, shard.label]));

const sameProfile = (meta: HypixelProfileMeta | null, response: Pick<HuntingStatsResponse, "username" | "profileId">): meta is HypixelProfileMeta =>
  meta !== null && meta.profileId !== undefined && meta.profileId === response.profileId && meta.username.toLowerCase() === response.username.toLowerCase();

const rawValue = (field: ImportField, stats: Readonly<Record<string, unknown>>, response: HuntingStatsResponse): unknown => {
  if (field.source.from === "stats") return stats[field.source.stat];
  return field.source.from === "attributes" ? response.attributes : response.shards;
};

const count = (n: number): string => n.toLocaleString("en-US");

/** "Crocodile 4, Python 0 (+5 more)": the first two changed levels. */
const levelSummary = (details: PreviewDetail[], side: "from" | "to"): string => {
  const changed = details.filter((d) => d.changed);
  if (changed.length === 0) return "No changes";
  const shown = changed.slice(0, 2).map((d) => `${d.label} ${d[side]}`);
  return changed.length > 2 ? `${shown.join(", ")} (+${changed.length - 2} more)` : shown.join(", ");
};

/** `previousFields`: the last import's values when it was the same player and profile, else null. */
const formRow = (field: FormImportField, patch: ImportedFormFields, current: ImportCurrent, previousFields: ImportedFormFields | null): FormPreviewRow => {
  const keys = field.formKeys.filter((key) => patch[key] !== undefined);
  const differs = (key: ImportedFormKey) => formValue(current.form, key) !== patch[key];
  // Only an edit the import would overwrite counts: one that already equals Hypixel's new value loses nothing.
  const overwritesEdit = (key: ImportedFormKey) =>
    differs(key) && previousFields !== null && previousFields[key] !== undefined && formValue(current.form, key) !== previousFields[key];
  const changed = keys.some(differs);
  const edited = keys.some(overwritesEdit);
  const ticksByDefault = typeof field.defaultTicked === "function" ? field.defaultTicked(patch) : field.defaultTicked;
  const reason: PreviewReason | null = !changed ? null : edited ? "edited" : ticksByDefault ? null : "suggestion";
  if (field.key === "shardLevels") {
    // A tick per level: an edited level starts off on its own, the others as the row would.
    const detail: PreviewDetail[] = keys.map((key) => {
      const before = Number(formValue(current.form, key));
      const after = Number(patch[key]);
      const isEdited = overwritesEdit(key);
      return {
        id: key,
        label: LEVEL_LABEL.get(key) ?? key,
        from: before,
        to: after,
        changed: before !== after,
        defaultTicked: before !== after && !isEdited && ticksByDefault,
        ...(isEdited ? { edited: true } : {}),
        ...(after < before ? { lowered: true as const } : {}),
      };
    });
    const from = levelSummary(detail, "from");
    const to = levelSummary(detail, "to");
    return { kind: "form", key: field.key, label: field.label, from, to, detail, changed, defaultTicked: detail.some((d) => d.defaultTicked), reason, patch };
  }
  const from = keys.map((key) => field.format(key, formValue(current.form, key))).join(", ");
  const to = keys.map((key) => field.format(key, patch[key])).join(", ");
  return { kind: "form", key: field.key, label: field.label, from, to, detail: [], changed, defaultTicked: changed && reason === null, reason, patch };
};

const countsDiff = (before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): CountsDiff => {
  let addedTypes = 0;
  let removedTypes = 0;
  let changedTypes = 0;
  for (const [id, n] of after) {
    if (!before.has(id)) addedTypes++;
    else if (before.get(id) !== n) changedTypes++;
  }
  for (const id of before.keys()) if (!after.has(id)) removedTypes++;
  const total = (map: ReadonlyMap<string, number>) => [...map.values()].reduce((sum, n) => sum + n, 0);
  return { typesBefore: before.size, typesAfter: after.size, addedTypes, removedTypes, changedTypes, totalBefore: total(before), totalAfter: total(after) };
};

/** Every count that changes, capped attributes first, then the biggest changes. */
const countChanges = (
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
  capped: readonly CappedCount[],
  ctx: ImportContext,
): PreviewDetail[] => {
  const cappedById = new Map(capped.map((c) => [c.id, c]));
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((id) => (before.get(id) ?? 0) !== (after.get(id) ?? 0))
    .map((id): PreviewDetail => {
      const from = before.get(id) ?? 0;
      const to = after.get(id) ?? 0;
      const cap = cappedById.get(id);
      return {
        id,
        label: ctx.shards.get(id)?.name ?? id,
        from,
        to,
        changed: true,
        change: !before.has(id) ? "added" : !after.has(id) ? "removed" : "changed",
        ...(cap ? { capped: { count: cap.count, cap: cap.cap } } : {}),
      };
    })
    .sort((a, b) => Number(!!b.capped) - Number(!!a.capped) || Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || compareShardKeys(a.id, b.id));
};

const countsRow = (
  field: CountsImportField,
  counts: ReadonlyMap<string, number>,
  capped: CappedCount[],
  current: ImportCurrent,
  ctx: ImportContext,
): CountsPreviewRow => {
  const before = field.kind === "inventory" ? current.inventory : current.ownedAttributes;
  const diff = countsDiff(before, counts);
  const changed = diff.addedTypes + diff.removedTypes + diff.changedTypes > 0;
  const changes = countChanges(before, counts, capped, ctx);
  const text =
    field.kind === "inventory"
      ? (types: number, total: number) => `${count(types)} types · ${count(total)} shards`
      : (types: number) => `${count(types)} attribute${types === 1 ? "" : "s"}`;
  return {
    kind: field.kind,
    key: field.key,
    label: field.label,
    from: text(diff.typesBefore, diff.totalBefore),
    to: text(diff.typesAfter, diff.totalAfter),
    detail: changes.slice(0, TOP_CHANGES),
    changed,
    defaultTicked: changed && field.defaultTicked,
    reason: changed && !field.defaultTicked ? "suggestion" : null,
    counts,
    diff,
    removesMany: diff.removedTypes >= MANY_REMOVED,
    cappedCount: capped.length,
    more: Math.max(0, changes.length - TOP_CHANGES),
  };
};

/**
 * The preview of an answer against what the player has now. `meta` = the last import (for the "edited" rows),
 * `choices` = the manual sources' settings (default: as the server computed, every source at its default). Rows the
 * answer has no valid value for are left out (`missing` says why).
 */
export const buildPreview = (
  response: HuntingStatsResponse,
  current: ImportCurrent,
  ctx: ImportContext,
  meta: HypixelProfileMeta | null,
  choices?: Readonly<ManualChoices>,
): ImportPreview => {
  const stats = applyManual(response.stats, response.manual, choices);
  const previous = sameProfile(meta, response) ? (meta.fields ?? {}) : null;
  const rows: PreviewRow[] = [];
  const unknown = { shards: [] as string[], attributes: [] as string[] };
  for (const field of IMPORT_FIELDS) {
    const raw = rawValue(field, stats, response);
    if (raw === undefined || raw === null) continue;
    if (field.kind === "form") {
      const patch = field.apply(raw, ctx);
      if (patch) rows.push(formRow(field, patch, current, previous));
    } else {
      const imported = field.apply(raw, ctx);
      if (!imported) continue;
      if (field.kind === "inventory") unknown.shards = imported.unknown;
      else unknown.attributes = imported.unknown;
      rows.push(countsRow(field, imported.counts, imported.capped, current, ctx));
    }
  }
  const profile = answeredProfile(response);
  return {
    username: response.username,
    uuid: response.uuid,
    profileId: response.profileId,
    profileName: profile?.cuteName ?? (response.profileId.slice(0, 8) || "Unknown"),
    gameMode: profile?.gameMode ?? null,
    rows,
    unknown,
    missing: response.missing,
    breakdown: applyManualToBreakdown(response.breakdown, response.manual, choices),
    stats,
    previousFields: previous ?? {},
  };
};

export interface AppliedImport {
  /** Form values to set (only ticked rows). */
  formPatch: ImportedFormFields;
  /** The new inventory, when its row was ticked. */
  inventory?: Map<string, number>;
  /** The new owned attributes, when their row was ticked. */
  ownedAttributes?: Map<string, number>;
  /** The import meta to save (`setProfileMeta`). */
  meta: HypixelProfileMeta;
}

/**
 * What to apply: the ticked rows, and the ticked shard levels (form keys). Without `levels`, a ticked Shard Levels row
 * writes all of them; with it, the levels alone decide (the row's tick is theirs).
 */
export interface ImportTicks {
  rows: Iterable<ImportRowKey>;
  levels?: Iterable<string>;
}

const isImportTicks = (ticks: Iterable<ImportRowKey> | ImportTicks): ticks is ImportTicks => !(Symbol.iterator in ticks);

/**
 * Everything to write for the ticked rows, at once. `meta.fields` = the form values that agree with Hypixel after the
 * apply: the last import's (same player and profile only; another one starts fresh), then the ticked rows (levels) and
 * the ones that changed nothing (their value already is Hypixel's). A changed row or level left unticked keeps the last
 * import's value there, so it shows as "edited".
 */
export const applyPreview = (preview: ImportPreview, ticks: Iterable<ImportRowKey> | ImportTicks, now: number = Date.now()): AppliedImport => {
  const tickedRows = new Set(isImportTicks(ticks) ? ticks.rows : ticks);
  const tickedLevels = isImportTicks(ticks) && ticks.levels !== undefined ? new Set(ticks.levels) : null;
  const formPatch: Record<string, unknown> = {};
  const agreed: Record<string, unknown> = {};
  const applied: Omit<AppliedImport, "formPatch" | "meta"> = {};
  for (const row of preview.rows) {
    const isTicked = tickedRows.has(row.key);
    if (row.kind === "form" && row.key === "shardLevels") {
      for (const level of row.detail) {
        const value = row.patch[level.id as ImportedFormKey];
        const on = tickedLevels ? tickedLevels.has(level.id) : isTicked;
        if (on) formPatch[level.id] = value;
        if (on || !level.changed) agreed[level.id] = value;
      }
    } else if (row.kind === "form") {
      if (isTicked) Object.assign(formPatch, row.patch);
      if (isTicked || !row.changed) Object.assign(agreed, row.patch);
    } else if (isTicked) {
      applied[row.kind] = new Map(row.counts);
    }
  }
  const fields: ImportedFormFields = { ...preview.previousFields, ...(agreed as ImportedFormFields) };
  const meta: HypixelProfileMeta = {
    username: preview.username,
    profileName: preview.profileName,
    lastImportTime: now,
    ...(preview.profileId !== "" ? { profileId: preview.profileId } : {}),
    gameMode: preview.gameMode,
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
    ...(Object.keys(preview.breakdown).length > 0 ? { breakdown: preview.breakdown } : {}),
  };
  return { formPatch: formPatch as ImportedFormFields, ...applied, meta };
};

/** A form field's badge: imported from Hypixel and unchanged, edited since, or not imported. */
export type Provenance = "hypixel" | "edited" | null;

/** The badge of every importable form field. */
export const provenance = (form: CalculationFormData, meta: HypixelProfileMeta | null): Record<ImportedFormKey, Provenance> => {
  const out = {} as Record<ImportedFormKey, Provenance>;
  for (const key of IMPORTED_FORM_KEYS) {
    const imported = meta?.fields?.[key];
    out[key] = imported === undefined ? null : formValue(form, key) === imported ? "hypixel" : "edited";
  }
  return out;
};
