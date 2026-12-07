import { KUUDRA_TIERS, LEVELED_SHARDS } from "../../constants";
import type { ProfileSummary } from "./profileSummary";

// The words the chip's popover / sheet needs (ProfilePanel), apart from the chip's own (chipText.ts): loaded with the panel.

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

/** Shard levels above 0, of the ones the profile uses (Ironman: all 9; Normal: Crocodile only). */
export const levelsSet = (summary: Pick<ProfileSummary, "profileType" | "stats">): { set: number; total: number } => {
  const items = LEVELED_SHARDS.filter((item) => summary.profileType === "ironman" || !item.ironmanOnly);
  return { set: items.filter((item) => summary.stats.levels[item.key] > 0).length, total: items.length };
};

/** The calculator's own option label ("No Kuudra", "T5"). */
export const kuudraLabel = (tier: string): string => KUUDRA_TIERS.find((option) => option.value === tier)?.label ?? tier;
