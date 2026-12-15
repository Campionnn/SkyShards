// NumberField's text ↔ number rules (docs/design-system/components.md "NumberField"), kept apart from the component so they
// are unit-tested (numberText.test.ts). Coins take today's calculator shorthand (CalculatorForm parseShorthandNumber /
// formatShorthandNumber): "200k", "2.5m", "2b" in; 2500000 shows as "2.5m", 1234567 stays "1234567". `shorthand` gives
// plain numbers the same k / m / b (the Shards page's rates: "2k" = 2,000/h), plus a leading "+"; never exponents.
// The edit rules (S6): what a finished edit means — unchanged text (nothing to commit), empty (= `emptyValue`), a value,
// or a refusal with its reason ("“12x”: not a number", "“-5”: must be above 0").

export type NumberFormat = "plain" | "coins";

export interface NumberRules {
  format?: NumberFormat;
  min?: number;
  max?: number;
  /** Rounds to a whole number. */
  integer?: boolean;
  /** k / m / b for plain numbers too ("2k", "1.5m"), a leading "+" and "−"; coins always take k / m / b. */
  shorthand?: boolean;
}

const SHORTHAND = { k: 1_000, m: 1_000_000, b: 1_000_000_000 } as const;
const PLAIN = /^-?(?:\d+\.?\d*|\.\d+)$/;
const COINS = /^(-?(?:\d+\.?\d*|\.\d+))\s*([kmb])?$/;
/** `shorthand`: "+2k", "2 k", "-5", ".5m"; no exponents, no units. */
const SHORT = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*([kmb])?$/;

/** Drops float noise (0.1 + 0.2) without changing a real value. */
const tidy = (value: number) => Number(value.toPrecision(12));

/** The number in `text` ("1,000", "0.8", coins also "2.5m"; with `shorthand` plain numbers too), or null when it isn't
 *  one (empty included). */
export const parseNumberText = (text: string, format: NumberFormat = "plain", shorthand = false): number | null => {
  let t = text
    .trim()
    .toLowerCase()
    .replace(/[,\s_](?=\d)/g, "");
  if (!t) return null;
  if (shorthand) {
    // Typographic minus signs (pasted from the wiki) read as "-".
    t = t.replace(/^[−–]/, "-");
    const m = SHORT.exec(t);
    if (!m) return null;
    const n = parseFloat(m[1]) * (m[2] ? SHORTHAND[m[2] as keyof typeof SHORTHAND] : 1);
    if (!Number.isFinite(n)) return null;
    return format === "coins" ? Math.round(n) : tidy(n);
  }
  if (format === "coins") {
    const m = COINS.exec(t);
    if (!m) return null;
    const n = parseFloat(m[1]) * (m[2] ? SHORTHAND[m[2] as keyof typeof SHORTHAND] : 1);
    // Shorthand fractions of a coin ("1.0000001k") round to whole coins, like today.
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  if (!PLAIN.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** How a saved value shows in the field: "" for null; coins in shorthand when it is exact ("2.5m"), else the digits. */
export const formatNumberText = (value: number | null, format: NumberFormat = "plain"): string => {
  if (value === null || !Number.isFinite(value)) return "";
  if (format === "coins") {
    for (const suffix of ["b", "m", "k"] as const) {
      const scaled = value / SHORTHAND[suffix];
      if (Math.abs(scaled) >= 1 && Math.round(scaled * 100) / 100 === scaled) return `${scaled}${suffix}`;
    }
  }
  return String(tidy(value));
};

/** `value` held to [min, max] (rounded first when `integer`). */
export const clampNumber = (value: number, { min, max, integer }: NumberRules): number => {
  let n = integer ? Math.round(value) : value;
  if (min !== undefined && n < min) n = min;
  if (max !== undefined && n > max) n = max;
  return n;
};

export type NumberTextRead =
  | { kind: "empty" }
  | { kind: "invalid" }
  /** `value` is clamped; `inRange` says whether the typed number already was. */
  | { kind: "value"; value: number; inRange: boolean };

/** What a field's text means under `rules`. */
export const readNumberText = (text: string, rules: NumberRules = {}): NumberTextRead => {
  if (!text.trim()) return { kind: "empty" };
  const parsed = parseNumberText(text, rules.format, rules.shorthand);
  if (parsed === null) return { kind: "invalid" };
  const value = clampNumber(parsed, rules);
  return { kind: "value", value, inRange: value === (rules.integer ? Math.round(parsed) : parsed) };
};

/** The text a value shows when not editing: `formatValue` (rounded defaults: "216") or the canonical text; "" for null. */
export const valueText = (value: number | null, format: NumberFormat = "plain", formatValue?: (value: number) => string): string =>
  value === null || !Number.isFinite(value) ? "" : formatValue ? formatValue(value) : formatNumberText(value, format);

export interface NumberEditRules extends NumberRules {
  /** What an empty field means. Default null. */
  emptyValue?: number | null;
  /** A reason to refuse a parsed number ("must be above 0"), else null. Runs before min / max clamp. */
  validate?: (value: number) => string | null;
  /** The reason for text that isn't a number ("not a number (try 2k)"). Default "not a number". */
  junkReason?: (text: string) => string;
}

export type NumberEditRead =
  /** An empty field: `value` is the rules' `emptyValue`. */
  | { kind: "empty"; value: number | null }
  /** A number to commit (rounded with `integer`, held to min / max). */
  | { kind: "value"; value: number }
  /** Not taken: the start value comes back and `reason` is said ("“12x”: not a number"). */
  | { kind: "refused"; reason: string };

/** A refusal as the field says it: the typed text (up to 8 characters) in quotes, then why. */
export const refusalText = (text: string, reason: string): string => {
  const t = text.trim();
  return `“${t.length > 8 ? `${t.slice(0, 8)}…` : t}”: ${reason}`;
};

/** What a field's text means when an edit ends (or, with `commit="change"`, on each keystroke). */
export const readNumberEdit = (text: string, rules: NumberEditRules = {}): NumberEditRead => {
  if (!text.trim()) return { kind: "empty", value: rules.emptyValue ?? null };
  const parsed = parseNumberText(text, rules.format, rules.shorthand);
  if (parsed === null) return { kind: "refused", reason: refusalText(text, rules.junkReason?.(text) ?? "not a number") };
  const n = rules.integer ? Math.round(parsed) : parsed;
  const reason = rules.validate?.(n) ?? null;
  if (reason !== null) return { kind: "refused", reason: refusalText(text, reason) };
  return { kind: "value", value: clampNumber(n, rules) };
};

/** An edit that ends (blur / Enter with `commit="blur"`): the start text back (trimmed) is no edit at all, so a rounded
 *  default ("216" for 215.8) left as it was never commits. */
export const finishNumberEdit = (text: string, startText: string, rules: NumberEditRules = {}): NumberEditRead | { kind: "unchanged" } =>
  text.trim() === startText.trim() ? { kind: "unchanged" } : readNumberEdit(text, rules);
