/**
 * Import from Hypixel, v2 (docs/revamp/import-v2.md §3, PLAN P4.5): SkyShards-API reads Hypixel and computes the
 * hunting stats; this module fetches them and makes the answer safe to read. Hypixel identifiers come through as they
 * are (attribute keys, shard internal ids): `mapping.ts` maps them with the site's own data, `fields.ts` validates each
 * value, `preview.ts` turns an answer into the per-field preview. Same shape as Greenhouse's `playerImport.ts`.
 */
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { cleanManual, type ManualSource } from "./manualSources";

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

// ─── Response ───

export interface HuntingProfile {
  profileId: string;
  cuteName: string;
  /** null = normal; "ironman", "island" (Stranded), "bingo", … */
  gameMode: string | null;
  /** Hypixel's active profile. */
  selected: boolean;
  /** Co-op size, when the server says. */
  members?: number;
}

export interface HuntingStatsResponse {
  /** Mojang-corrected. */
  username: string;
  uuid: string;
  /** The profile everything else is about. */
  profileId: string;
  profiles: HuntingProfile[];
  /** Every key optional and untrusted: read through `IMPORT_FIELDS` (fields.ts). */
  stats: Record<string, unknown>;
  /** Hypixel attribute key → raw syphoned count (> 0). null = the server couldn't read them; absent = not sent. */
  attributes?: Record<string, number> | null;
  /** Shard internal id (`SHARD_NEWT`) → whole count (> 0). null = the server couldn't read them; absent = not sent. */
  shards?: Record<string, number> | null;
  /** Where each shard was found: internal id → place ("huntingBox", "inventory", …) → count. */
  shardSources: Record<string, Record<string, number>>;
  /** stat → source label → points ("Hunting Level 42": 42). */
  breakdown: Record<string, Record<string, number>>;
  /** What couldn't be read, with the in-game fix ("Skills API is off: …"). */
  missing: string[];
  /** Sources Hypixel doesn't share; `stats` counts each at its default. */
  manual: ManualSource[];
}

// ─── Errors ───

export class HuntingImportError extends Error {
  /** HTTP status; 0 = the server couldn't be reached, 400 = rejected before asking. */
  readonly status: number;
  /** 429 only: seconds until another import is accepted, when the server said. */
  readonly retryAfter: number | null;
  constructor(status: number, message: string, retryAfter: number | null = null) {
    super(message);
    this.name = "HuntingImportError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** The server's rule: letters, digits and _ (a few legacy names are longer than 16). */
export const USERNAME_RE = /^[A-Za-z0-9_]{1,25}$/;

export const isValidUsername = (name: string): boolean => USERNAME_RE.test(name.trim());

/** Approved wording (no length claim: a few legacy names are longer than 16). */
export const INVALID_USERNAME = "Enter a Minecraft username: letters, digits and _.";
const UNREACHABLE = "Could not reach the SkyShards server. Check your connection.";

/**
 * Seconds to wait after a 429: the `Retry-After` header (seconds, or an HTTP date), else the body's `retryAfter` (the
 * header isn't always readable cross-origin). At least 1; null when neither says.
 */
export const retryAfterSeconds = (header: string | null, bodyValue: unknown, now = Date.now()): number | null => {
  const text = header?.trim() ?? "";
  if (/^\d+$/.test(text)) return Math.max(1, Number(text));
  if (text !== "") {
    const at = Date.parse(text);
    if (Number.isFinite(at)) return Math.max(1, Math.ceil((at - now) / 1000));
  }
  if (typeof bodyValue === "number" && Number.isFinite(bodyValue) && bodyValue >= 0) return Math.max(1, Math.ceil(bodyValue));
  return null;
};

/** Greenhouse's wording, with the wait in seconds when the server gives it. */
export const statusMessage = (status: number, username: string, detail: string | null, retryAfter: number | null = null): string => {
  switch (status) {
    case 0:
      return UNREACHABLE;
    case 400:
      return INVALID_USERNAME;
    case 404:
      if (detail && /no skyblock profiles/i.test(detail)) return `${username} has no SkyBlock profiles.`;
      if (detail && /profile not found/i.test(detail)) return "That profile wasn't found. Import again to see the current profiles.";
      return `Player "${username}" not found.`;
    case 429:
      return retryAfter !== null ? `Too many imports right now. Try again in ${retryAfter} s.` : "Too many imports right now. Wait a minute and try again.";
    case 502:
      return "Hypixel did not answer. Try again in a moment.";
    case 503:
      return "Importing is unavailable right now.";
    default:
      return detail || `Import failed (HTTP ${status}).`;
  }
};

const isAbort = (error: unknown): boolean => typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";

const abortError = () => new DOMException("The import was cancelled.", "AbortError");

// ─── Fetch ───

/**
 * The hunting stats of a player. `profileId` picks a profile; omitted = the one Hypixel marks selected. Throws
 * `HuntingImportError` with a readable message, or an AbortError when `signal` aborts.
 */
export const fetchHuntingStats = async (username: string, profileId?: string, opts: { signal?: AbortSignal } = {}): Promise<HuntingStatsResponse> => {
  const name = username.trim();
  if (!isValidUsername(name)) throw new HuntingImportError(400, INVALID_USERNAME);
  const query = profileId ? `?${new URLSearchParams({ profile: profileId })}` : "";
  const url = `${SKYSHARDS_API_BASE}/skyshards/hunting-stats/${encodeURIComponent(name)}${query}`;
  let response: Response;
  try {
    response = await fetch(url, { signal: opts.signal });
  } catch (error) {
    if (isAbort(error) || opts.signal?.aborted) throw isAbort(error) ? error : abortError();
    throw new HuntingImportError(0, UNREACHABLE);
  }
  const body: unknown = await response.json().catch(() => null);
  if (opts.signal?.aborted) throw abortError();
  if (!response.ok) {
    const detail = isPlainObject(body) && typeof body.detail === "string" ? body.detail : null;
    const retryAfter =
      response.status === 429 ? retryAfterSeconds(response.headers.get("Retry-After"), isPlainObject(body) ? body.retryAfter : undefined) : null;
    throw new HuntingImportError(response.status, statusMessage(response.status, name, detail, retryAfter), retryAfter);
  }
  if (!isPlainObject(body)) throw new HuntingImportError(502, "The server sent an unreadable answer.");
  return normalizeResponse(body, name);
};

// ─── Normalising ───

const MAX_TEXT = 200;

/** Whole, positive counts only (floored); anything else is dropped. */
export const cleanCounts = (raw: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!isPlainObject(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (key !== "" && typeof value === "number" && Number.isFinite(value) && value >= 1) out[key] = Math.floor(value);
  }
  return out;
};

/** stat → label → finite number; anything else is dropped. */
const cleanTable = (raw: unknown): Record<string, Record<string, number>> => {
  const out: Record<string, Record<string, number>> = {};
  if (!isPlainObject(raw)) return out;
  for (const [key, lines] of Object.entries(raw)) {
    if (!isPlainObject(lines)) continue;
    const clean = Object.entries(lines).filter(
      (entry): entry is [string, number] => entry[0] !== "" && entry[0].length <= MAX_TEXT && typeof entry[1] === "number" && Number.isFinite(entry[1]),
    );
    if (clean.length > 0) out[key] = Object.fromEntries(clean);
  }
  return out;
};

const cleanProfile = (raw: unknown): HuntingProfile | null => {
  if (!isPlainObject(raw) || typeof raw.profileId !== "string" || raw.profileId === "") return null;
  const profile: HuntingProfile = {
    profileId: raw.profileId,
    cuteName: typeof raw.cuteName === "string" && raw.cuteName.trim() !== "" ? raw.cuteName.trim() : raw.profileId.slice(0, 8),
    gameMode: typeof raw.gameMode === "string" && raw.gameMode !== "" ? raw.gameMode : null,
    selected: raw.selected === true,
  };
  if (typeof raw.members === "number" && Number.isInteger(raw.members) && raw.members >= 1) profile.members = raw.members;
  return profile;
};

/** null and "not sent" stay distinct: null means the player's API setting hides it, absent means an older server. */
const cleanNullableCounts = (raw: unknown): Record<string, number> | null | undefined =>
  raw === null ? null : isPlainObject(raw) ? cleanCounts(raw) : undefined;

/** Defensive shape fixes: the page must survive a partial or odd answer. */
export const normalizeResponse = (data: Readonly<Record<string, unknown>>, fallbackName = ""): HuntingStatsResponse => {
  const profiles: HuntingProfile[] = [];
  if (Array.isArray(data.profiles)) {
    for (const raw of data.profiles) {
      const profile = cleanProfile(raw);
      if (profile && !profiles.some((p) => p.profileId === profile.profileId)) profiles.push(profile);
    }
  }
  const response: HuntingStatsResponse = {
    username: typeof data.username === "string" && data.username !== "" ? data.username : fallbackName,
    uuid: typeof data.uuid === "string" ? data.uuid : "",
    profileId: typeof data.profileId === "string" ? data.profileId : "",
    profiles,
    stats: isPlainObject(data.stats) ? { ...data.stats } : {},
    shardSources: cleanTable(data.shardSources),
    breakdown: cleanTable(data.breakdown),
    missing: Array.isArray(data.missing) ? data.missing.filter((line): line is string => typeof line === "string" && line.trim() !== "") : [],
    manual: cleanManual(data.manual),
  };
  const attributes = cleanNullableCounts(data.attributes);
  if (attributes !== undefined) response.attributes = attributes;
  const shards = cleanNullableCounts(data.shards);
  if (shards !== undefined) response.shards = shards;
  return response;
};

// ─── Profiles ───

const MODE_LABEL: Record<string, string> = { ironman: "Ironman", island: "Stranded", bingo: "Bingo" };

/** "Banana", "Grapes (Ironman)", "Raspberry (Stranded)". */
export const profileLabel = (profile: Pick<HuntingProfile, "cuteName" | "gameMode">): string =>
  `${profile.cuteName}${profile.gameMode ? ` (${MODE_LABEL[profile.gameMode] ?? profile.gameMode})` : ""}`;

/** The picker's order: Hypixel's active profile first, then the server's order. */
export const profilesInPickerOrder = (profiles: readonly HuntingProfile[]): HuntingProfile[] => [
  ...profiles.filter((p) => p.selected),
  ...profiles.filter((p) => !p.selected),
];

/** The profile the answer is about (its picker entry), if the server listed it. */
export const answeredProfile = (response: Pick<HuntingStatsResponse, "profileId" | "profiles">): HuntingProfile | undefined =>
  response.profiles.find((p) => p.profileId === response.profileId);
