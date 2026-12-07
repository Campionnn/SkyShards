import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordProfileChoice, resetFirstRunForTests } from "./firstRun";
import { isFirstVisit } from "../../utilities";

// The first-run choice writes what the Welcome modal's handler wrote (CalculatorPage.handleSelectProfile).

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  resetFirstRunForTests();
});
afterEach(() => resetFirstRunForTests());

describe("first-run profile choice", () => {
  it("on a first visit writes skyshards_profile_type and calculator_save_enabled = true (no more first visit)", () => {
    expect(isFirstVisit()).toBe(true);
    recordProfileChoice("normal");
    expect(store.get("skyshards_profile_type")).toBe("normal");
    expect(store.get("calculator_save_enabled")).toBe("true");
    expect(isFirstVisit()).toBe(false);
  });

  it("later (the chip's switch) writes the profile type only: Auto Save stays as the player set it", () => {
    store.set("calculator_save_enabled", "false");
    recordProfileChoice("ironman");
    expect(store.get("skyshards_profile_type")).toBe("ironman");
    expect(store.get("calculator_save_enabled")).toBe("false");
  });
});
