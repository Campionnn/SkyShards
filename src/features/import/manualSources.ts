/**
 * Manual sources (import v2, docs/revamp/import-v2.md §3): what Hypixel doesn't share (Starborn Century Cake, Hunting
 * Hotspot, Eagle pets, …). The server computes `stats.huntingFortune` / `stats.safariFortune` with each source at its
 * `default`; the player says what they really have, and `applyManual` swaps those settings in. Same model as
 * Greenhouse's `playerImport.ts` (`ManualSource`), with the hunting stats as the only `add` keys.
 */
import { loadManualSourceChoices, saveManualSourceChoices } from "../../utilities";

/** The stats a manual source can add to. */
export const MANUAL_STATS = ["huntingFortune", "safariFortune"] as const;

export type ManualStat = (typeof MANUAL_STATS)[number];

/** The absolute contribution of one source at one setting (not a delta), in fortune points. */
export type ManualAdd = Partial<Record<ManualStat, number>>;

export type ManualValue = number | string;

export interface ManualOption {
  value: ManualValue;
  label: string;
  add: ManualAdd;
}

export interface ManualNumberSpec {
  min: number;
  max: number;
  step: number;
  unit?: string;
  /** add[stat] = rate[stat] × value. */
  rate: ManualAdd;
  /** Floor each stat after multiplying. */
  floor?: boolean;
}

interface ManualSourceBase {
  id: string;
  label: string;
  /** How the server groups it ("permanent", "temporary", …); the UI orders by it. */
  group: string;
  hint?: string;
  /** When it applies, for situational sources ("on a Safari island"). */
  condition?: string;
  /** The setting `stats` was computed with. */
  default: ManualValue;
}

export type ManualSource =
  (ManualSourceBase & { input: "select"; options: ManualOption[] }) | (ManualSourceBase & { input: "number"; number: ManualNumberSpec });

/** The player's settings: source id → value. Ids not in the response are ignored. */
export type ManualChoices = Record<string, ManualValue>;

const MAX_TEXT = 120;

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const round = (value: number, digits = 6) => Number(value.toFixed(digits));
const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= MAX_TEXT;

/** A choice value worth keeping: a short string or a finite number. */
export const isManualValue = (value: unknown): value is ManualValue => (typeof value === "string" && value.length <= 80) || finite(value);

/** Finite, non-negative numbers on the known stats only; null when it isn't an object. */
const cleanAdd = (raw: unknown): ManualAdd | null => {
  if (!isPlainObject(raw)) return null;
  const out: ManualAdd = {};
  for (const stat of MANUAL_STATS) {
    const value = raw[stat];
    if (finite(value) && value >= 0) out[stat] = value;
  }
  return out;
};

const cleanManualSource = (raw: unknown): ManualSource | null => {
  if (!isPlainObject(raw) || !isText(raw.id) || !isText(raw.label) || !isText(raw.group)) return null;
  const base = {
    id: raw.id,
    label: raw.label,
    group: raw.group,
    ...(isText(raw.hint) ? { hint: raw.hint } : {}),
    ...(isText(raw.condition) ? { condition: raw.condition } : {}),
  };
  if (raw.input === "select") {
    if (!Array.isArray(raw.options)) return null;
    const options: ManualOption[] = [];
    for (const option of raw.options) {
      if (!isPlainObject(option)) continue;
      const add = cleanAdd(option.add);
      const { value, label } = option;
      if (!isManualValue(value) || typeof label !== "string" || !add || options.some((o) => o.value === value)) continue;
      options.push({ value, label, add });
    }
    if (!options.some((o) => o.value === raw.default)) return null;
    return { ...base, input: "select", options, default: raw.default as ManualValue };
  }
  if (raw.input === "number") {
    const spec = raw.number;
    if (!isPlainObject(spec)) return null;
    const rate = cleanAdd(spec.rate);
    if (!finite(spec.min) || !finite(spec.max) || spec.min > spec.max || !rate || !finite(raw.default)) return null;
    const number: ManualNumberSpec = {
      min: spec.min,
      max: spec.max,
      step: finite(spec.step) && spec.step > 0 ? spec.step : 1,
      rate,
      ...(isText(spec.unit) ? { unit: spec.unit } : {}),
      ...(spec.floor === true ? { floor: true } : {}),
    };
    return { ...base, input: "number", number, default: clamp(raw.default, number.min, number.max) };
  }
  return null;
};

/** Well-formed manual sources only (unique ids, first wins); malformed entries are dropped. */
export const cleanManual = (raw: unknown): ManualSource[] => {
  if (!Array.isArray(raw)) return [];
  const out: ManualSource[] = [];
  for (const entry of raw) {
    const source = cleanManualSource(entry);
    if (source && !out.some((s) => s.id === source.id)) out.push(source);
  }
  return out;
};

/** The value a source is set to under `choices`: a valid choice, else its default. */
export const manualValue = (source: ManualSource, choices?: Readonly<ManualChoices>): ManualValue => {
  const value = choices?.[source.id];
  if (value === undefined) return source.default;
  if (source.input === "select") return source.options.some((o) => o.value === value) ? value : source.default;
  return finite(value) ? clamp(value, source.number.min, source.number.max) : source.default;
};

/** The absolute contribution of a source at a value (number input: rate × value, floored when set). */
export const manualAddAt = (source: ManualSource, value: ManualValue): ManualAdd => {
  if (source.input === "select") return source.options.find((o) => o.value === value)?.add ?? {};
  const { min, max, rate, floor } = source.number;
  const amount = finite(value) ? clamp(value, min, max) : 0;
  const out: ManualAdd = {};
  for (const stat of MANUAL_STATS) {
    const perUnit = rate[stat];
    if (perUnit !== undefined) out[stat] = floor ? Math.floor(perUnit * amount + 1e-9) : round(perUnit * amount);
  }
  return out;
};

/** Every source's add at its setting under `choices` (default: every source at its default). */
export const manualTotal = (sources: readonly ManualSource[], choices?: Readonly<ManualChoices>): Record<ManualStat, number> => {
  const total: Record<ManualStat, number> = { huntingFortune: 0, safariFortune: 0 };
  for (const source of sources) {
    const add = manualAddAt(source, manualValue(source, choices));
    for (const stat of MANUAL_STATS) total[stat] += add[stat] ?? 0;
  }
  return total;
};

/**
 * `stats` with the player's manual settings instead of the defaults it was computed with:
 * final = stats + total(choices) − total(defaults), clamped at 0. A stat missing from `stats` stays missing (no base
 * to adjust). Returns `stats` itself when nothing changes.
 */
export const applyManual = (
  stats: Readonly<Record<string, unknown>>,
  sources: readonly ManualSource[],
  choices?: Readonly<ManualChoices>,
): Readonly<Record<string, unknown>> => {
  if (sources.length === 0 || !choices) return stats;
  const now = manualTotal(sources, choices);
  const defaults = manualTotal(sources);
  let out: Record<string, unknown> | null = null;
  for (const stat of MANUAL_STATS) {
    const delta = now[stat] - defaults[stat];
    const base = stats[stat];
    if (delta !== 0 && finite(base)) {
      out ??= { ...stats };
      out[stat] = Math.max(0, round(base + delta));
    }
  }
  return out ?? stats;
};

/**
 * The Sources breakdown with the manual sources in it, so it sums to the adjusted stat. The server lists only what it
 * read from Hypixel, while its stats also count every manual source at its default (the Century Cake's +1): each
 * manual source gets a line at its setting under `choices` (its default without), none when it adds 0. A line the
 * server already listed under the source's label (an older or mocked answer) is taken as the default contribution and
 * moves by the same delta.
 */
export const applyManualToBreakdown = (
  breakdown: Readonly<Record<string, Readonly<Record<string, number>>>>,
  sources: readonly ManualSource[],
  choices?: Readonly<ManualChoices>,
): Record<string, Record<string, number>> => {
  const out: Record<string, Record<string, number>> = Object.fromEntries(Object.entries(breakdown).map(([stat, lines]) => [stat, { ...lines }]));
  for (const source of sources) {
    const now = manualAddAt(source, manualValue(source, choices));
    const before = manualAddAt(source, source.default);
    for (const stat of MANUAL_STATS) {
      const listed = breakdown[stat]?.[source.label];
      const value = listed !== undefined ? round(listed - (before[stat] ?? 0) + (now[stat] ?? 0)) : (now[stat] ?? 0);
      const lines = (out[stat] ??= {});
      if (value > 0) lines[source.label] = value;
      else delete lines[source.label];
    }
  }
  for (const stat of Object.keys(out)) if (Object.keys(out[stat]).length === 0) delete out[stat];
  return out;
};

/** The stored choices that are valid for these sources (stale ids and invalid values left out). */
export const validChoices = (sources: readonly ManualSource[], stored: Readonly<ManualChoices>): ManualChoices => {
  const out: ManualChoices = {};
  for (const source of sources) {
    const value = stored[source.id];
    if (value !== undefined && manualValue(source, { [source.id]: value }) === value) out[source.id] = value;
  }
  return out;
};

/** The remembered settings (`hunting_manual_sources`) that fit these sources. */
export const rememberedChoices = (sources: readonly ManualSource[]): ManualChoices => validChoices(sources, loadManualSourceChoices());

/**
 * Remembers settings, merged over the stored ones: a source the current import doesn't list (another profile's, an
 * older server's) keeps its stored setting.
 */
export const rememberChoices = (choices: Readonly<ManualChoices>): void => saveManualSourceChoices({ ...loadManualSourceChoices(), ...choices });

const STAT_SHORT: Record<ManualStat, string> = { huntingFortune: "Hunting Fortune", safariFortune: "Safari Hunting Fortune" };

/** "+1 Hunting Fortune", "+25 Safari Hunting Fortune", both joined; "0" when it adds nothing. */
export const describeAdd = (add: ManualAdd): string => {
  const parts = MANUAL_STATS.filter((stat) => (add[stat] ?? 0) !== 0).map((stat) => `+${round(add[stat]!, 1)} ${STAT_SHORT[stat]}`);
  return parts.length > 0 ? parts.join(", ") : "0";
};
