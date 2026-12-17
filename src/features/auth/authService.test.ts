import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SKYSHARDS_API_BASE } from "../../services/hypixelService";
import { loadAuthToken, saveAuthToken } from "../../utilities";
import {
  ApiError,
  apiFetch,
  authSnapshot,
  clearToken,
  ensureAuthLoaded,
  fetchMe,
  getToken,
  loginUrl,
  parseAuthHash,
  parseAuthUser,
  readApiError,
  safeReturnPath,
  setToken,
  startLogin,
  subscribeAuth,
} from "./authService";

/** In-memory `localStorage` (the vitest environment is `node`). */
class FakeStorage {
  private items = new Map<string, string>();
  getItem = (key: string): string | null => this.items.get(key) ?? null;
  setItem = (key: string, value: string): void => void this.items.set(key, String(value));
  removeItem = (key: string): void => void this.items.delete(key);
  clear = (): void => this.items.clear();
}

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
const KE5O = { id: "190000000000000001", username: "ke5o", global_name: "Ke5o", avatar: null };

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("localStorage", new FakeStorage());
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  clearToken(); // the store is module state: start logged out, nothing started
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Resolves once /auth/me has been answered (fetchMe is a promise chain over the response body). */
const settle = () =>
  vi.waitFor(() => {
    if (authSnapshot().loading) throw new Error("still loading");
  });

describe("safeReturnPath", () => {
  it("keeps same-site absolute paths", () => {
    for (const path of ["/", "/shards/ghost", "/shards/ghost?section=rate#report", "/calculator?c=1&x=%2F%2Fa"]) expect(safeReturnPath(path)).toBe(path);
  });

  it("refuses anything that could leave the site (open redirects)", () => {
    for (const path of [
      null,
      undefined,
      "",
      "shards/ghost",
      "https://evil.com",
      "//evil.com",
      "//evil.com/shards",
      "/\\evil.com",
      "/shards\\..\\..\\evil",
      "\\\\evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "/\r//evil.com",
      "/\u007f/x",
      "javascript:alert(1)",
      `/${"a".repeat(512)}`,
    ]) {
      expect(safeReturnPath(path), JSON.stringify(path)).toBe("/");
    }
    expect(safeReturnPath("//evil.com", "/shards")).toBe("/shards");
  });
});

describe("loginUrl", () => {
  it("asks the API's Discord login with the return path and this origin", () => {
    expect(loginUrl("/shards/ghost?section=rate", "http://localhost:5181")).toBe(
      `${SKYSHARDS_API_BASE}/auth/discord/login?return=%2Fshards%2Fghost%3Fsection%3Drate&origin=http%3A%2F%2Flocalhost%3A5181`,
    );
    expect(loginUrl("/", "https://skyshards.com", "https://api.skyshards.com")).toBe(
      "https://api.skyshards.com/auth/discord/login?return=%2F&origin=https%3A%2F%2Fskyshards.com",
    );
  });

  it("sends an unsafe return path as / and leaves the origin out when there is none", () => {
    expect(loginUrl("//evil.com", null, "")).toBe("/auth/discord/login?return=%2F");
    expect(loginUrl("https://evil.com", null, "")).toBe("/auth/discord/login?return=%2F");
  });
});

describe("parseAuthHash", () => {
  it("reads a token and the return path", () => {
    expect(parseAuthHash(`#token=${TOKEN}&return=%2Fshards%2Fghost`)).toEqual({ kind: "token", token: TOKEN, returnPath: "/shards/ghost" });
    expect(parseAuthHash(`token=${TOKEN}`)).toEqual({ kind: "token", token: TOKEN, returnPath: "/" });
  });

  it("reads every auth_error code the API sends, and keeps an unknown one raw", () => {
    for (const code of ["account_too_new", "banned", "cancelled", "discord_error", "invalid_state", "name_blocked"]) {
      expect(parseAuthHash(`#auth_error=${code}&return=%2Fprofits`)).toEqual({ kind: "error", code, raw: code, returnPath: "/profits" });
    }
    expect(parseAuthHash("#auth_error=teapot")).toEqual({ kind: "error", code: "unknown", raw: "teapot", returnPath: "/" });
  });

  it("an error wins over a token, and the return path is checked", () => {
    expect(parseAuthHash(`#token=${TOKEN}&auth_error=banned&return=//evil.com`)).toEqual({ kind: "error", code: "banned", raw: "banned", returnPath: "/" });
    expect(parseAuthHash(`#token=${TOKEN}&return=https%3A%2F%2Fevil.com`)).toMatchObject({ kind: "token", returnPath: "/" });
  });

  it("is null for anything else", () => {
    for (const hash of ["", "#", "#foo=1", "#token=", "#auth_error="]) expect(parseAuthHash(hash), hash).toBeNull();
  });
});

describe("the token slot", () => {
  it("stores a JWT and refuses anything else", () => {
    setToken(TOKEN);
    expect(getToken()).toBe(TOKEN);
    setToken("not a token");
    expect(getToken()).toBeNull();
    expect(localStorage.getItem("skyshards_auth_token")).toBeNull();
    saveAuthToken(TOKEN);
    clearToken();
    expect(loadAuthToken()).toBeNull();
  });
});

describe("apiFetch", () => {
  it("sends the token and a JSON content type, against the API base", async () => {
    setToken(TOKEN);
    fetchMock.mockResolvedValue(json(201, { ok: true }));
    await apiFetch("/skyshards/rates/reports", { method: "POST", body: "{}" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SKYSHARDS_API_BASE}/skyshards/rates/reports`);
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("sends no token for auth: false or when logged out, and no content type without a body", async () => {
    fetchMock.mockResolvedValue(json(200, {}));
    await apiFetch("/skyshards/rates/summary", {}, { api: "https://api.skyshards.com" });
    setToken(TOKEN);
    await apiFetch("/skyshards/rates/summary", {}, { auth: false });
    for (const [url, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(new Headers(init.headers).has("Authorization")).toBe(false);
      expect(new Headers(init.headers).has("Content-Type")).toBe(false);
      expect(url.endsWith("/skyshards/rates/summary")).toBe(true);
    }
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe("https://api.skyshards.com/skyshards/rates/summary");
  });

  it("drops the token on a 401 (login expired) and throws", async () => {
    setToken(TOKEN);
    fetchMock.mockResolvedValue(json(401, { detail: "Invalid or expired login" }, { "WWW-Authenticate": "Bearer" }));
    const error = await apiFetch("/skyshards/rates/reports/mine").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: null, message: "Invalid or expired login" });
    expect(getToken()).toBeNull();
    expect(authSnapshot()).toEqual({ user: null, loading: false, banned: false });
  });

  it("a 401 without a token changes nothing", async () => {
    fetchMock.mockResolvedValue(json(401, { detail: "Login required" }));
    await expect(apiFetch("/skyshards/rates/reports/mine")).rejects.toMatchObject({ status: 401, message: "Login required" });
    expect(getToken()).toBeNull();
  });

  it("marks the account banned on a 403 and keeps the token (so the player can log out)", async () => {
    setToken(TOKEN);
    fetchMock.mockResolvedValue(json(403, { detail: "This account is banned from the leaderboard" }));
    await expect(apiFetch("/skyshards/rates/reports", { method: "POST", body: "{}" })).rejects.toMatchObject({ status: 403 });
    expect(getToken()).toBe(TOKEN);
    expect(authSnapshot().banned).toBe(true);
  });

  it("a network error is status 0 and keeps the token", async () => {
    setToken(TOKEN);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await apiFetch("/auth/me").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: null, retryAfter: null });
    expect((error as ApiError).message).toContain("Failed to fetch");
    expect(getToken()).toBe(TOKEN);
  });
});

describe("readApiError", () => {
  it("reads the rate routes' {detail: {code, message, retryAfter}} and the wait", async () => {
    const body = { detail: { code: "daily_limit", message: "You've sent 20 reports in the last 24 hours.", retryAfter: 18000 } };
    expect(await readApiError(json(429, body))).toMatchObject({ status: 429, code: "daily_limit", retryAfter: 18000, errors: [] });
    // the header wins when the page can read it (same origin through the Vite proxy)
    expect(await readApiError(json(429, body, { "Retry-After": "60" }))).toMatchObject({ retryAfter: 60 });
    expect(await readApiError(json(429, { detail: "Too many", retryAfter: 5 }))).toMatchObject({ code: null, retryAfter: 5 });
  });

  it("reads 422 problems: the API's errors list and FastAPI's own", async () => {
    const invalid = await readApiError(json(422, { detail: { code: "invalid", message: "The report is not valid.", errors: ["`minutes` …", "`stats.x` …"] } }));
    expect(invalid).toMatchObject({ code: "invalid", message: "The report is not valid.", errors: ["`minutes` …", "`stats.x` …"], retryAfter: null });
    const fastapi = await readApiError(json(422, { detail: [{ msg: "Input should be greater than 0" }] }));
    expect(fastapi).toMatchObject({ code: null, message: "Input should be greater than 0", errors: ["Input should be greater than 0"] });
  });

  it("falls back to the status for a body that isn't JSON", async () => {
    const error = await readApiError(new Response("<html>502 Bad Gateway</html>", { status: 502 }));
    expect(error).toMatchObject({ status: 502, code: null, message: "HTTP 502", errors: [] });
  });
});

describe("the shared auth state", () => {
  it("asks /auth/me once per load and shares the user", async () => {
    setToken(TOKEN);
    fetchMock.mockResolvedValue(json(200, KE5O));
    const seen: boolean[] = [];
    const unsubscribe = subscribeAuth(() => seen.push(authSnapshot().loading));
    ensureAuthLoaded();
    ensureAuthLoaded();
    expect(authSnapshot()).toEqual({ user: null, loading: true, banned: false });
    await settle();
    expect(authSnapshot()).toEqual({ user: KE5O, loading: false, banned: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(`${SKYSHARDS_API_BASE}/auth/me`);
    expect(seen).toEqual([true, false]);
    unsubscribe();
  });

  it("does nothing without a token", () => {
    ensureAuthLoaded();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(authSnapshot()).toEqual({ user: null, loading: false, banned: false });
  });

  it("banned: /auth/me answers 403", async () => {
    setToken(TOKEN);
    fetchMock.mockResolvedValue(json(403, { detail: "This account is banned from the leaderboard" }));
    ensureAuthLoaded();
    await settle();
    expect(authSnapshot()).toEqual({ user: null, loading: false, banned: true });
    expect(getToken()).toBe(TOKEN);
  });

  it("an expired token is dropped; a network error keeps it for the next load", async () => {
    setToken(TOKEN);
    fetchMock.mockResolvedValue(json(401, { detail: "Invalid or expired login" }));
    ensureAuthLoaded();
    await settle();
    expect(getToken()).toBeNull();
    expect(authSnapshot()).toEqual({ user: null, loading: false, banned: false });

    setToken(TOKEN);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    ensureAuthLoaded();
    await settle();
    expect(getToken()).toBe(TOKEN);
    expect(authSnapshot()).toEqual({ user: null, loading: false, banned: false });
  });

  it("a login with hooks mounted loads the new user; a logout clears it", async () => {
    fetchMock.mockResolvedValue(json(200, KE5O));
    const unsubscribe = subscribeAuth(() => {});
    setToken(TOKEN);
    await settle();
    expect(authSnapshot().user).toEqual(KE5O);
    clearToken();
    expect(authSnapshot()).toEqual({ user: null, loading: false, banned: false });
    expect(getToken()).toBeNull();
    unsubscribe();
  });

  it("starts as loading when a token is stored, before the first ask (no logged-out flash)", async () => {
    vi.resetModules();
    localStorage.setItem("skyshards_auth_token", TOKEN);
    const fresh = await import("./authService");
    expect(fresh.authSnapshot()).toEqual({ user: null, loading: true, banned: false });
    localStorage.removeItem("skyshards_auth_token");
    vi.resetModules();
    const empty = await import("./authService");
    expect(empty.authSnapshot()).toEqual({ user: null, loading: false, banned: false });
  });
});

describe("other tabs (and their Reset Everything)", () => {
  /** A fresh store in a page whose `window` is only an event target, so the store can listen for other tabs' writes. */
  const freshStore = async () => {
    vi.resetModules();
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const auth = await import("./authService");
    const otherTab = (key: string | null) => target.dispatchEvent(Object.assign(new Event("storage"), { key }));
    const settled = () =>
      vi.waitFor(() => {
        if (auth.authSnapshot().loading) throw new Error("still loading");
      });
    return { auth, otherTab, settled };
  };
  const AMY = { id: "190000000000000002", username: "hunter_amy", global_name: "Amy", avatar: null };
  const AMY_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIyIn0.YW15";

  it("another tab's Reset Everything (storage cleared) logs this tab out", async () => {
    localStorage.setItem("skyshards_auth_token", TOKEN);
    fetchMock.mockResolvedValue(json(200, KE5O));
    const { auth, otherTab, settled } = await freshStore();
    const unsubscribe = auth.subscribeAuth(() => {});
    auth.ensureAuthLoaded();
    await settled();
    expect(auth.authSnapshot().user).toEqual(KE5O);

    localStorage.clear();
    otherTab(null);
    expect(auth.authSnapshot()).toEqual({ user: null, loading: false, banned: false });
    expect(fetchMock).toHaveBeenCalledTimes(1); // nothing to ask without a token
    unsubscribe();
  });

  it("another tab's login loads that user here; writes that leave the token alone change nothing", async () => {
    fetchMock.mockResolvedValue(json(200, KE5O));
    const { auth, otherTab, settled } = await freshStore();
    const unsubscribe = auth.subscribeAuth(() => {});
    auth.ensureAuthLoaded();
    expect(auth.authSnapshot().user).toBeNull();

    localStorage.setItem("skyshards_auth_token", AMY_TOKEN);
    fetchMock.mockResolvedValue(json(200, AMY));
    otherTab("skyshards_auth_token");
    await settled();
    expect(auth.authSnapshot().user).toEqual(AMY);
    const before = auth.authSnapshot();
    localStorage.setItem("inventory", "{}");
    otherTab("inventory");
    expect(auth.authSnapshot()).toBe(before);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("an /auth/me answer for a token logged out meanwhile is dropped", async () => {
    localStorage.setItem("skyshards_auth_token", TOKEN);
    let answer: (r: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    const { auth, otherTab } = await freshStore();
    auth.ensureAuthLoaded();
    expect(auth.authSnapshot().loading).toBe(true);
    localStorage.clear();
    otherTab(null);
    answer(json(200, KE5O));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(auth.authSnapshot()).toEqual({ user: null, loading: false, banned: false });
  });
});

describe("fetchMe and parseAuthUser", () => {
  it("accepts the API's user and rejects anything else", async () => {
    expect(parseAuthUser({ ...KE5O, extra: 1 })).toEqual(KE5O);
    expect(parseAuthUser({ id: "1", username: "a" })).toEqual({ id: "1", username: "a", global_name: null, avatar: null });
    for (const bad of [null, [], { id: 1, username: "a" }, { id: "", username: "a" }, { id: "1" }]) expect(parseAuthUser(bad)).toBeNull();
    setToken(TOKEN);
    fetchMock.mockResolvedValue(json(200, { nope: true }));
    await expect(fetchMe()).rejects.toBeInstanceOf(ApiError);
  });
});

describe("startLogin", () => {
  it("leaves for the API's login with this origin and a safe return path", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { origin: "http://localhost:5181", assign } });
    startLogin("//evil.com");
    startLogin("/shards/ghost");
    expect(assign.mock.calls).toEqual([
      [`${SKYSHARDS_API_BASE}/auth/discord/login?return=%2F&origin=http%3A%2F%2Flocalhost%3A5181`],
      [`${SKYSHARDS_API_BASE}/auth/discord/login?return=%2Fshards%2Fghost&origin=http%3A%2F%2Flocalhost%3A5181`],
    ]);
  });
});
