/**
 * Discord login for SkyShards (D16 "Report my rate", research/rate-reports/contract.md §4): SkyShards-API's login as
 * Greenhouse's leaderboard uses it, one account and one ban list for both sites (owner Q1). Port of Greenhouse's
 * src/services/authService.ts: the API's 30-day JWT lives in localStorage (`skyshards_auth_token`, through
 * utilities/localStorage.ts); logout is client-side. A small store shares the signed-in user between every `useAuth()`
 * and asks `/auth/me` once per page load.
 *
 * Login is a full-page redirect: `${SKYSHARDS_API_BASE}/auth/discord/login?return=<path>&origin=<this origin>` → Discord →
 * the API's callback → `<origin>/auth/callback#token=…&return=…` (or `#auth_error=<code>&return=…`). The API sends the
 * browser back only to an origin its allow-list matches (skyshards.com, www., dev., skyshards-dev Pages, localhost),
 * else to Greenhouse. In dev SKYSHARDS_API_BASE is "/api" (the Vite proxy), so the login leaves through the proxy too.
 *
 * No wording here: error codes and statuses are keys; the approved dialog mockup owns the sentences.
 */
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { clearAuthToken, loadAuthToken, saveAuthToken } from "../../utilities";
import { retryAfterSeconds } from "../import/huntingImport";

/** GET /auth/me: the logged-in Discord user. */
export interface AuthUser {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

// ─── Token ───

export const getToken = (): string | null => loadAuthToken();

/** Keep the token from the login callback and load its user for every mounted useAuth(). */
export const setToken = (token: string): void => {
  saveAuthToken(token);
  reset();
  // Mounted useAuth() hooks won't call ensureAuthLoaded again; fetch the new user for them.
  if (listeners.size) ensureAuthLoaded();
};

/** Log out (client-side: the JWT simply isn't sent any more). */
export const clearToken = (): void => {
  clearAuthToken();
  reset();
};

// ─── Login URL and callback ───

/**
 * A relative in-app path only, else `fallback`: no absolute or protocol-relative URL (`//evil.com`, `/\evil.com`), no
 * backslash or control character anywhere (browsers drop tabs and newlines, so `/\t/evil.com` would become
 * `//evil.com`), at most 512 characters. The API applies the same rule to `return`.
 */
export const safeReturnPath = (path: string | null | undefined, fallback = "/"): string => {
  if (!path || path.length > 512 || !path.startsWith("/") || path.startsWith("//")) return fallback;
  for (const char of path) if (char === "\\" || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) return fallback;
  return path;
};

/**
 * The API's Discord login URL. `origin` tells the API which site to send the browser back to; the API checks it
 * against its allow-list (anything else falls back to Greenhouse).
 */
export const loginUrl = (
  returnPath: string,
  origin: string | null = typeof window !== "undefined" ? window.location.origin : null,
  api: string = SKYSHARDS_API_BASE,
): string => {
  const params = `return=${encodeURIComponent(safeReturnPath(returnPath))}${origin ? `&origin=${encodeURIComponent(origin)}` : ""}`;
  return `${api}/auth/discord/login?${params}`;
};

/** The API's `auth_error` codes (SkyShards-API leaderboard/auth.py discord_callback); anything else is "unknown". */
export const AUTH_ERROR_CODES = ["account_too_new", "banned", "cancelled", "discord_error", "invalid_state", "name_blocked"] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number] | "unknown";

const KNOWN_AUTH_ERRORS: ReadonlySet<string> = new Set(AUTH_ERROR_CODES);

export type AuthHash =
  | { kind: "token"; token: string; returnPath: string }
  /** `raw` = the code as the API sent it (kept for an unknown code). */
  | { kind: "error"; code: AuthErrorCode; raw: string; returnPath: string }
  | null;

/** Read `#token=…&return=…` or `#auth_error=…&return=…` from the callback URL's fragment (an error wins). */
export const parseAuthHash = (hash: string): AuthHash => {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const returnPath = safeReturnPath(params.get("return"));
  const error = params.get("auth_error");
  if (error) return { kind: "error", code: KNOWN_AUTH_ERRORS.has(error) ? (error as AuthErrorCode) : "unknown", raw: error, returnPath };
  const token = params.get("token");
  if (token) return { kind: "token", token, returnPath };
  return null;
};

// ─── Requests ───

/**
 * An answer other than 2xx. `status` 0 = the server couldn't be reached. `code` is the API's own
 * (`{"detail": {"code"}}`: invalid, not_reportable, shard_cooldown, daily_limit, ip_limit, not_found, unavailable),
 * null for the plain answers (require_user's 401 "Login required" and 403 banned, a 413, nginx). `message` is the API's
 * English sentence, for logs; the UI maps status + code to the mockup's words.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  /** Every problem of a 422 (`detail.errors`, or FastAPI's `[{msg}]`). */
  readonly errors: string[];
  /** 429 only: seconds until the server accepts again (Retry-After, else the body's `retryAfter`). */
  readonly retryAfter: number | null;
  constructor(status: number, message: string, options: { code?: string | null; errors?: string[]; retryAfter?: number | null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = options.code ?? null;
    this.errors = options.errors ?? [];
    this.retryAfter = options.retryAfter ?? null;
  }
}

/** An ApiError from a failed response: `{detail: string}`, `{detail: {code, message, retryAfter?, errors?}}` or `{detail: [{msg}]}`. */
export const readApiError = async (response: Response): Promise<ApiError> => {
  const body: unknown = await response.json().catch(() => null);
  const detail = isRecord(body) ? body.detail : undefined;
  let message = "";
  let code: string | null = null;
  let errors: string[] = [];
  let bodyRetry: unknown = isRecord(body) ? body.retryAfter : undefined;
  if (typeof detail === "string") message = detail;
  else if (isRecord(detail)) {
    if (typeof detail.code === "string") code = detail.code;
    if (typeof detail.message === "string") message = detail.message;
    if (Array.isArray(detail.errors)) errors = detail.errors.map(String);
    if (detail.retryAfter !== undefined) bodyRetry = detail.retryAfter;
  } else if (Array.isArray(detail)) errors = detail.map((d: unknown) => String(isRecord(d) && d.msg !== undefined ? d.msg : d));
  if (!message) message = errors[0] ?? `HTTP ${response.status}`;
  const retryAfter = response.status === 429 ? retryAfterSeconds(response.headers.get("Retry-After"), bodyRetry) : null;
  return new ApiError(response.status, message, { code, errors, retryAfter });
};

export interface ApiFetchOptions {
  /** Send the login token when there is one (default true). */
  auth?: boolean;
  /** API origin; default SKYSHARDS_API_BASE ("/api" in dev through the Vite proxy, else https://api.skyshards.com). */
  api?: string;
}

/**
 * fetch against SkyShards-API with the login token. A 401 on a request that carried a token drops it (logged out
 * locally); a 403 on one marks the account banned (the only 403 a user route answers). Both still throw.
 */
export const apiFetch = async (path: string, init: RequestInit = {}, { auth = true, api = SKYSHARDS_API_BASE }: ApiFetchOptions = {}): Promise<Response> => {
  const headers = new Headers(init.headers);
  const token = auth ? getToken() : null;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body !== undefined && init.body !== null && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${api}${path}`, { ...init, headers });
  } catch (error) {
    throw new ApiError(0, `Could not reach the SkyShards server${error instanceof Error && error.message ? ` (${error.message})` : ""}.`);
  }
  if (!response.ok) {
    if (token && response.status === 401) clearToken();
    else if (token && response.status === 403) markBanned();
    throw await readApiError(response);
  }
  return response;
};

/** A users row as /auth/me sends it, or null. */
export const parseAuthUser = (body: unknown): AuthUser | null => {
  if (!isRecord(body) || typeof body.id !== "string" || !body.id || typeof body.username !== "string") return null;
  return {
    id: body.id,
    username: body.username,
    global_name: typeof body.global_name === "string" ? body.global_name : null,
    avatar: typeof body.avatar === "string" ? body.avatar : null,
  };
};

export const fetchMe = async (): Promise<AuthUser> => {
  const response = await apiFetch("/auth/me");
  const user = parseAuthUser(await response.json().catch(() => null));
  if (!user) throw new ApiError(response.status, "Unexpected answer from /auth/me.");
  return user;
};

// ─── Shared auth state ───

export interface AuthState {
  user: AuthUser | null;
  /** True while /auth/me is asked, and before the first ask when a token is stored (no "logged out" flash). */
  loading: boolean;
  /** The API said this account is banned (403): it can't send reports. */
  banned: boolean;
}

const LOGGED_OUT: AuthState = { user: null, loading: false, banned: false };

let state: AuthState | null = null;
let started = false;
/** Moved on by every reset: an /auth/me answer for an older token is dropped. */
let generation = 0;
/** The token the state was built for (undefined until the store is first read). */
let seenToken: string | null | undefined;
let listening = false;
const listeners = new Set<() => void>();

const emit = (next: AuthState): void => {
  state = next;
  for (const listener of listeners) listener();
};

function reset(): void {
  started = false;
  generation += 1;
  seenToken = getToken();
  emit(LOGGED_OUT);
}

/**
 * Another tab logged in or out, or cleared storage (its Reset Everything; this tab's own reloads the page): when the
 * stored token isn't the one the state was built for, start over and load the new user for mounted hooks. The token
 * itself is compared, so the storage key stays in utilities/localStorage.ts.
 */
const onStorage = (): void => {
  if (state === null || getToken() === seenToken) return;
  reset();
  if (listeners.size) ensureAuthLoaded();
};

const listenToOtherTabs = (): void => {
  if (listening || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  listening = true;
  window.addEventListener("storage", onStorage);
};

/** A user route answered 403: keep whoever is shown (so they can log out), mark the account banned. */
function markBanned(): void {
  emit({ user: authSnapshot().user, loading: false, banned: true });
}

export const subscribeAuth = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The current state (stable between changes, for useSyncExternalStore). */
export const authSnapshot = (): AuthState => {
  if (state === null) {
    listenToOtherTabs();
    seenToken = getToken();
    state = { user: null, loading: !started && seenToken !== null, banned: false };
  }
  return state;
};

/** Ask /auth/me once per page load (again after a login or logout). Never throws. */
export const ensureAuthLoaded = (): void => {
  if (started) return;
  started = true;
  listenToOtherTabs();
  seenToken = getToken();
  if (!seenToken) {
    emit(LOGGED_OUT);
    return;
  }
  const asked = generation;
  emit({ user: null, loading: true, banned: false });
  fetchMe()
    .then((user) => {
      if (asked === generation) emit({ user, loading: false, banned: false });
    })
    .catch((error: unknown) => {
      // A 401 already dropped the token in apiFetch (a reset: the generation moved on); a network error keeps it (try
      // again next load); a logout or another tab's login meanwhile makes this answer stale.
      if (asked !== generation) return;
      const status = error instanceof ApiError ? error.status : 0;
      emit({ user: null, loading: false, banned: status === 403 });
    });
};

/** Leave for Discord (full-page redirect); the API sends the browser back to /auth/callback. */
export const startLogin = (returnPath: string): void => {
  window.location.assign(loginUrl(returnPath));
};
