/**
 * Exports what SkyShards-API needs to validate "Report my rate" reports (D16, research/rate-reports/contract.md §2):
 * every SHARD_SOURCES entry with its display id, name, rarity, method, today's base rate, the methods it takes reports
 * for and the stats each method asks, plus the report limits and stat bounds of src/features/rates/reportModel.ts.
 *
 *   pnpm exec tsx scripts/export-shard-sources.ts                 print the JSON
 *   pnpm exec tsx scripts/export-shard-sources.ts --out <file>    write it
 *
 * The API copies it with `tools/sync_site_data.py <site checkout> [--check]` into data/shard-sources.json, so the
 * server and the dialog agree on which shard × method takes reports. Output is deterministic (sorted keys, the
 * reportModel's own method order) except `generated`, which the sync ignores when comparing.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SHARD_SOURCES } from "../src/data/shardSources";
import { REPORT_LIMITS, REPORT_METHODS, reportFields, reportMethods, STAT_BOUNDS } from "../src/features/rates/reportModel";
import type { RateShard } from "../src/services/rateModel";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");

interface FusionShard {
  name: string;
  rarity: RateShard["rarity"];
  internal_id: string;
}

const fusionText = read("public/fusion-data.json");
const fusionShards = (JSON.parse(fusionText) as { shards: Record<string, FusionShard> }).shards;
const rates = JSON.parse(read("public/rates.json")) as Record<string, number>;

/** internal id → display id; SHARD_SOURCES is keyed by internal id so renumbering can't drift it. */
const displayIds = new Map(Object.entries(fusionShards).map(([id, shard]) => [shard.internal_id, id]));

const byKey = <T>(entries: [string, T][]): Record<string, T> => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

const shards = byKey(
  Object.entries(SHARD_SOURCES).map(([internalId, source]) => {
    const id = displayIds.get(internalId);
    if (!id) throw new Error(`${internalId} is in SHARD_SOURCES but not in public/fusion-data.json`);
    const fusion = fusionShards[id];
    const rate = rates[id] ?? 0;
    const shard = { id, internal_id: internalId, rarity: fusion.rarity };
    const methods = reportMethods(internalId, rate);
    return [
      internalId,
      {
        id,
        name: fusion.name,
        rarity: fusion.rarity,
        rateMethod: source.rateMethod,
        alsoFrom: [...(source.alsoFrom ?? [])],
        limitedBy: source.limitedBy ?? null,
        bait: Boolean(source.bait),
        rate,
        reportMethods: methods,
        fields: Object.fromEntries(methods.map((method) => [method, reportFields(shard, method, source)])),
      },
    ];
  }),
);

const exported = {
  generated: new Date().toISOString().slice(0, 10),
  dataVersion: createHash("sha256").update(fusionText).digest("hex").slice(0, 12),
  methods: [...REPORT_METHODS],
  limits: { ...REPORT_LIMITS },
  statBounds: Object.fromEntries(Object.entries(STAT_BOUNDS).map(([key, { min, max }]) => [key, [min, max]])),
  shards,
};

const text = `${JSON.stringify(exported, null, 2)}\n`;
const outIndex = process.argv.indexOf("--out");
if (outIndex >= 0) {
  const out = process.argv[outIndex + 1];
  if (!out) throw new Error("--out needs a file path");
  writeFileSync(resolve(out), text);
  const reportable = Object.values(shards).filter((s) => s.reportMethods.length > 0).length;
  console.error(`wrote ${resolve(out)}: ${Object.keys(shards).length} shards, ${reportable} take reports`);
} else process.stdout.write(text);
