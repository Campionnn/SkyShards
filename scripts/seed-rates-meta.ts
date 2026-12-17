/**
 * Seeds public/rates-meta.json (D16, research/rate-reports/contract.md §5) once: every shard with a rates.json rate > 0
 * and a SHARD_SOURCES entry gets `{"method": rateMethod, "source": "hand", "month": "YYYY-MM"}`, the month being when
 * its rates.json line last changed (`git blame --line-porcelain`, read-only; the author's own time zone; revisions in
 * .git-blame-ignore-revs skipped). Keyed by internal id, sorted, written like `scripts/rate-review.ts --apply` writes it.
 *
 *   pnpm exec tsx scripts/seed-rates-meta.ts            write it (refuses to overwrite an existing file)
 *   pnpm exec tsx scripts/seed-rates-meta.ts --force    rewrite the hand-set entries, keeping every "reports" entry
 *   pnpm exec tsx scripts/seed-rates-meta.ts --dry-run  only print the month and commit counts
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRatesMeta, type RatesMeta } from "../src/data/ratesMetaFile";
import { SHARD_SOURCES } from "../src/data/shardSources";
import { formatRatesMeta } from "../src/features/rates/reviewFormat";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const RATES = "public/rates.json";
const META = join(root, "public", "rates-meta.json");
const force = process.argv.includes("--force");
const dryRun = process.argv.includes("--dry-run");

const read = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), "utf8")) as T;
const fusion = read<{ shards: Record<string, { internal_id: string; name: string }> }>("public/fusion-data.json").shards;
const rates = read<Record<string, number>>(RATES);

interface Blame {
  month: string;
  commit: string;
  summary: string;
}

/** Display id → when and by which commit its rates.json line last changed. */
const blameLines = (): Map<string, Blame> => {
  const ignore = existsSync(join(root, ".git-blame-ignore-revs")) ? ["--ignore-revs-file", ".git-blame-ignore-revs"] : [];
  const text = execFileSync("git", ["blame", "--line-porcelain", ...ignore, "--", RATES], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const lines = new Map<string, Blame>();
  let commit = "";
  let time = 0;
  let tz = "+0000";
  let summary = "";
  for (const line of text.split("\n")) {
    if (/^[0-9a-f]{40} /.test(line)) commit = line.slice(0, 40);
    else if (line.startsWith("author-time ")) time = Number(line.slice(12));
    else if (line.startsWith("author-tz ")) tz = line.slice(10).trim();
    else if (line.startsWith("summary ")) summary = line.slice(8);
    else if (line.startsWith("\t")) {
      const id = /^\s*"([^"]+)":/.exec(line.slice(1))?.[1];
      if (!id) continue;
      const sign = tz.startsWith("-") ? -1 : 1;
      const offset = sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5))) * 60;
      lines.set(id, { month: new Date((time + offset) * 1000).toISOString().slice(0, 7), commit, summary });
    }
  }
  return lines;
};

if (existsSync(META) && !force && !dryRun) {
  console.error("public/rates-meta.json exists: the seed runs once. Use --force to rewrite its hand-set entries (reports entries are kept).");
  process.exit(1);
}

const blame = blameLines();
const existing: RatesMeta = existsSync(META) ? parseRatesMeta(JSON.parse(readFileSync(META, "utf8"))) : {};
const meta: RatesMeta = Object.fromEntries(Object.entries(existing).filter(([, entry]) => entry.source === "reports"));
const byMonth = new Map<string, number>();
const byCommit = new Map<string, { summary: string; month: string; count: number }>();
let seeded = 0;

for (const [id, shard] of Object.entries(fusion)) {
  const source = SHARD_SOURCES[shard.internal_id];
  if (!source || !((rates[id] ?? 0) > 0) || meta[shard.internal_id]) continue;
  const line = blame.get(id);
  if (!line) throw new Error(`${id} (${shard.name}) has a rate but no line in ${RATES}`);
  meta[shard.internal_id] = { method: source.rateMethod, source: "hand", month: line.month };
  seeded++;
  byMonth.set(line.month, (byMonth.get(line.month) ?? 0) + 1);
  const commit = byCommit.get(line.commit) ?? { summary: line.summary, month: line.month, count: 0 };
  commit.count++;
  byCommit.set(line.commit, commit);
}

console.log(`${seeded} hand-set entries${Object.keys(meta).length > seeded ? ` (+ ${Object.keys(meta).length - seeded} from reports, kept)` : ""}`);
console.log("by month:");
for (const [month, count] of [...byMonth].sort(([a], [b]) => (a < b ? -1 : 1))) console.log(`  ${month}  ${String(count).padStart(3)}`);
console.log("commits owning the most lines:");
for (const [sha, { summary, month, count }] of [...byCommit].sort(([, a], [, b]) => b.count - a.count).slice(0, 8))
  console.log(`  ${sha.slice(0, 7)} ${month} ${String(count).padStart(3)}  ${summary}`);

if (!dryRun) {
  writeFileSync(META, formatRatesMeta(meta));
  console.log(`wrote public/rates-meta.json (${Object.keys(meta).length} entries)`);
}
