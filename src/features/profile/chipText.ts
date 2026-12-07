import { KUUDRA_TIERS, LEVELED_SHARDS } from "../../constants";
import type { ProfileType } from "../../utilities";
import type { ProfileSummary } from "./profileSummary";

// The header profile chip's words (connected-site S-YOU-02): pure, so the chip, its popover and the tests share them.

/**
 * How much of the chip the header has room for (its fit tier): "full" = profile · username · shard count, "user" =
 * profile · username, "profile" = the profile alone. Each has a reserved width, so Ironman ↔ Normal never moves the header.
 */
export type ChipFit = "full" | "user" | "profile";

/** 1204 → "1,204". */
export const formatCount = (n: number): string => n.toLocaleString("en-US");

/** "1 shard" / "1,204 shards". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${formatCount(n)} ${n === 1 ? one : many}`;

/** The profile as the chip names it ("Ironman" / "Normal"; the switch keeps "Ironman Profile" / "Normal Profile"). */
export const profileLabel = (type: ProfileType): string => (type === "normal" ? "Normal" : "Ironman");

const MINUTE = 60_000;

/** "just now" / "12 min ago" / "2 hr ago" / "3 d ago": the site's time units (formatTime). A time ahead of `now` reads "just now". */
export const timeAgo = (time: number, now: number): string => {
  const minutes = Math.max(0, Math.round((now - time) / MINUTE));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} d ago`;
};

/** The chip's whole text: "Ironman · Ke5o · 1,204 shards" (nothing imported: "Ironman · 48 shards"; nothing owned: "Ironman"). */
export const chipSummary = (summary: Pick<ProfileSummary, "profileType" | "profileMeta" | "shardsOwned">): string =>
  [profileLabel(summary.profileType), summary.profileMeta?.username, summary.shardsOwned > 0 ? plural(summary.shardsOwned, "shard") : null]
    .filter(Boolean)
    .join(" · ");

/** The username's first letter for the avatar (no third-party heads: lead, 2026-12-06), or null before an import. */
export const avatarInitial = (username: string | null | undefined): string | null => {
  const first = username?.trim()[0];
  return first ? first.toUpperCase() : null;
};

/** Shard levels above 0, of the ones the profile uses (Ironman: all 9; Normal: Crocodile only). */
export const levelsSet = (summary: Pick<ProfileSummary, "profileType" | "stats">): { set: number; total: number } => {
  const items = LEVELED_SHARDS.filter((item) => summary.profileType === "ironman" || !item.ironmanOnly);
  return { set: items.filter((item) => summary.stats.levels[item.key] > 0).length, total: items.length };
};

/** The calculator's own option label ("No Kuudra", "T5"). */
export const kuudraLabel = (tier: string): string => KUUDRA_TIERS.find((option) => option.value === tier)?.label ?? tier;
