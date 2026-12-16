// Build-time pieces of the share links (docs/revamp/share-links.md §3, §5) that need Node: the data version a share code
// carries (sha256 through node:crypto) and dist/share-meta.json, the shard table the Pages Function reads instead of the
// 3 MB fusion data. NODE ONLY: vite.config.ts, vitest.config.ts and tests import it; the app gets the version through
// the `__SHARE_DATA_VERSION__` define (src/vite-env.d.ts) and must never import this file.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildShareMeta } from "../share/meta";
import type { FusionJson } from "../types/types";

/** The files a calculation's numbers come from, relative to the project root, in hashing order. */
export const SHARE_DATA_FILES = { fusion: "public/fusion-data.json", rates: "public/rates.json" } as const;

/** dist/share-meta.json (the Function fetches it from its own assets; the renderer from https://skyshards.com). */
export const SHARE_META_FILE = "share-meta.json";

/**
 * The data version: the first 6 hex of sha256(fusion-data.json bytes + "\n" + rates.json bytes), lowercase. A share
 * whose version differs from the page's was made with other fusion data or rates ("numbers are today's").
 */
export function shareDataVersion(fusion: Uint8Array | string, rates: Uint8Array | string): string {
  return createHash("sha256").update(fusion).update("\n").update(rates).digest("hex").slice(0, 6);
}

export interface ShareDataFiles {
  /** The raw bytes, as hashed. */
  fusionBytes: Buffer;
  ratesBytes: Buffer;
  fusion: FusionJson;
  rates: Record<string, number>;
  dataVersion: string;
}

/** Reads the two data files once: their bytes for the version, their JSON for share-meta.json. */
export function readShareData(root: string): ShareDataFiles {
  const fusionBytes = readFileSync(resolve(root, SHARE_DATA_FILES.fusion));
  const ratesBytes = readFileSync(resolve(root, SHARE_DATA_FILES.rates));
  return {
    fusionBytes,
    ratesBytes,
    fusion: JSON.parse(fusionBytes.toString("utf-8")) as FusionJson,
    rates: JSON.parse(ratesBytes.toString("utf-8")) as Record<string, number>,
    dataVersion: shareDataVersion(fusionBytes, ratesBytes),
  };
}

/** Only the version (vitest.config.ts's define). */
export function readShareDataVersion(root: string): string {
  return shareDataVersion(readFileSync(resolve(root, SHARE_DATA_FILES.fusion)), readFileSync(resolve(root, SHARE_DATA_FILES.rates)));
}

/** dist/share-meta.json's text: src/share/meta.ts's table (internal id → [display id, name, rarity, slug]) for this data. */
export function shareMetaJson(fusion: Pick<FusionJson, "shards">, dataVersion: string): string {
  return JSON.stringify(buildShareMeta(fusion, dataVersion));
}
