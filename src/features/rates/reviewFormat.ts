import type { RateMetaEntry, RatesMeta } from "../../data/ratesMetaFile";
import { compareShardKeys } from "../../utilities/shardKeys";
import { METHOD_WORDS } from "../shard/methodWords";
import { IGNORE_REASONS, REVIEW_RULES, ROW_STATUS, roundRate, type IgnoreReason, type Review, type ReviewRow } from "./review";

/*
 * The review's files (D16 phase C, contract §5): review.md for the owner to tick rows, review.json (everything,
 * read back by `--apply`), proposed-rates.json, and the new rates.json + rates-meta.json once rows are ticked.
 * Pure: scripts/rate-review.ts does the reading and writing.
 */

const SHORT_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "update rates from player reports (dec 2026)" for a review made on 2026-12-16. */
export const commitMessage = (date: string): string => {
  const [year, month] = date.split("-").map(Number);
  return `update rates from player reports (${SHORT_MONTHS[month - 1]} ${year})`;
};

const num = (value: number | null): string => (value === null || !Number.isFinite(value) ? "–" : String(roundRate(value)));
const percent = (change: number | null): string => (change === null ? "–" : `${change > 0 ? "+" : ""}${(change * 100).toFixed(1)} %`);
const times = (value: number): string => `×${value.toFixed(2)}`;
const date = (unixSeconds: number): string => new Date(unixSeconds * 1000).toISOString().slice(0, 10);
const cell = (text: string): string => text.replace(/\|/g, "\\|");

const holdsStatsCell = (row: ReviewRow): string => {
  if (row.todayOverMedian === null) return "–";
  const detail = `today ÷ reported ${times(row.todayOverMedian)}, Max Stats ${times(row.maxStatsMultiplier)}`;
  return row.holdsStats ? `**yes** (${detail})` : `no (${detail})`;
};

const proposedCell = (row: ReviewRow): string => (row.proposed !== null ? `**${num(row.proposed)}**` : cell(`– (${ROW_STATUS[row.status]})`));
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : word.endsWith("h") ? "es" : "s"}`;

const reasons = (counts: Partial<Record<IgnoreReason, number>>): string =>
  Object.entries(counts)
    .map(([reason, count]) => `${count} ${IGNORE_REASONS[reason as IgnoreReason]}`)
    .join(", ");

/** review.md: the header (counts, rules), one table row per shard × method, then the flagged, mismatched and ignored reports. */
export const reviewMarkdown = (review: Review): string => {
  const { totals, rows } = review;
  const ignoredCounts: Partial<Record<IgnoreReason, number>> = {};
  for (const { reason } of review.ignored) ignoredCounts[reason] = (ignoredCounts[reason] ?? 0) + 1;
  const R = REVIEW_RULES;
  const lines = [
    `# Rate review ${review.date}`,
    "",
    `${plural(totals.reports, "report")} · ${totals.counted} counted from ${plural(totals.players, "player")} · ${totals.ignored} ignored` +
      (totals.ignored ? ` (${reasons(ignoredCounts)})` : "") +
      ` · ${plural(totals.rows, "shard × method row")} · **${totals.proposed} proposed** · ${plural(totals.mismatches, "multiplier mismatch")}`,
    "",
    "Rules (owner decision Q6, docs/revamp/rate-reports.md §3–§4):",
    "",
    "- Counted: each player's latest report per shard × method that isn't deleted or hidden, from a user who isn't banned or",
    `  muted, ≤ ${R.maxAgeDays} days old` +
      (review.since !== null ? `, from ${date(review.since)}` : "") +
      ", after the shard's balance cutoff; a bait shard's fishing / Star Bait report only with Wooden Bait.",
    "- Base = reported per hour ÷ M, M recomputed with today's rate model (reportMultiplier) from the stored stats; a client M",
    `  more than ${R.multiplierTolerance * 100} % off is listed below.`,
    `- Flagged (left out, listed): beyond ${R.madLimit} × ${R.madScale} × MAD of log(base) from the median with ≥ ${R.minPlayers} players;`,
    "  below that only a base more than 20× from today's.",
    `- Proposed for the base rate's method only: ≥ ${R.minPlayers} unflagged players from ≥ ${R.minIpGroups} IP groups (a purged hash is`,
    `  its own group) and |Δ| ≥ ${R.minChange * 100} %: the median of the unflagged bases at rates.json's precision. Other methods: information.`,
    `- Base holds stats? = today ÷ the reported median within ${R.holdsStatsTolerance * 100} % of the Max Stats M (HF 181, karma 10,`,
    `  Python / King Cobra / Sea Serpent / Tiamat 10, Safari HF 34, Wooden Bait) or above ${R.holdsStatsAbove}: today's base`,
    "  probably already holds fortune (Q4: a reviewed base is a true base).",
  ];
  if (review.cutoffs.length) {
    lines.push("", "Balance cutoffs:", "");
    for (const cutoff of review.cutoffs) lines.push(`- ${cutoff.shard ?? "every shard"} from ${date(cutoff.since)}${cutoff.note ? `: ${cutoff.note}` : ""}`);
  }
  lines.push(
    "",
    "Apply the ticked rows: `pnpm exec tsx scripts/rate-review.ts --apply <ids|all> --from <this folder>` (display or internal ids).",
    "",
    "| Shard | Method | Base today | Proposed | Δ | Players | p25–p75 | Flagged | Newest | Base holds stats? |",
    "|---|---|--:|--:|--:|--:|--:|--:|---|---|",
  );
  for (const row of rows) {
    const method = METHOD_WORDS[row.method] + (row.method === row.rateMethod ? "" : " (other method)");
    lines.push(
      `| ${cell(`${row.name} (${row.id})`)} | ${method} | ${num(row.today)} | ${proposedCell(row)} | ${percent(row.change)} | ` +
        `${row.players} · ${row.ipGroups} IP | ${row.p25 === null ? "–" : `${num(row.p25)}–${num(row.p75)}`} | ${row.flagged || ""} | ` +
        `${row.newest ?? "–"} | ${holdsStatsCell(row)} |`,
    );
  }

  const flagged = rows.flatMap((row) => row.reports.filter((report) => report.flag).map((report) => ({ row, report })));
  if (flagged.length) {
    lines.push("", "## Flagged reports", "", "| Shard | Method | Report | Player | Per hour | M | Base | Why |", "|---|---|---|---|--:|--:|--:|---|");
    for (const { row, report } of flagged)
      lines.push(
        `| ${cell(row.name)} | ${METHOD_WORDS[row.method]} | ${report.id} | ${cell(report.user)} (${report.userId}) | ${num(report.perHour)} | ` +
          `${report.multiplier.toFixed(3)} | ${num(report.base)} | ${report.flag === "logMad" ? "log-MAD" : "> 20× from today"} |`,
      );
  }

  const mismatched = rows.flatMap((row) => row.reports.filter((report) => report.mismatch).map((report) => ({ row, report })));
  if (mismatched.length) {
    lines.push(
      "",
      "## Multiplier mismatches (client M vs today's)",
      "",
      "| Shard | Method | Report | Client M | M today | Reported |",
      "|---|---|---|--:|--:|---|",
    );
    for (const { row, report } of mismatched)
      lines.push(
        `| ${cell(row.name)} | ${METHOD_WORDS[row.method]} | ${report.id} | ${report.clientMultiplier.toFixed(3)} | ${report.multiplier.toFixed(3)} | ` +
          `${date(report.createdAt)} |`,
      );
  }

  const ignoredRows = rows.filter((row) => Object.keys(row.ignored).length);
  if (ignoredRows.length) {
    lines.push("", "## Ignored reports by row", "");
    for (const row of ignoredRows) lines.push(`- ${row.name} · ${METHOD_WORDS[row.method]}: ${reasons(row.ignored)}`);
  }
  const elsewhere = review.ignored.filter((ignored) => ignored.reason === "unknownShard" || ignored.reason === "notReportable");
  if (elsewhere.length) {
    lines.push("", "Not in any row:", "");
    for (const ignored of elsewhere) lines.push(`- ${ignored.id}: ${ignored.shard} · ${ignored.method} (${IGNORE_REASONS[ignored.reason]})`);
  }
  return `${lines.join("\n")}\n`;
};

/**
 * review.json: the whole review, read back by `--apply`, without the IP hashes: they are kept 30 days and used only
 * while reviewing (Q8), so they never land in a file (the row's IP-group counts stay).
 */
export const reviewJson = (review: Review): string => `${JSON.stringify(review, (key, value: unknown) => (key === "ipHash" ? undefined : value), 2)}\n`;

/** proposed-rates.json: {displayId: new base} for the proposed rows, in shard-key order. */
export const proposedRates = (review: Review): Record<string, number> =>
  Object.fromEntries(
    review.rows
      .filter((row) => row.proposed !== null)
      .map((row) => [row.id, row.proposed!] as const)
      .sort(([a], [b]) => compareShardKeys(a, b)),
  );

/** rates.json as the repo writes it: 2-space JSON, one id per line, the given key order, a trailing newline. */
export const formatRates = (rates: Readonly<Record<string, number>>): string => `${JSON.stringify(rates, null, 2)}\n`;

/**
 * rates-meta.json: sorted by internal id, each entry's keys in one order, 2-space JSON with the spread on one line
 * (`"spread": [150, 196]`), a trailing newline.
 */
export const formatRatesMeta = (meta: Readonly<RatesMeta>): string => {
  const ordered = Object.keys(meta)
    .sort()
    .map((internalId): [string, RateMetaEntry] => {
      const { method, source, players, month, spread } = meta[internalId];
      return [internalId, { method, source, ...(players !== undefined && { players }), month, ...(spread && { spread }) }];
    });
  const text = JSON.stringify(Object.fromEntries(ordered), null, 2).replace(/\[\n\s+([^,\n]+),\n\s+([^,\n]+)\n\s+\]/g, "[$1, $2]");
  return `${text}\n`;
};

/** The meta entry a proposed row writes. */
export const reportMetaEntry = (row: ReviewRow): RateMetaEntry => ({
  method: row.method,
  source: "reports",
  players: row.used,
  month: row.newest!,
  spread: [roundRate(row.p25!), roundRate(row.p75!)],
});

/**
 * The new rates.json and rates-meta.json with the ticked rows applied (`ids`: display or internal ids, any case, or
 * "all" for every proposed row). rates.json keeps its key order. Throws, naming them, on ids that aren't proposed
 * rows or whose base changed since the review.
 */
export const applyToRates = (
  rates: Readonly<Record<string, number>>,
  meta: Readonly<RatesMeta>,
  rows: readonly ReviewRow[],
  ids: readonly string[] | "all",
): { rates: Record<string, number>; meta: RatesMeta; applied: ReviewRow[] } => {
  const proposed = rows.filter((row) => row.status === "proposed" && row.proposed !== null);
  let applied: ReviewRow[];
  if (ids === "all") applied = proposed;
  else {
    const problems: string[] = [];
    applied = [];
    for (const wanted of ids) {
      const key = wanted.trim().toUpperCase();
      const row = proposed.find((r) => r.id.toUpperCase() === key || r.internalId.toUpperCase() === key);
      if (row) {
        if (!applied.includes(row)) applied.push(row);
        continue;
      }
      const matches = rows.filter((r) => r.id.toUpperCase() === key || r.internalId.toUpperCase() === key);
      // The base rate's method row says why there's no proposal; another method's row is information anyway.
      const other = matches.find((r) => r.method === r.rateMethod) ?? matches[0];
      problems.push(other ? `${wanted} (${other.name}): not proposed (${ROW_STATUS[other.status]})` : `${wanted}: not in this review`);
    }
    if (problems.length) throw new Error(`Can't apply:\n  ${problems.join("\n  ")}`);
  }
  const stale = applied.filter((row) => rates[row.id] !== row.today);
  const staleLine = (row: ReviewRow) =>
    `${row.id} ${row.name}: ${row.today} then, ${rates[row.id]} now${rates[row.id] === row.proposed ? " (already applied)" : ""}`;
  if (stale.length) throw new Error(`rates.json changed since the review (review again):\n  ${stale.map(staleLine).join("\n  ")}`);

  const nextRates: Record<string, number> = { ...rates };
  const nextMeta: RatesMeta = { ...meta };
  for (const row of applied) {
    nextRates[row.id] = row.proposed!;
    nextMeta[row.internalId] = reportMetaEntry(row);
  }
  return { rates: nextRates, meta: nextMeta, applied };
};
