/**
 * The owner's review of "Report my rate" reports (D16 phase C, research/rate-reports/contract.md §5).
 *
 *   pnpm exec tsx scripts/rate-review.ts [--api <base>] [--since yyyy-mm-dd] [--out <dir>]
 *       pulls GET <base>/skyshards/admin/rates/reports (default https://api.skyshards.com; header X-Admin-Key from the
 *       env SKYSHARDS_ADMIN_KEY) + the balance cutoffs, re-normalises every report with today's rate model and writes
 *       <dir>/review.md, review.json and proposed-rates.json (default research/rate-review/<today>/; local only).
 *   pnpm exec tsx scripts/rate-review.ts --input <admin-dump.json> [...]
 *       the same from a saved admin list body ({reports, total, cutoffs?}): dry runs and tests.
 *   pnpm exec tsx scripts/rate-review.ts --apply <ids|all> --from <review dir>
 *       writes the ticked rows (display or internal ids, comma-separated) into public/rates.json and
 *       public/rates-meta.json and prints the commit message.
 *
 * Extra: --today yyyy-mm-dd (the review's day; default today), --public <dir> (where --apply writes; default public).
 * The admin key is only ever sent as a header: never printed, never written.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseRatesMeta, type RatesMeta } from "../src/data/ratesMetaFile";
import { buildReview, type AdminDump, type AdminReport, type RateCutoff, type Review, type ReviewShard } from "../src/features/rates/review";
import { applyToRates, commitMessage, formatRates, formatRatesMeta, proposedRates, reviewJson, reviewMarkdown } from "../src/features/rates/reviewFormat";

const DEFAULT_API = "https://api.skyshards.com";
const PAGE = 500;

const fail = (message: string): never => {
  console.error(`rate-review: ${message}`);
  process.exit(1);
};

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) fail(`--${name} needs a value`);
  return value;
};
const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const dateOption = (name: string): string | undefined => {
  const value = option(name);
  if (value !== undefined && !isDate(value)) fail(`--${name} must be yyyy-mm-dd, got "${value}"`);
  return value;
};

const readJson = <T>(path: string): T => {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    return fail(`can't read ${path}: ${(error as Error).message}`);
  }
};
const show = (path: string): string => relative(process.cwd(), path) || ".";

// The review's day in local time (the folder name), as noon UTC so its UTC date is the same day.
const todayText = dateOption("today") ?? new Date().toLocaleDateString("en-CA");
const today = new Date(`${todayText}T12:00:00Z`);

const getJson = async <T>(url: string, key: string): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(url, { headers: { "X-Admin-Key": key, Accept: "application/json" } });
  } catch (error) {
    return fail(`can't reach ${url}: ${(error as Error).message}`);
  }
  if (!response.ok) fail(`${url} answered HTTP ${response.status}${response.status === 401 || response.status === 403 ? " (check SKYSHARDS_ADMIN_KEY)" : ""}`);
  return (await response.json()) as T;
};

/** Every report since `since` (paged with limit/offset until `total`) and the cutoffs. */
const fetchDump = async (base: string, since: number): Promise<AdminDump> => {
  const key = process.env.SKYSHARDS_ADMIN_KEY;
  if (!key) return fail("set SKYSHARDS_ADMIN_KEY (the API's admin key) in the environment, or use --input <dump.json>");
  const root = base.replace(/\/+$/, "");
  const reports: AdminReport[] = [];
  let total = Infinity;
  while (reports.length < total) {
    const page = await getJson<{ reports: AdminReport[]; total?: number }>(
      `${root}/skyshards/admin/rates/reports?since=${since}&limit=${PAGE}&offset=${reports.length}`,
      key,
    );
    if (!Array.isArray(page.reports)) fail("the reports answer has no reports list");
    total = page.total ?? reports.length + page.reports.length;
    if (page.reports.length === 0) break;
    reports.push(...page.reports);
  }
  const { cutoffs } = await getJson<{ cutoffs: RateCutoff[] }>(`${root}/skyshards/admin/rates/cutoffs`, key);
  console.error(`fetched ${reports.length} reports and ${cutoffs.length} cutoffs from ${root}`);
  return { reports, total, cutoffs };
};

const review = async (): Promise<void> => {
  const sinceText = dateOption("since") ?? new Date(today.getTime() - 365 * 86_400_000).toISOString().slice(0, 10);
  const since = Date.parse(`${sinceText}T00:00:00Z`) / 1000;
  const input = option("input");
  const dump = input ? readJson<AdminDump>(resolve(input)) : await fetchDump(option("api") ?? DEFAULT_API, since);
  if (!Array.isArray(dump.reports)) fail("the dump has no reports list");

  const shards = readJson<{ shards: Record<string, ReviewShard> }>("public/fusion-data.json").shards;
  const rates = readJson<Record<string, number>>("public/rates.json");
  const result = buildReview({ reports: dump.reports, shards, rates, today, cutoffs: dump.cutoffs ?? [], since });

  const out = resolve(option("out") ?? join("research", "rate-review", todayText));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "review.md"), reviewMarkdown(result));
  writeFileSync(join(out, "review.json"), reviewJson(result));
  writeFileSync(join(out, "proposed-rates.json"), `${JSON.stringify(proposedRates(result), null, 2)}\n`);

  const { totals } = result;
  console.log(
    `${totals.reports} reports since ${sinceText}: ${totals.counted} counted from ${totals.players} players, ${totals.ignored} ignored; ` +
      `${totals.rows} rows, ${totals.proposed} proposed`,
  );
  for (const row of result.rows.filter((r) => r.proposed !== null))
    console.log(`  ${row.id.padEnd(5)} ${row.name.padEnd(24)} ${String(row.today).padStart(8)} → ${String(row.proposed).padEnd(8)} ${row.used} players`);
  console.log(`wrote ${show(join(out, "review.md"))}, review.json, proposed-rates.json`);
  if (totals.proposed) console.log(`tick rows, then: pnpm exec tsx scripts/rate-review.ts --apply <ids|all> --from ${show(out)}`);
};

const apply = (which: string): void => {
  const from = option("from") ?? fail("--apply needs --from <review dir>");
  const saved = readJson<Review>(join(resolve(from), "review.json"));
  if (!Array.isArray(saved.rows)) fail(`${from}/review.json has no rows`);
  const ids = which.trim().toLowerCase() === "all" ? "all" : which.split(/[\s,]+/).filter(Boolean);

  const publicDir = resolve(option("public") ?? "public");
  const ratesPath = join(publicDir, "rates.json");
  const metaPath = join(publicDir, "rates-meta.json");
  const rates = readJson<Record<string, number>>(ratesPath);
  let meta: RatesMeta = {};
  if (existsSync(metaPath)) {
    const raw = readJson<Record<string, unknown>>(metaPath);
    meta = parseRatesMeta(raw);
    const bad = Object.keys(raw).filter((id) => !(id in meta));
    if (bad.length) fail(`${show(metaPath)} has malformed entries (fix them first): ${bad.join(", ")}`);
  }

  let result: ReturnType<typeof applyToRates>;
  try {
    result = applyToRates(rates, meta, saved.rows, ids);
  } catch (error) {
    return fail((error as Error).message);
  }
  if (result.applied.length === 0) fail("no proposed rows to apply");
  writeFileSync(ratesPath, formatRates(result.rates));
  writeFileSync(metaPath, formatRatesMeta(result.meta));

  for (const row of result.applied)
    console.log(`  ${row.id.padEnd(5)} ${row.name.padEnd(24)} ${row.today} → ${row.proposed} (${row.used} players, ${row.newest})`);
  console.log(`wrote ${show(ratesPath)} and ${show(metaPath)} (${result.applied.length} rates)`);
  console.log(`\ncommit message: ${commitMessage(saved.date)}`);
  console.log(
    "then the golden snapshots (skyshards-data): `pnpm test`; if only rate-driven lines changed, `pnpm exec vitest run -u` and commit " +
      'them separately ("refresh snapshots"). The API\'s data/shard-sources.json carries the rates too: run ' +
      "`tools/sync_site_data.py <site checkout>` in SkyShards-API.",
  );
};

const which = option("apply");
if (which !== undefined) apply(which);
else await review();
