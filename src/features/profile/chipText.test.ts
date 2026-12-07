import { describe, expect, it } from "vitest";
import { LEVELED_SHARDS, type ShardLevelKey } from "../../constants";
import { avatarInitial, chipSummary, countOwned, formatCount, plural, profileLabel } from "./chipText";
import { kuudraLabel, levelsSet, timeAgo } from "./panelText";
import type { ProfileStats } from "./profileSummary";

const HOUR = 3_600_000;
const META = { username: "Ke5o", profileName: "Banana", lastImportTime: 0 };
const levels = (value: number, overrides: Partial<Record<ShardLevelKey, number>> = {}) =>
  ({ ...Object.fromEntries(LEVELED_SHARDS.map(({ key }) => [key, value])), ...overrides }) as Record<ShardLevelKey, number>;
const stats = (l: Record<ShardLevelKey, number>): ProfileStats => ({
  hunterFortune: 0,
  safariFortune: 0,
  levels: l,
  kuudraTier: "none",
  instantBuyPrices: false,
});

describe("chip text", () => {
  it.each([
    [{ profileType: "ironman", profileMeta: META, shardsOwned: 1204 }, "Ironman · Ke5o · 1,204 shards"],
    [{ profileType: "normal", profileMeta: META, shardsOwned: 1 }, "Normal · Ke5o · 1 shard"],
    [{ profileType: "ironman", profileMeta: null, shardsOwned: 48 }, "Ironman · 48 shards"],
    [{ profileType: "ironman", profileMeta: null, shardsOwned: 0 }, "Ironman"],
  ] as const)("chipSummary %j → %s", (summary, text) => {
    expect(chipSummary(summary)).toBe(text);
  });

  it("counts with thousands separators and plurals", () => {
    expect(formatCount(1204)).toBe("1,204");
    expect(plural(1, "type")).toBe("1 type");
    expect(plural(87, "type")).toBe("87 types");
    expect(plural(2, "custom rate")).toBe("2 custom rates");
  });

  it("counts owned shards over every type (only counts above 0)", () => {
    expect(
      countOwned(
        new Map([
          ["C1", 600],
          ["U59", 4],
          ["R2", 0],
          ["E1", -3],
        ]),
      ),
    ).toBe(604);
    expect(countOwned(new Map())).toBe(0);
  });

  it("names the profile as the chip does", () => {
    expect(profileLabel("ironman")).toBe("Ironman");
    expect(profileLabel("normal")).toBe("Normal");
  });

  it("uses the username's initial for the avatar, nothing before an import", () => {
    expect(avatarInitial("ke5o")).toBe("K");
    expect(avatarInitial("  _x")).toBe("_");
    expect(avatarInitial("")).toBeNull();
    expect(avatarInitial(null)).toBeNull();
  });

  it.each([
    [0, "just now"],
    [-5 * 60_000, "just now"],
    [20_000, "just now"],
    [12 * 60_000, "12 min ago"],
    [2 * HOUR + 4 * 60_000, "2 hr ago"],
    [23 * HOUR, "23 hr ago"],
    [3 * 24 * HOUR, "3 d ago"],
  ])("timeAgo %d ms → %s (the site's units)", (elapsed, text) => {
    expect(timeAgo(1_000_000_000 - elapsed, 1_000_000_000)).toBe(text);
  });

  it("counts the shard levels the profile uses", () => {
    expect(levelsSet({ profileType: "ironman", stats: stats(levels(10, { newtLevel: 0 })) })).toEqual({ set: 8, total: 9 });
    // Normal: Crocodile only.
    expect(levelsSet({ profileType: "normal", stats: stats(levels(10, { crocodileLevel: 0 })) })).toEqual({ set: 0, total: 1 });
    expect(levelsSet({ profileType: "normal", stats: stats(levels(0, { crocodileLevel: 3 })) })).toEqual({ set: 1, total: 1 });
  });

  it("labels Kuudra tiers like the calculator", () => {
    expect(kuudraLabel("none")).toBe("No Kuudra");
    expect(kuudraLabel("t5")).toBe("T5");
  });
});
