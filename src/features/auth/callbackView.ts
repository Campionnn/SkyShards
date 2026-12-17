/**
 * What /auth/callback shows (D16, approved mockup research/rate-reports/mockup/NOTES.md "/auth/callback"; Greenhouse's
 * AuthCallbackPage in SkyShards' words): "Logging you in…" while the token from the fragment is stored, an error card per
 * `auth_error` code ("Try again" only where a new login can help, "Go back" to where the login started), or "Nothing to do
 * here" without a fragment. Pure, so the words and rules are tested without a DOM. AUTH_ERROR_TEXT is also what the
 * report dialog repeats for too new / banned.
 */
import { AUTH_ERROR_CODES, type AuthErrorCode, type AuthHash } from "./authService";

/** The API's auth_error codes in SkyShards' words (owner-approved, 2026-12-16). */
export const AUTH_ERROR_TEXT: Readonly<Record<Exclude<AuthErrorCode, "unknown">, string>> = {
  account_too_new: "Your Discord account must be at least 30 days old to report rates.",
  cancelled: "Discord login was cancelled.",
  discord_error: "Discord login failed. Try again.",
  invalid_state: "The login link expired. Try again.",
  name_blocked: "Your Discord name contains a word that isn't allowed on SkyShards.",
  banned: "This Discord account can't send reports.",
};

export const CALLBACK_TEXT = {
  loggingIn: "Logging you in…",
  failedTitle: "Login didn't work",
  tryAgain: "Try again",
  goBack: "Go back",
  emptyTitle: "Nothing to do here",
  emptyText: "This page finishes a Discord login. Start one from “Report your rate” on a shard.",
  goHome: "Go to the calculator",
} as const;

/** An unknown code is shown as sent ("Login failed (teapot)."), cut short: it comes from the URL. */
export const authErrorText = (code: AuthErrorCode, raw: string): string => (code === "unknown" ? `Login failed (${raw.slice(0, 40)}).` : AUTH_ERROR_TEXT[code]);

/** A new login can't fix these: the account is too new, banned, or its name is blocked. */
const FINAL: ReadonlySet<AuthErrorCode> = new Set(["account_too_new", "banned", "name_blocked"]);

/** "Try again" shows for every other code (cancelled, a Discord error, an expired link, an unknown code). */
export const canRetryLogin = (code: AuthErrorCode): boolean => !FINAL.has(code);

/**
 * The router state "Go back" hands to the return path after a failed login (no storage): the report dialog's host watches
 * the location, reopens the dialog from its draft and shows the reason for account_too_new / banned / name_blocked.
 */
export interface CallbackBackState {
  rateReportAuthError: AuthErrorCode;
}

const KNOWN: ReadonlySet<string> = new Set([...AUTH_ERROR_CODES, "unknown"]);

/** The failed login's code from a location's state (`useLocation().state`), or null. */
export const authErrorFromState = (state: unknown): AuthErrorCode | null => {
  const code = typeof state === "object" && state !== null ? (state as Partial<CallbackBackState>).rateReportAuthError : undefined;
  return typeof code === "string" && KNOWN.has(code) ? code : null;
};

export type CallbackView =
  /** Store the token, then go back to `returnPath` (replacing this page in the history). */
  | { kind: "login"; token: string; returnPath: string }
  | {
      kind: "error";
      code: AuthErrorCode;
      title: string;
      message: string;
      retry: boolean;
      returnPath: string;
      back: { to: string; label: string; state: CallbackBackState };
    }
  | { kind: "empty"; title: string; message: string; back: { to: string; label: string; state?: undefined } };

/** The page for a parsed fragment (parseAuthHash); null = no fragment. */
export const callbackView = (hash: AuthHash): CallbackView => {
  if (hash?.kind === "token") return { kind: "login", token: hash.token, returnPath: hash.returnPath };
  if (hash?.kind === "error")
    return {
      kind: "error",
      code: hash.code,
      title: CALLBACK_TEXT.failedTitle,
      message: authErrorText(hash.code, hash.raw),
      retry: canRetryLogin(hash.code),
      returnPath: hash.returnPath,
      // Back where the login started, with the reason in the router state: the report dialog reopens there from its draft
      // and repeats too new / banned / a blocked name.
      back: { to: hash.returnPath, label: CALLBACK_TEXT.goBack, state: { rateReportAuthError: hash.code } },
    };
  return { kind: "empty", title: CALLBACK_TEXT.emptyTitle, message: CALLBACK_TEXT.emptyText, back: { to: "/", label: CALLBACK_TEXT.goHome } };
};
