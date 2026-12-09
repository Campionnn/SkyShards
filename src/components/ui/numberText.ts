// NumberField's text ↔ number rules (docs/design-system/components.md "NumberField"), kept apart from the component so they
// are unit-tested (numberText.test.ts). Coins take today's calculator shorthand (CalculatorForm parseShorthandNumber /
// formatShorthandNumber): "200k", "2.5m", "2b" in; 2500000 shows as "2.5m", 1234567 stays "1234567".

export type NumberFormat = "plain" | "coins";

export interface NumberRules {
  format?: NumberFormat;
  min?: number;
  max?: number;
  /** Rounds to a whole number. */
  integer?: boolean;
}

const SHORTHAND = { k: 1_000, m: 1_000_000, b: 1_000_000_000 } as const;
const PLAIN = /^-?(?:\d+\.?\d*|\.\d+)$/;
const COINS = /^(-?(?:\d+\.?\d*|\.\d+))\s*([kmb])?$/;

/** The number in `text` ("1,000", "0.8", coins also "2.5m"), or null when it isn't one (empty included). */
export const parseNumberText = (text: string, format: NumberFormat = "plain"): number | null => {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[,\s_](?=\d)/g, "");
  if (!t) return null;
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

/** Drops float noise (0.1 + 0.2) without changing a real value. */
const tidy = (value: number) => Number(value.toPrecision(12));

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
  const parsed = parseNumberText(text, rules.format);
  if (parsed === null) return { kind: "invalid" };
  const value = clampNumber(parsed, rules);
  return { kind: "value", value, inRange: value === (rules.integer ? Math.round(parsed) : parsed) };
};
