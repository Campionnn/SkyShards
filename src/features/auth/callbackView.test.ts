import { describe, expect, it } from "vitest";
import { parseAuthHash } from "./authService";
import { AUTH_ERROR_TEXT, CALLBACK_TEXT, authErrorFromState, authErrorText, callbackView, canRetryLogin } from "./callbackView";

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";

describe("the callback's words (approved mockup, NOTES.md '/auth/callback')", () => {
  it("every auth_error code in SkyShards' words, and whether Try again shows", () => {
    const table: [string, string, boolean][] = [
      ["account_too_new", "Your Discord account must be at least 30 days old to report rates.", false],
      ["cancelled", "Discord login was cancelled.", true],
      ["discord_error", "Discord login failed. Try again.", true],
      ["invalid_state", "The login link expired. Try again.", true],
      ["name_blocked", "Your Discord name contains a word that isn't allowed on SkyShards.", false],
      ["banned", "This Discord account can't send reports.", false],
    ];
    expect(Object.keys(AUTH_ERROR_TEXT).sort()).toEqual(table.map(([code]) => code).sort());
    for (const [code, text, retry] of table) {
      const view = callbackView(parseAuthHash(`#auth_error=${code}&return=%2Fshards%2Fghost`));
      expect(view, code).toEqual({
        kind: "error",
        code,
        title: "Login didn't work",
        message: text,
        retry,
        returnPath: "/shards/ghost",
        back: { to: "/shards/ghost", label: "Go back", state: { rateReportAuthError: code } },
      });
    }
  });

  it("an unknown code is shown as sent (cut short) and can be retried", () => {
    expect(callbackView(parseAuthHash("#auth_error=teapot"))).toMatchObject({ message: "Login failed (teapot).", retry: true, back: { to: "/" } });
    expect(authErrorText("unknown", "x".repeat(100))).toBe(`Login failed (${"x".repeat(40)}).`);
    expect(canRetryLogin("unknown")).toBe(true);
  });

  it("Go back's router state names the failed login's code for the report dialog (read back with authErrorFromState)", () => {
    const view = callbackView(parseAuthHash("#auth_error=banned&return=%2Fshards%2Fghost"));
    expect(view.kind === "error" && authErrorFromState(view.back.state)).toBe("banned");
    expect(authErrorFromState({ rateReportAuthError: "unknown" })).toBe("unknown");
    for (const state of [null, undefined, "banned", {}, { rateReportAuthError: "teapot" }, { rateReportAuthError: 1 }])
      expect(authErrorFromState(state)).toBeNull();
  });

  it("a token: log in and go back to the (safe) return path", () => {
    expect(callbackView(parseAuthHash(`#token=${TOKEN}&return=%2Fshards%2Fghost%3Fsection%3Drate`))).toEqual({
      kind: "login",
      token: TOKEN,
      returnPath: "/shards/ghost?section=rate",
    });
    expect(callbackView(parseAuthHash(`#token=${TOKEN}&return=%2F%2Fevil.com`))).toMatchObject({ kind: "login", returnPath: "/" });
    expect(callbackView(parseAuthHash("#auth_error=cancelled&return=https%3A%2F%2Fevil.com"))).toMatchObject({ back: { to: "/" } });
  });

  it("no fragment: nothing to do here, back to the calculator", () => {
    for (const hash of ["", "#", "#foo=1"]) {
      expect(callbackView(parseAuthHash(hash)), hash).toEqual({
        kind: "empty",
        title: "Nothing to do here",
        message: "This page finishes a Discord login. Start one from “Report your rate” on a shard.",
        back: { to: "/", label: "Go to the calculator" },
      });
    }
    expect(CALLBACK_TEXT.loggingIn).toBe("Logging you in…");
    expect(CALLBACK_TEXT.tryAgain).toBe("Try again");
  });
});
