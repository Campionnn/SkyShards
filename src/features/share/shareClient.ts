// The site's calls to the SkyShards API's share endpoints (docs/revamp/share-links.md §2, §4, §6; the API's contract in
// SkyShards-API docs/skyshards-share.md). D12: the link is https://skyshards.com/c/<code> and opening it needs no API; the
// API only stores a link longer than 1,900 characters (Discord previews nothing past 2,048) and answers /s/<id>.
//
// Every call is total: it never throws or rejects, it answers a typed result, so the Share popover and the shared view
// branch on data. `fetch` is injected (deps) so the tests need no network. Bodies go as text/plain JSON: the API parses
// any Content-Type as JSON, and a text/plain POST is a CORS "simple request" (no preflight round trip before the copy).

import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { needsStoredLink, SHARE_MAX_CODE_LENGTH, SHARE_SITE_URL, shareCodeUrl } from "../../share/codec";

/** /s/<id>: 10 base62 characters (the API's ids; the Pages Function checks the same pattern, functions/_lib/sharePage.ts). */
export const SHARE_ID_PATTERN = /^[0-9A-Za-z]{10}$/;
/** /c/<code>: a format character and base64url, no padding (the codec bounds the length). */
export const SHARE_CODE_PATTERN = /^[0-9A-Za-z_-]+$/;
/** The API takes codes up to this many characters (16 KiB bodies); a longer one isn't sent. */
export const SHARE_API_MAX_CODE = 16_000;

/** Budgets (ms): storing a long link (the popover shows "Making a short link…" meanwhile), reading a stored one, prepare. */
export const CREATE_TIMEOUT_MS = 6_000;
export const LOAD_TIMEOUT_MS = 5_000;
export const PREPARE_TIMEOUT_MS = 6_000;
/** A 429 without a usable retryAfter: wait this long (s). The API's create limit is 10 / min per IP. */
const DEFAULT_RETRY_AFTER = 60;

export interface ShareClientDeps {
  /** Default: the global fetch. */
  fetch?: typeof fetch;
  /** API origin; default SKYSHARDS_API_BASE ("/api" in dev through the Vite proxy, else https://api.skyshards.com). */
  api?: string;
  /** The origin links point to; default https://skyshards.com (what Discord previews). */
  site?: string;
  /** Overrides the call's budget (tests). */
  timeoutMs?: number;
  /** Aborts the call (the popover closed); an aborted call answers like a failed one, for a caller that no longer listens. */
  signal?: AbortSignal;
}

export type ShareLinkError =
  /** 429: too many links from this address; `retryAfter` in seconds. */
  | { kind: "rate-limited"; retryAfter: number }
  /** The API didn't answer usefully (network, timeout, 5xx, 503 with its own retryAfter, a body that doesn't fit). */
  | { kind: "unavailable"; retryAfter?: number }
  /** The API (or this client) refused the code: `reason` = the API's word (`syntax`, `newer`, `corrupt`…), or `too-long` / `malformed` here. */
  | { kind: "invalid"; reason: string };

export type ShareLinkResult =
  | { ok: true; kind: "c"; url: string }
  /** A stored link: `deleteToken` is null unless this creator stored this code (the API's dedupe answers the same id). */
  | { ok: true; kind: "s"; url: string; id: string; deleteToken: string | null }
  | { ok: false; error: ShareLinkError };

export type StoredShareResult = { ok: true; id: string; code: string; createdAt: string | null } | { ok: false; kind: "not-found" | "unavailable" };

const apiOf = (deps: ShareClientDeps): string => (deps.api ?? SKYSHARDS_API_BASE).replace(/\/+$/, "");
const siteOf = (deps: ShareClientDeps): string => (deps.site ?? SHARE_SITE_URL).replace(/\/+$/, "");

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

interface Answer {
  status: number;
  body: unknown;
  retryAfterHeader: string | null;
}

/**
 * One request within `timeoutMs`, the body read as JSON (null when it isn't): null on a network error, an abort or the
 * budget running out. The budget covers the body too (a stalled body can't hold the popover), and it is raced, not only
 * signalled, so a fetch that ignores its signal still can't hang the caller.
 */
const call = async (deps: ShareClientDeps, url: string, init: RequestInit, timeoutMs: number): Promise<Answer | null> => {
  const controller = new AbortController();
  const outer = deps.signal;
  const abort = () => controller.abort();
  if (outer?.aborted) return null;
  outer?.addEventListener("abort", abort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, timeoutMs);
  });
  const aborted = new Promise<null>((resolve) => controller.signal.addEventListener("abort", () => resolve(null)));
  const doFetch = deps.fetch ?? ((input: RequestInfo | URL, options?: RequestInit) => globalThis.fetch(input, options));
  const attempt = (async (): Promise<Answer | null> => {
    const response = await doFetch(url, { ...init, credentials: "omit", signal: controller.signal });
    const text = await response.text().catch(() => "");
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: response.status, body, retryAfterHeader: response.headers.get("Retry-After") };
  })().catch(() => null);
  try {
    return await Promise.race([attempt, expired, aborted]);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", abort);
  }
};

/** A JSON body sent as text/plain (no CORS preflight; the API parses it as JSON whatever the Content-Type). */
const postJson = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify(body) });

/** Seconds to wait: the body's `retryAfter` (the API puts it there: nginx doesn't expose Retry-After to pages), else the header. */
const retryAfterOf = (answer: Answer): number | undefined => {
  const fromBody = isRecord(answer.body) ? answer.body.retryAfter : undefined;
  const value = typeof fromBody === "number" ? fromBody : typeof fromBody === "string" ? Number(fromBody) : Number(answer.retryAfterHeader ?? NaN);
  return Number.isFinite(value) && value >= 0 ? Math.ceil(value) : undefined;
};

/** The API's refusal reason: a short word, never free text from the wire in the UI. */
const reasonOf = (body: unknown): string => {
  const reason = isRecord(body) ? body.reason : undefined;
  return typeof reason === "string" && /^[a-z][a-z0-9-]{0,31}$/i.test(reason) ? reason : "invalid";
};

/** The code of an https://…/c/<code> URL the API answered, or null. */
const codeOfUrl = (url: unknown): string | null => {
  if (typeof url !== "string") return null;
  const match = url.match(/^https?:\/\/[^/\s]+\/c\/([0-9A-Za-z_-]+)$/);
  return match ? match[1] : null;
};

/** True when the code can be what a link carries (shape only; the codec decides what it says). */
export const isShareCode = (code: unknown): code is string => typeof code === "string" && code.length <= SHARE_MAX_CODE_LENGTH && SHARE_CODE_PATTERN.test(code);

export const isShareId = (id: unknown): id is string => typeof id === "string" && SHARE_ID_PATTERN.test(id);

/**
 * The link to post for a code. A /c/ link of ≤ 1,900 characters is answered at once, with no request (D12: nothing is
 * stored for it). A longer one is stored by the API (`POST /skyshards/share`, ~6 s) and answered as /s/<id>. Never throws.
 * The URL is built on `deps.site` from what the API answered (id or code), so a link always points where the page expects.
 */
export const makeShareLink = async (code: string, deps: ShareClientDeps = {}): Promise<ShareLinkResult> => {
  const site = siteOf(deps);
  if (!isShareCode(code)) return { ok: false, error: { kind: "invalid", reason: "malformed" } };
  // Measured on the production URL: the API decides with the same rule, whatever origin this page runs on.
  if (!needsStoredLink(code)) return { ok: true, kind: "c", url: shareCodeUrl(code, site) };
  if (code.length > SHARE_API_MAX_CODE) return { ok: false, error: { kind: "invalid", reason: "too-long" } };

  const answer = await call(deps, `${apiOf(deps)}/skyshards/share`, postJson({ code }), deps.timeoutMs ?? CREATE_TIMEOUT_MS);
  if (!answer) return { ok: false, error: { kind: "unavailable" } };
  const { status, body } = answer;
  if (status === 429) return { ok: false, error: { kind: "rate-limited", retryAfter: retryAfterOf(answer) ?? DEFAULT_RETRY_AFTER } };
  if (status === 400) return { ok: false, error: { kind: "invalid", reason: reasonOf(body) } };
  if (status === 413) return { ok: false, error: { kind: "invalid", reason: "too-long" } };
  if ((status === 200 || status === 201) && isRecord(body)) {
    if (body.stored === true && isShareId(body.id)) {
      const deleteToken = typeof body.deleteToken === "string" && body.deleteToken !== "" ? body.deleteToken : null;
      return { ok: true, kind: "s", url: `${site}/s/${body.id}`, id: body.id, deleteToken };
    }
    // The renderer may answer a canonical, shorter code that fits a /c/ link after all.
    const canonical = body.stored === false ? codeOfUrl(body.url) : null;
    if (canonical) return { ok: true, kind: "c", url: shareCodeUrl(canonical, site) };
  }
  const retryAfter = status === 503 ? retryAfterOf(answer) : undefined;
  return { ok: false, error: retryAfter === undefined ? { kind: "unavailable" } : { kind: "unavailable", retryAfter } };
};

/**
 * Asks the API to draw the share's card images now (`POST /skyshards/share/prepare`), so Discord finds them ready when the
 * link is pasted. Fire and forget: never throws, never rejects, answers nothing. Only for what has images: a stored id, or
 * a code whose /c/ link fits Discord's preview (a longer code is stored first, and that POST already starts the renders).
 */
export const prepareShareImage = async (share: { code: string } | { id: string }, deps: ShareClientDeps = {}): Promise<void> => {
  try {
    if ("id" in share ? !isShareId(share.id) : !isShareCode(share.code) || needsStoredLink(share.code)) return;
    await call(
      deps,
      `${apiOf(deps)}/skyshards/share/prepare`,
      postJson("id" in share ? { id: share.id } : { code: share.code }),
      deps.timeoutMs ?? PREPARE_TIMEOUT_MS,
    );
  } catch {
    // Nothing to tell anyone: without the prepare, the image is drawn when Discord first asks.
  }
};

/**
 * The code of a stored link (`GET /skyshards/share/{id}.json`, ~5 s), for /s/<id> when the page has no inline copy from
 * the Function. An id that isn't 10 base62 characters is "not-found" without a request; a 404 is "not-found"; anything
 * else that fails (network, timeout, 5xx, a body without a code) is "unavailable". Never throws.
 */
export const loadStoredShare = async (id: string, deps: ShareClientDeps = {}): Promise<StoredShareResult> => {
  if (!isShareId(id)) return { ok: false, kind: "not-found" };
  const answer = await call(deps, `${apiOf(deps)}/skyshards/share/${id}.json`, { method: "GET" }, deps.timeoutMs ?? LOAD_TIMEOUT_MS);
  if (!answer) return { ok: false, kind: "unavailable" };
  if (answer.status === 404 || answer.status === 410) return { ok: false, kind: "not-found" };
  const body = answer.body;
  if (answer.status !== 200 || !isRecord(body) || (body.id !== undefined && body.id !== id) || !isShareCode(body.code))
    return { ok: false, kind: "unavailable" };
  return { ok: true, id, code: body.code, createdAt: typeof body.createdAt === "string" ? body.createdAt : null };
};
