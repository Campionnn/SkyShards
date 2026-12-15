// The Shards number field's rules (spec §2, NOTES "The number field"): how a rate or a price shows, what a typed one
// means, and why one is refused. Owner 2026-12-15: rates take the shorthand too ("2k" = 2,000/h); junk, 0 and negatives
// are refused with a reason. Prices show exact, grouped, in whole coins from 100 ("8,858", "1,234,567"; tenths only below
// 100) everywhere — the field, "live …", the facts, the toasts (critique P1-3). Rates: rounded defaults ("216", "9.5"),
// your own value as typed. Pure: numberRules.test.ts.

export type EditKind = "rate" | "price";

const grouped1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const grouped2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const grouped4 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

/** A default rate rounded for reading (no raw floats like 0.41666666667): whole from 100, else 1–2 decimals. */
export const roundRate = (n: number) => (n >= 100 ? Math.round(n) : n >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100);

/** A price in whole coins from 100 ("8,858", "9,477,214"), tenths below ("12.3"): one format per column. */
export const roundPrice = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10);

/** The default / live value as the field, "default …" / "live …", the facts and the toasts show it. */
export const baseText = (value: number, kind: EditKind): string => (kind === "rate" ? grouped2.format(roundRate(value)) : grouped1.format(roundPrice(value)));

/** The player's own number as the field shows it: a rate as typed ("1,050", "12.25"); a price in whole coins ("1,234,567"). */
export const ownText = (value: number, kind: EditKind): string => (kind === "price" ? grouped1.format(roundPrice(value)) : grouped4.format(value));

/** What a typed number is stored as: prices in whole coins from 100 (tenths below), rates as typed. */
export const storedValue = (value: number, kind: EditKind) => (kind === "price" ? roundPrice(value) : value);

/** Typing the default / live value (exact, or as the field rounds it) means "no override". */
export const isBaseValue = (value: number, base: number | null, kind: EditKind) =>
  base !== null && (value === base || value === (kind === "rate" ? roundRate(base) : roundPrice(base)));

const EXAMPLE: Readonly<Record<EditKind, string>> = { rate: "2k", price: "1.5m" };

/** Why a parsed number is refused, or null: 0 and negatives ("must be above 0"; prices round first, so 0.04 is 0). The kit's
 *  NumberField says it with the text: "“-5”: must be above 0". */
export const valueProblem = (value: number, kind: EditKind): string | null => (storedValue(value, kind) > 0 ? null : "must be above 0");

/** The reason for text that isn't a number: "not a number (try 2k)" / "(try 1.5m)" (said as "“12x”: not a number (try 2k)"). */
export const junkProblem = (kind: EditKind) => `not a number (try ${EXAMPLE[kind]})`;
