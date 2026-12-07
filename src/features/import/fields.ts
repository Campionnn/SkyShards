/**
 * The import registry (`IMPORT_FIELDS`, audit §E.3): one row per thing an import can change, each validating and
 * clamping its raw value from the answer into what the site stores, or null to drop it. Adding an imported stat later =
 * the server adds a key and this file adds one row (plus the form field it writes). Rows write either calculator form
 * fields or one of the player's count maps (inventory, owned attributes; both replaced whole).
 */
import { KUUDRA_TIERS, LEVELED_SHARDS, fusedCountToTierLevel, maxQuantityForRarity } from "../../constants";
import type { CalculationFormData } from "../../schemas";
import type { ImportedFormFields, ImportedFormKey } from "../../utilities";
import { cleanCounts } from "./huntingImport";
import { mapAttributeCounts, mapShardCounts, type ImportContext } from "./mapping";

export type ImportRowKey = "ironman" | "huntingFortune" | "safariFortune" | "shardLevels" | "kuudraTier" | "ownedAttributes" | "inventory";

/** Where a row's raw value is in the answer: a `stats` key, or the attribute / shard maps. */
export type ImportSource = { from: "stats"; stat: string } | { from: "attributes" } | { from: "shards" };

interface ImportFieldBase {
  key: ImportRowKey;
  label: string;
  source: ImportSource;
}

/** A row that writes calculator form fields. */
export interface FormImportField extends ImportFieldBase {
  kind: "form";
  /**
   * Ticked in the preview when it changes something, or only offered (a suggestion): Kuudra always (completed ≠
   * farmed); the profile type depending on the way it would switch (a function of the imported values).
   */
  defaultTicked: boolean | ((patch: ImportedFormFields) => boolean);
  /** The form fields it writes. */
  formKeys: readonly ImportedFormKey[];
  /** The form values for a raw value, or null when it is missing/invalid. */
  apply: (raw: unknown, ctx: ImportContext) => ImportedFormFields | null;
  /** One of its form values as the preview shows it. */
  format: (key: ImportedFormKey, value: ImportedFormFields[ImportedFormKey]) => string;
}

/** An attribute count above its rarity's cap (Hypixel keeps syphoning past level 10), stored as the cap. */
export interface CappedCount {
  id: string;
  count: number;
  cap: number;
}

export interface CountsImport {
  /** Site id → count, the whole new map. */
  counts: Map<string, number>;
  /** Hypixel ids the site's data doesn't know yet. */
  unknown: string[];
  capped: CappedCount[];
}

/** A row that replaces one of the player's count maps. */
export interface CountsImportField extends ImportFieldBase {
  kind: "inventory" | "ownedAttributes";
  defaultTicked: boolean;
  apply: (raw: unknown, ctx: ImportContext) => CountsImport | null;
}

export type ImportField = FormImportField | CountsImportField;

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Hunting Fortune bounds and step (the form takes any non-negative number; these keep an odd answer sane). */
export const HUNTING_FORTUNE_LIMIT = { min: 0, max: 1000, step: 0.5 } as const;
export const SAFARI_FORTUNE_LIMIT = { min: 0, max: 200 } as const;

const kuudraLabel = (tier: unknown): string => KUUDRA_TIERS.find((t) => t.value === tier)?.label ?? String(tier);

const formatValue = (key: ImportedFormKey, value: ImportedFormFields[ImportedFormKey]): string => {
  if (key === "ironManView") return value ? "Ironman" : "Normal";
  if (key === "kuudraTier") return kuudraLabel(value);
  return value === undefined ? "0" : String(value);
};

const LEVEL_KEYS: readonly ImportedFormKey[] = LEVELED_SHARDS.map((shard) => shard.key);

/** The 9 hand-set levels from the attribute counts: `fusedCountToTierLevel` per rarity, 0 for an attribute not owned. */
const levelsFromAttributes = (raw: unknown, ctx: ImportContext): ImportedFormFields | null => {
  if (!isPlainObject(raw)) return null;
  const { counts } = mapAttributeCounts(ctx, cleanCounts(raw));
  const levels: Partial<Pick<CalculationFormData, (typeof LEVELED_SHARDS)[number]["key"]>> = {};
  for (const { key, shardId, rarity } of LEVELED_SHARDS) levels[key] = clamp(fusedCountToTierLevel(counts.get(shardId) ?? 0, rarity), 0, 10);
  return levels;
};

const ownedAttributesFrom = (raw: unknown, ctx: ImportContext): CountsImport | null => {
  if (!isPlainObject(raw)) return null;
  const { counts, unknown } = mapAttributeCounts(ctx, cleanCounts(raw));
  const capped: CappedCount[] = [];
  for (const [id, count] of counts) {
    const cap = maxQuantityForRarity(ctx.shards.get(id)?.rarity ?? "common");
    if (count > cap) {
      capped.push({ id, count, cap });
      counts.set(id, cap);
    }
  }
  return { counts, unknown, capped };
};

const inventoryFrom = (raw: unknown, ctx: ImportContext): CountsImport | null => {
  if (!isPlainObject(raw)) return null;
  const { counts, unknown } = mapShardCounts(ctx, cleanCounts(raw));
  return { counts, unknown, capped: [] };
};

export const IMPORT_FIELDS: readonly ImportField[] = [
  {
    kind: "form",
    key: "ironman",
    label: "Profile type",
    source: { from: "stats", stat: "ironman" },
    formKeys: ["ironManView"],
    // Owner decision 2: a fact towards a mode without Bazaar (Ironman, Stranded, Bingo: the server's `ironman`); only a
    // suggestion Ironman → Normal, since a Normal player may keep the Ironman view (times) on purpose.
    defaultTicked: (patch) => patch.ironManView === true,
    apply: (raw) => (typeof raw === "boolean" ? { ironManView: raw } : null),
    format: formatValue,
  },
  {
    kind: "form",
    key: "huntingFortune",
    label: "Hunting Fortune",
    source: { from: "stats", stat: "huntingFortune" },
    formKeys: ["hunterFortune"],
    defaultTicked: true,
    apply: (raw) => {
      if (!finite(raw)) return null;
      const { min, max, step } = HUNTING_FORTUNE_LIMIT;
      return { hunterFortune: clamp(Math.round(raw / step) * step, min, max) };
    },
    format: formatValue,
  },
  {
    kind: "form",
    key: "safariFortune",
    label: "Safari Hunting Fortune",
    source: { from: "stats", stat: "safariFortune" },
    formKeys: ["safariFortune"],
    defaultTicked: true,
    apply: (raw) => (finite(raw) ? { safariFortune: clamp(Number(raw.toFixed(2)), SAFARI_FORTUNE_LIMIT.min, SAFARI_FORTUNE_LIMIT.max) } : null),
    format: formatValue,
  },
  {
    kind: "form",
    key: "shardLevels",
    label: "Shard Levels",
    source: { from: "attributes" },
    formKeys: LEVEL_KEYS,
    defaultTicked: true,
    apply: levelsFromAttributes,
    format: formatValue,
  },
  {
    kind: "form",
    key: "kuudraTier",
    label: "Kuudra Tier",
    source: { from: "stats", stat: "kuudraTierCompleted" },
    formKeys: ["kuudraTier"],
    // The highest tier completed, not the tier farmed: offered, not ticked.
    defaultTicked: false,
    apply: (raw) => {
      const tier = typeof raw === "string" ? raw.trim().toLowerCase() : null;
      const known = KUUDRA_TIERS.find((t) => t.value === tier);
      return known ? { kuudraTier: known.value } : null;
    },
    format: formatValue,
  },
  { kind: "ownedAttributes", key: "ownedAttributes", label: "Attributes", source: { from: "attributes" }, defaultTicked: true, apply: ownedAttributesFrom },
  { kind: "inventory", key: "inventory", label: "Inventory", source: { from: "shards" }, defaultTicked: true, apply: inventoryFrom },
];

export const importField = (key: ImportRowKey): ImportField => IMPORT_FIELDS.find((field) => field.key === key)!;
