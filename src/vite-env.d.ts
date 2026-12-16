/// <reference types="vite/client" />

/**
 * The data version share codes carry: the first 6 hex of sha256(fusion-data.json + "\n" + rates.json), lowercase.
 * Defined by vite.config.ts (dev and build) and vitest.config.ts from src/seo/shareBuild.ts. Not defined in the Pages
 * Functions, which read it from dist/share-meta.json.
 */
declare const __SHARE_DATA_VERSION__: string;
