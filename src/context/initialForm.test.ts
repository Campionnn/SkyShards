import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { loadHypixelProfileMeta, type HypixelProfileMeta } from "../utilities/localStorage";
import { DEFAULT_FORM, initialFormFrom } from "./initialForm";

const META: HypixelProfileMeta = {
  username: "Ke5o",
  profileName: "Banana",
  lastImportTime: 1_781_000_000_000,
  profileId: "p-banana",
  gameMode: "ironman",
  fields: { newtLevel: 6, salamanderLevel: 10, crocodileLevel: 3, hunterFortune: 147, kuudraTier: "t4" },
};

describe("initialFormFrom (A10: imported values survive a reload without Auto Save)", () => {
  it("starts from the defaults when nothing is saved or imported", () => {
    expect(initialFormFrom(null, null)).toEqual(DEFAULT_FORM);
    expect(initialFormFrom(null, { username: "Ke5o", profileName: "Banana", lastImportTime: 1 })).toEqual(DEFAULT_FORM);
  });

  it("layers the last import's values over the defaults when no form is saved", () => {
    const form = initialFormFrom(null, META);
    expect(form).toEqual({ ...DEFAULT_FORM, newtLevel: 6, salamanderLevel: 10, crocodileLevel: 3, hunterFortune: 147, kuudraTier: "t4" });
    // Everything the import doesn't own stays at its default.
    expect(form.moneyPerHour).toBe(Infinity);
    expect(form.ironManView).toBe(true);
  });

  it("uses the saved form as it always did (Auto Save on), ignoring the import's values", () => {
    const saved = { hunterFortune: 90, newtLevel: 2, ironManView: false };
    expect(initialFormFrom(saved, META)).toEqual({ ...DEFAULT_FORM, ...saved });
  });

  it("restores the levels an import stored, after a reload with Auto Save off (saved-data fixture)", () => {
    const fixture = JSON.parse(readFileSync(new URL("../test/savedData/hypixel_profile_meta.v2026-12-07-import-levels.json", import.meta.url), "utf8")) as {
      value: unknown;
    };
    const items = new Map([["hypixel_profile_meta", JSON.stringify(fixture.value)]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => items.get(key) ?? null, setItem: () => {}, removeItem: () => {} });
    try {
      const form = initialFormFrom(null, loadHypixelProfileMeta());
      expect(form).toMatchObject({ newtLevel: 6, salamanderLevel: 10, pythonLevel: 2, crocodileLevel: 5, tiamatLevel: 0, hunterFortune: 0 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never hands out the shared defaults object", () => {
    const form = initialFormFrom(null, null);
    expect(form).not.toBe(DEFAULT_FORM);
    form.newtLevel = 9;
    expect(DEFAULT_FORM.newtLevel).toBe(0);
  });
});
