/**
 * The import UI's words and small pure helpers (ImportDialog, ImportEntry, ImportBadge; approved mockup /mockup/import,
 * owner decisions docs/revamp/import-v2.md §6). React-free, so the .tsx files export components only. Light on purpose:
 * ImportBadge and ImportEntry load with the calculator and the chip's popover, so this file imports no fetch, mapping or
 * session code.
 */
import { KUUDRA_TIERS, LEVELED_SHARDS, type ShardLevelKey } from "../../constants";
import type { CalculationFormData } from "../../schemas";
import type { HypixelProfileMeta, ImportedFormKey } from "../../utilities";
import type { ImportRowKey } from "./fields";

/** The preview's order (Kuudra Tier, a suggestion, last). */
export const ROW_ORDER: readonly ImportRowKey[] = ["ironman", "huntingFortune", "safariFortune", "shardLevels", "ownedAttributes", "inventory", "kuudraTier"];

export const formatCount = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: 1 });

export const plural = (n: number, one: string, many = `${one}s`): string => `${formatCount(n)} ${n === 1 ? one : many}`;

const MODE_LABEL: Record<string, string> = { ironman: "Ironman", island: "Stranded", bingo: "Bingo" };

/** The picker's line: "Banana (Ironman) · active", "Kiwi · 3 members". */
export const profileOption = (profile: { cuteName: string; gameMode: string | null; selected: boolean; members?: number }): string =>
  [
    `${profile.cuteName}${profile.gameMode ? ` (${MODE_LABEL[profile.gameMode] ?? profile.gameMode})` : ""}`,
    profile.selected && "active",
    (profile.members ?? 1) > 1 && `${profile.members} members`,
  ]
    .filter(Boolean)
    .join(" · ");

/** The Profile type row's second line when it would switch to the no-Bazaar view. */
export const noBazaarReason = (gameMode: string | null): string =>
  gameMode === "bingo"
    ? "Bingo has no Bazaar: time per shard"
    : gameMode === "island"
      ? "Stranded has no Bazaar: time per shard"
      : "No Bazaar: time per shard instead of prices";

export const SUGGESTION_REASON: Partial<Record<ImportRowKey, string>> = {
  kuudraTier: "Completed, not necessarily farmed",
  ironman: "Normal profiles can keep the Ironman view for times",
};

// ─── Provenance (the "imported" / "edited" badges) ───

/** The four fields that carry a badge in the calculator's settings, and the form keys behind each. */
export type BadgeField = "hunterFortune" | "safariFortune" | "shardLevels" | "kuudraTier";

export const BADGE_FIELDS: Record<BadgeField, { label: string; keys: readonly ImportedFormKey[]; breakdown?: string }> = {
  hunterFortune: { label: "Hunting Fortune", keys: ["hunterFortune"], breakdown: "huntingFortune" },
  safariFortune: { label: "Safari Hunting Fortune", keys: ["safariFortune"], breakdown: "safariFortune" },
  shardLevels: { label: "Shard Levels", keys: LEVELED_SHARDS.map((shard) => shard.key) },
  kuudraTier: { label: "Kuudra Tier", keys: ["kuudraTier"] },
};

const LEVEL_LABEL = new Map<string, string>(LEVELED_SHARDS.map((shard) => [shard.key, shard.label]));

/** Old forms can lack `safariFortune` (optional in the schema): it reads as 0, its default. */
const formValue = (form: CalculationFormData, key: ImportedFormKey): unknown => (key === "safariFortune" ? (form.safariFortune ?? 0) : form[key]);

/** A form value as the badge says it ("153", "T5", "Crocodile 10"). */
export const valueText = (key: ImportedFormKey, value: unknown): string => {
  if (key === "kuudraTier") return KUUDRA_TIERS.find((t) => t.value === value)?.label ?? String(value);
  if (key === "ironManView") return value ? "Ironman" : "Normal";
  const level = LEVEL_LABEL.get(key);
  return level ? `${level} ${String(value)}` : formatCount(Number(value));
};

export interface FieldProvenance {
  kind: "imported" | "edited";
  /** The form values the import wrote that differ now (edited only): key → Hypixel's value. */
  changed: Partial<Record<ImportedFormKey, unknown>>;
}

/** A badge field's provenance from the import meta: null when the last import didn't write it. */
export const fieldProvenance = (field: BadgeField, form: CalculationFormData, meta: HypixelProfileMeta | null): FieldProvenance | null => {
  const fields = meta?.fields;
  if (!fields) return null;
  const keys = BADGE_FIELDS[field].keys.filter((key) => fields[key] !== undefined);
  if (keys.length === 0) return null;
  const changed: Partial<Record<ImportedFormKey, unknown>> = {};
  for (const key of keys) if (formValue(form, key) !== fields[key]) changed[key] = fields[key];
  return { kind: Object.keys(changed).length > 0 ? "edited" : "imported", changed };
};

/** "Use Hypixel's 153" / "Use Hypixel's Crocodile 10" / "Use Hypixel's levels". */
export const restoreLabel = (changed: Partial<Record<ImportedFormKey, unknown>>): string => {
  const entries = Object.entries(changed) as [ImportedFormKey, unknown][];
  if (entries.length > 1) return "Use Hypixel's levels";
  const [key, value] = entries[0];
  return `Use Hypixel's ${valueText(key, value)}`;
};

/** The level keys, for the dialog's per-level list (form key → the shard whose icon it shows). */
export const LEVEL_SHARD_ID = new Map<string, string>(LEVELED_SHARDS.map((shard) => [shard.key, shard.shardId]));

export type LevelKey = ShardLevelKey;
