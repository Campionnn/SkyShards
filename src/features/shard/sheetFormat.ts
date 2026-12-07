// The ShardSheet's presentation helpers (number formats, the rate breakdown as table rows, section order, the
// two-column split, "did you mean"). Pure: no React, no DOM.

import type { Shard } from "../../types/types";
import { formatTime } from "../../utilities/format";
import { normalizeShardKey } from "../links";
import type { SheetRateBreakdown, SheetRateRow } from "./model";

const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Shards per hour: 4,430 · 72.5 · 0.29; "–" when not a number. */
export const fmtRate = (n: number): string => (!Number.isFinite(n) ? "–" : n >= 100 ? nf0.format(n) : n >= 10 ? nf1.format(n) : nf2.format(n));

/** A factor: ×1.65, ×3.158 → ×3.16. */
export const fmtFactor = (n: number): string => `×${nf2.format(n)}`;

export const fmtInt = (n: number): string => nf0.format(n);

/** "1 other", "112 others", "1,250 orders". */
export const plural = (n: number, word: string, many = `${word}s`): string => `${nf0.format(n)} ${n === 1 ? word : many}`;

/** The rate model's Kraken step ("Kuudra T5") as a row label; without a tier set: "Kuudra: no tier set" (not "Kuudra NONE"). */
export const kuudraLabel = (label: string): string => (/\bnone$/i.test(label.trim()) ? "Kuudra: no tier set" : `${label} runs`);

/** Hunting Fortune so far: 181, 215.8. */
export const fmtFortune = (n: number): string => nf1.format(n);

/** A fraction as a percentage: 0.508 → "50.8 %". */
export const fmtPct = (fraction: number): string => `${nf1.format(fraction * 100)} %`;

/** Time per shard, finer than formatTime where rows are compared: 0.8 sec · 41 sec · 1 min 4 sec, then formatTime. */
export const fmtHours = (hours: number): string => {
  if (!Number.isFinite(hours) || hours < 0) return "–";
  const seconds = hours * 3600;
  if (seconds < 9.95) return `${nf1.format(seconds)} sec`;
  const total = Math.round(seconds);
  if (total < 60) return `${total} sec`;
  if (total < 600) return total % 60 ? `${Math.floor(total / 60)} min ${total % 60} sec` : `${total / 60} min`;
  return formatTime(hours);
};

/** How old Bazaar prices are, in the site's units: "44 sec ago", "3 min ago", "2 hr ago"; "age unknown" without a time. */
export const ageText = (updatedAt: number | null, now: number): string => {
  if (updatedAt === null) return "age unknown";
  const seconds = Math.max(0, Math.round((now - updatedAt) / 1000));
  if (seconds < 60) return `${seconds} sec ago`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} hr ago`;
};

/**
 * A typed number: "1,250", "2.5", and for coins "10k", "2.5m", "2b". null: empty (back to the default);
 * undefined: not a number.
 */
export const parseNumber = (text: string): number | null | undefined => {
  const t = text.trim().toLowerCase().replace(/,/g, "");
  if (!t) return null;
  const m = /^(\d+(?:\.\d+)?|\.\d+)([kmb])?$/.exec(t);
  if (!m) return undefined;
  const scale = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1;
  return Number(m[1]) * scale;
};

// ─── Your rate: the breakdown as Step · Change · Total rows ──────────────────────────────────────

export interface RateTableRow {
  key: string;
  row: SheetRateRow;
  /** "×1.65", "+181"; empty for base and override rows. */
  change: string;
  /** "1,403/hr" or "191 HF" (fortune rows: the Hunting Fortune so far). */
  total: string;
  /** Fortune rows sit indented under the rate they feed. */
  indent: boolean;
  /** The last row: the rate the calculator uses. */
  final: boolean;
}

export const rateTableRows = (rate: SheetRateBreakdown): RateTableRow[] =>
  rate.rows.map((row, i, rows) => {
    const fortune = row.stage === "fortuneAdd" || row.stage === "fortuneMult";
    const change =
      row.stage === "rate" || row.stage === "fortuneMult" || row.stage === "fortune"
        ? fmtFactor(row.value)
        : row.stage === "fortuneAdd"
          ? `+${fmtFortune(row.value)}`
          : "";
    return {
      key: `${row.id}-${i}`,
      row,
      change,
      total: fortune ? `${fmtFortune(row.running)} HF` : `${fmtRate(row.running)}/hr`,
      indent: fortune,
      final: i === rows.length - 1,
    };
  });

/** "850 × 1.65 × (1 + (181 + 10) × 1.13 ÷ 100) = 4,430/hr"; null when there is nothing to multiply (one row, Kuudra, an override). */
export const rateFormula = (rate: SheetRateBreakdown): string | null => {
  const rows = rate.rows;
  if (rows.length < 2 || rows.some((row) => row.stage === "override" || row.id === "kraken")) return null;
  const parts: string[] = [];
  const adds: string[] = [];
  const mults: string[] = [];
  for (const row of rows) {
    if (row.stage === "base") parts.splice(0, parts.length, fmtRate(row.value));
    else if (row.stage === "rate") parts.push(nf2.format(row.value));
    else if (row.stage === "fortuneAdd") adds.push(fmtFortune(row.value));
    else if (row.stage === "fortuneMult" && !row.noEffect) mults.push(nf2.format(row.value));
  }
  if (adds.length) {
    const sum = adds.length > 1 ? `(${adds.join(" + ")})` : adds[0];
    parts.push(`(1 + ${sum}${mults.map((m) => ` × ${m}`).join("")} ÷ 100)`);
  }
  return `${parts.join(" × ")} = ${fmtRate(rate.rate)}/hr`;
};

/**
 * What a custom rate replaces, said on its row (critique-2): Python and the fortune still apply on top, so a rate
 * measured with them active would count them twice. Null when nothing applies on top (shop, Kuudra…).
 */
export const customRateNote = (rate: Pick<SheetRateBreakdown, "rows" | "situation">): string | null => {
  const python = rate.rows.some((row) => row.id === "python");
  const fortune = rate.situation === "safari" ? "Safari Hunting Fortune" : rate.situation === "hunted" ? "Hunting Fortune" : null;
  if (python && fortune) return `before Python and ${fortune}`;
  if (python) return "before Python";
  return fortune ? `before ${fortune}` : null;
};

// ─── Sections: order by profile, two balanced columns ─────────────────────────────────────────────

export type SheetKey = "overview" | "rate" | "recipes" | "market" | "line" | "yours";

/**
 * What the player came for first (critique P1-2). Ironman: the rate and what you own, the Bazaar last; Yours sits under
 * Your rate so the columns balance (critique-2). Normal: the price and the market first.
 */
export const SECTION_ORDER: Readonly<Record<"ironman" | "normal", readonly SheetKey[]>> = {
  ironman: ["overview", "rate", "yours", "recipes", "line", "market"],
  normal: ["overview", "rate", "market", "recipes", "yours", "line"],
};

/** Splits an ordered list where the two halves' estimated heights differ least (reading order kept: left = a prefix). */
export const balance = <K>(keys: readonly K[], height: (key: K) => number): [K[], K[]] => {
  if (keys.length < 2) return [[...keys], []];
  const total = keys.reduce((sum, key) => sum + height(key), 0);
  let best = 1;
  let bestDiff = Infinity;
  let left = 0;
  for (let i = 1; i < keys.length; i++) {
    left += height(keys[i - 1]);
    const diff = Math.abs(total - 2 * left);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  return [keys.slice(0, best), keys.slice(best)];
};

// ─── Unknown shard: "Did you mean" ────────────────────────────────────────────────────────────────

/** Optimal string alignment distance: a swapped pair of letters counts as one typo ("gohst" → "ghost"). */
const editDistance = (a: string, b: string): number => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
};

/** Close names only (Greenhouse's rule): the text is part of the name, or the name is a few typos away. */
export const didYouMean = <T extends Pick<Shard, "name">>(query: string, shards: readonly T[], limit = 3): T[] => {
  const q = normalizeShardKey(query);
  if (q.length < 3) return [];
  return shards
    .map((shard) => {
      const name = normalizeShardKey(shard.name);
      if (name.includes(q)) return { shard, score: 0.5 };
      const distance = editDistance(q, name);
      return { shard, score: distance <= Math.min(3, Math.max(1, Math.floor(name.length / 4))) ? distance : Infinity };
    })
    .filter((x) => Number.isFinite(x.score))
    .sort((a, b) => a.score - b.score || a.shard.name.localeCompare(b.shard.name))
    .slice(0, limit)
    .map((x) => x.shard);
};
