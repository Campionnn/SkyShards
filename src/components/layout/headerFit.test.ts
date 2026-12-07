import { describe, expect, it } from "vitest";
import { HEADER_TIERS, headerTierFor, rightGroupWidth } from "./headerFit";

// research/connected-site/profile/NOTES.md "Header fit": wordmark 142 + nav 382 + 2 × 16 gaps = 556 px on the left.
const LEFT = 556;

describe("header fit tiers", () => {
  it.each([
    // window, bar width (wide frame with rails, or the one-column frame), tier
    [1920, 1766, 0],
    [1440, 1286, 1],
    [1366, 1212, 2],
    [1280, 1126, 3],
    [1024, 986, 5],
    [1366, 1328, 1], // ads blocked
    [1280, 1242, 2], // ads blocked
  ])("%d px (bar %d) → tier %d (the NOTES table)", (_window, bar, tier) => {
    expect(headerTierFor(bar - LEFT)).toBe(tier);
  });

  it("is monotonic: a wider bar never shows less", () => {
    let previous = HEADER_TIERS.length - 1;
    for (let room = 0; room <= 1400; room += 2) {
      const tier = headerTierFor(room);
      expect(tier).toBeLessThanOrEqual(previous);
      previous = tier;
    }
  });

  it("gives things up in the agreed order", () => {
    const steps = HEADER_TIERS.slice(1).map((tier, i) => {
      const before = HEADER_TIERS[i];
      if (before.chip !== tier.chip) return `chip ${before.chip}→${tier.chip}`;
      if (before.greenhouse !== tier.greenhouse) return "greenhouse into More";
      return `search ${before.search}→${tier.search}`;
    });
    expect(steps).toEqual(["chip full→user", "search l→m", "greenhouse into More", "search m→s", "chip user→profile", "search s→icon"]);
  });

  it("every tier is narrower than the one before", () => {
    for (let i = 1; i < HEADER_TIERS.length; i++) expect(rightGroupWidth(HEADER_TIERS[i])).toBeLessThan(rightGroupWidth(HEADER_TIERS[i - 1]));
  });

  it("falls back to the narrowest tier when nothing fits", () => {
    expect(headerTierFor(-50)).toBe(HEADER_TIERS.length - 1);
  });
});
