import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RatesMeta } from "../../data/ratesMetaFile";
import { loadDefaultRates, loadFusionJson, PUBLIC_DIR } from "../../test/fixtures";
import { reportMultiplier, type ReportStats } from "./reportModel";
import { buildReview, type AdminReport } from "./review";
import { applyToRates, commitMessage, formatRates, formatRatesMeta, proposedRates, reviewJson, reviewMarkdown } from "./reviewFormat";

const fusion = loadFusionJson();
const idOf = (internalId: string): string => Object.entries(fusion.shards).find(([, s]) => s.internal_id === internalId)![0];
const GHOST = idOf("SHARD_GHOST");
const RATES = { ...loadDefaultRates(), [GHOST]: 850 };
const NOW = new Date("2026-12-16T12:00:00Z");
const MAX: ReportStats = { hunterFortune: 181, leviathanLevel: 10, pythonLevel: 10, kingCobraLevel: 10, seaSerpentLevel: 10, tiamatLevel: 10 };
const M = reportMultiplier({ id: GHOST, internal_id: "SHARD_GHOST", rarity: "epic" }, "black_hole", MAX);

let n = 0;
const ghost = (perHour: number, ip: string, method = "black_hole", stats = MAX): AdminReport => ({
  id: `r${++n}`,
  shard: "SHARD_GHOST",
  method,
  shards: null,
  minutes: null,
  perHour,
  base: perHour / M,
  multiplier: M,
  clientMultiplier: method === "black_hole" ? M : 2.91,
  stats,
  createdAt: NOW.getTime() / 1000 - 3 * 86_400 + n,
  user: { id: `u${n}`, username: `hunter${n}`, global_name: null, banned: false, muted: false },
  ipHash: ip,
  hidden: false,
  deletedAt: null,
});

/** Ghost: 5 players ≈ 900/hr at Max Stats (base ≈ 173) + one outlier; 2 Charm players (information). */
const reports = [
  ...[860, 880, 900, 920, 940].map((rate, i) => ghost(rate, `ip${i % 3}`)),
  ghost(2700, "ip9"),
  ghost(280, "ip1", "charm", { hunterFortune: 181, leviathanLevel: 10 }),
  ghost(300, "ip2", "charm", { hunterFortune: 181, leviathanLevel: 10 }),
];
const review = buildReview({ reports, shards: fusion.shards, rates: RATES, today: NOW });

describe("rates.json formatting", () => {
  it("formatRates writes today's file byte for byte", () => {
    const text = readFileSync(PUBLIC_DIR + "rates.json", "utf8");
    expect(formatRates(JSON.parse(text) as Record<string, number>)).toBe(text);
  });
});

describe("proposed-rates.json and applying ticked rows", () => {
  it("proposes Ghost 850 → 173", () => {
    expect(proposedRates(review)).toEqual({ [GHOST]: 173 });
  });

  it("changes only the ticked ids' lines and writes their meta", () => {
    const meta: RatesMeta = { SHARD_ZEBRA: { method: "lasso", source: "hand", month: "2025-08" } };
    const result = applyToRates(RATES, meta, review.rows, [GHOST.toLowerCase()]);
    expect(Object.keys(result.rates)).toEqual(Object.keys(RATES));
    const before = formatRates(RATES).split("\n");
    const after = formatRates(result.rates).split("\n");
    expect(after.filter((line, i) => line !== before[i])).toEqual([`  "${GHOST}": 173,`]);
    expect(result.meta).toEqual({
      SHARD_ZEBRA: meta.SHARD_ZEBRA,
      SHARD_GHOST: { method: "black_hole", source: "reports", players: 5, month: "2026-12", spread: [169, 177] },
    });
    expect(applyToRates(RATES, {}, review.rows, ["shard_ghost"]).applied).toHaveLength(1);
    expect(applyToRates(RATES, {}, review.rows, "all").applied.map((row) => row.id)).toEqual([GHOST]);
  });

  it("refuses ids that aren't proposed, aren't in the review, or whose base changed since", () => {
    expect(() => applyToRates(RATES, {}, review.rows, ["C5"])).toThrow(/C5: not in this review/);
    const charmOnly = review.rows.filter((row) => row.method === "charm");
    expect(() => applyToRates(RATES, {}, charmOnly, [GHOST])).toThrow(/not proposed/);
    expect(() => applyToRates({ ...RATES, [GHOST]: 900 }, {}, review.rows, [GHOST])).toThrow(/changed since the review/);
    expect(() => applyToRates({ ...RATES, [GHOST]: 173 }, {}, review.rows, [GHOST])).toThrow(/already applied/);
  });

  it("rates-meta.json is sorted by internal id with one key order", () => {
    const text = formatRatesMeta({
      SHARD_B: { source: "reports", month: "2026-12", method: "charm", spread: [1, 2.5], players: 6 } as never,
      SHARD_A: { method: "lasso", source: "hand", month: "2025-08" },
    });
    expect(text).toBe(
      '{\n  "SHARD_A": {\n    "method": "lasso",\n    "source": "hand",\n    "month": "2025-08"\n  },\n' +
        '  "SHARD_B": {\n    "method": "charm",\n    "source": "reports",\n    "players": 6,\n    "month": "2026-12",\n    "spread": [1, 2.5]\n  }\n}\n',
    );
  });
});

describe("review.md", () => {
  const md = reviewMarkdown(review);
  it("has the counts, the rules and the proposed row first", () => {
    expect(md).toMatch(/^# Rate review 2026-12-16\n/);
    expect(md).toContain("8 reports · 8 counted from 8 players · 0 ignored · 2 shard × method rows · **1 proposed**");
    expect(md).toContain("≥ 5 unflagged players from ≥ 3 IP groups");
    const table = md.split("\n").filter((line) => line.startsWith("| Ghost"));
    expect(table[0]).toMatch(/^\| Ghost \(E\d+\) \| Pocket Black Hole \| 850 \| \*\*173\*\* \| -79\.7 % \| 6 · 4 IP \| 169–177 \| 1 \| 2026-12 \| \*\*yes\*\*/);
    expect(table[1]).toContain("Charm (other method) | 850 | – (information only)");
  });

  it("escapes pipes inside cells, so every table row has the header's 10 columns", () => {
    const small = buildReview({ reports, shards: fusion.shards, rates: { ...RATES, [GHOST]: 180 }, today: NOW });
    const rows = reviewMarkdown(small)
      .split("\n")
      .filter((line) => line.startsWith(`| Ghost (${GHOST})`));
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.includes("Pocket Black Hole"))).toContain("– (\\|Δ\\| < 15 %)");
    for (const row of rows) expect(row.split(/(?<!\\)\|/)).toHaveLength(12);
  });

  it("lists flagged reports and multiplier mismatches", () => {
    expect(md).toContain("## Flagged reports");
    expect(md).toMatch(/\| r6 \| hunter6 \(u6\) \| 2700 \| 5\.211 \| 518 \| log-MAD \|/);
    expect(md).not.toContain("## Multiplier mismatches");
  });

  it("review.json keeps everything but the IP hashes (Q8)", () => {
    const json = reviewJson(review);
    expect(json).not.toContain("ipHash");
    expect(JSON.parse(json)).toMatchObject({ date: "2026-12-16", totals: { proposed: 1 } });
  });

  it("suggests the commit message", () => {
    expect(commitMessage("2026-12-16")).toBe("update rates from player reports (dec 2026)");
  });
});
