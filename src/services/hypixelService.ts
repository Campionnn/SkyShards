/**
 * The SkyShards backend (proxied as /api by the Vite dev server). The Hypixel import (features/import/huntingImport.ts)
 * fetches `/skyshards/hunting-stats/{username}` from it; the old `/skyshards/profile/{username}` stays on the server
 * for old clients (import v2, IMP-01) and is no longer called from the site.
 */
export const SKYSHARDS_API_BASE: string = import.meta.env.DEV ? "/api" : import.meta.env.VITE_API_TARGET || "https://api.skyshards.com";
