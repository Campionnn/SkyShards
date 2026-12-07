import type { ChipFit } from "../../features/profile/chipText";

// The header's right group fit (connected-site S-YOU-02 / S-LINK-08; research/connected-site/profile/NOTES.md "Header fit").
// Fixed slots in a fixed order, search · profile chip · Greenhouse · More, each with a reserved width per tier. The tier
// depends on the room the bar leaves after the wordmark and the nav, never on the chip's text: wider never shows less,
// and Ironman ↔ Normal never moves anything. Things give way in this order: the chip's shard count, the search
// 288 → 224 px, Greenhouse into More (before the search shrinks again), the search → 176 px without the Ctrl K hint, the
// chip's username, the search → an icon.

export type SearchFit = "l" | "m" | "s" | "icon";

export interface HeaderTier {
  search: SearchFit;
  chip: ChipFit;
  /** Greenhouse in the bar (false: in More). */
  greenhouse: boolean;
}

/** Reserved slot widths in px (the classes in Navigation / ProfileChip must match). */
export const SEARCH_PX: Record<SearchFit, number> = { l: 288, m: 224, s: 176, icon: 32 };
export const CHIP_PX: Record<ChipFit, number> = { full: 288, user: 192, profile: 112 };
export const GREENHOUSE_PX = 126;
export const MORE_PX = 68;
/** Between the right group's slots. */
export const SLOT_GAP_PX = 6;

/** Richest first. */
export const HEADER_TIERS: readonly HeaderTier[] = [
  { search: "l", chip: "full", greenhouse: true },
  { search: "l", chip: "user", greenhouse: true },
  { search: "m", chip: "user", greenhouse: true },
  { search: "m", chip: "user", greenhouse: false },
  { search: "s", chip: "user", greenhouse: false },
  { search: "s", chip: "profile", greenhouse: false },
  { search: "icon", chip: "profile", greenhouse: false },
];

/** Width the right group needs in a tier. */
export const rightGroupWidth = ({ search, chip, greenhouse }: HeaderTier): number =>
  SEARCH_PX[search] + CHIP_PX[chip] + (greenhouse ? GREENHOUSE_PX : 0) + MORE_PX + SLOT_GAP_PX * (greenhouse ? 3 : 2);

/** The richest tier whose right group fits in `room` px (the last one when none does). */
export const headerTierFor = (room: number): number => {
  const found = HEADER_TIERS.findIndex((tier) => rightGroupWidth(tier) <= room);
  return found < 0 ? HEADER_TIERS.length - 1 : found;
};
