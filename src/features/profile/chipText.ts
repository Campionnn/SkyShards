import type { HypixelProfileMeta, ProfileType } from "../../utilities";

// The header profile chip's words (connected-site S-YOU-02): pure, so the chip and the tests share them. In the entry chunk
// with the chip; what only its popover needs is in panelText.ts (loaded with the popover).

/**
 * How much of the chip the header has room for (its fit tier): "full" = profile · username · shard count, "user" =
 * profile · username, "profile" = the profile alone. Each has a reserved width, so Ironman ↔ Normal never moves the header.
 */
export type ChipFit = "full" | "user" | "profile";

/** What the chip itself shows (a part of ProfileSummary, cheap to keep current on every page). */
export interface ChipFacts {
  profileType: ProfileType;
  profileMeta: HypixelProfileMeta | null;
  /** Shards owned, summed over every type. */
  shardsOwned: number;
}

/** 1204 → "1,204". */
export const formatCount = (n: number): string => n.toLocaleString("en-US");

/** "1 shard" / "1,204 shards". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${formatCount(n)} ${n === 1 ? one : many}`;

/** The profile as the chip names it ("Ironman" / "Normal"; the switch keeps "Ironman Profile" / "Normal Profile"). */
export const profileLabel = (type: ProfileType): string => (type === "normal" ? "Normal" : "Ironman");

/** Shards owned, summed over every type (counts above 0). */
export const countOwned = (inventory: ReadonlyMap<string, number>): number => {
  let sum = 0;
  for (const count of inventory.values()) if (count > 0) sum += count;
  return sum;
};

/** The chip's whole text: "Ironman · Ke5o · 1,204 shards" (nothing imported: "Ironman · 48 shards"; nothing owned: "Ironman"). */
export const chipSummary = (facts: ChipFacts): string =>
  [profileLabel(facts.profileType), facts.profileMeta?.username, facts.shardsOwned > 0 ? plural(facts.shardsOwned, "shard") : null].filter(Boolean).join(" · ");

/** The username's first letter for the avatar (no third-party heads: lead, 2026-12-06), or null before an import. */
export const avatarInitial = (username: string | null | undefined): string | null => {
  const first = username?.trim()[0];
  return first ? first.toUpperCase() : null;
};
