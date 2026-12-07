import type { Ref } from "react";
import { ChevronDown, UserRound } from "lucide-react";
import { cn } from "../../components/ui";
import { avatarInitial, chipSummary, plural, profileLabel, type ChipFit } from "./chipText";
import type { ProfileSummary } from "./profileSummary";

// The header profile chip (connected-site S-YOU-02 / 05; approved mockup /mockup/profile). Greenhouse precedent: the
// simulator's "Player" chip (a bordered control, select tint while its popover is open). "Ironman · Ke5o · 1,204 shards",
// shortened by the header's fit tier; phones show the profile alone. The header reserves the slot's width per tier
// (`CHIP_SLOT`), so a long username truncates and Ironman ↔ Normal never moves anything; the chip itself hugs its text,
// with the chevron right after it.

/** Reserved slot widths (px in headerFit.ts: 288 / 192 / 112). */
const CHIP_SLOT: Record<ChipFit, string> = {
  full: "w-72",
  user: "w-48",
  profile: "w-28",
};

/** The username's initial once imported, a person icon before (no third-party skin service). */
export const Avatar = ({ username, large }: { username?: string | null; large?: boolean }) => {
  const initial = avatarInitial(username);
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-surface-hover font-semibold text-fg-body",
        large ? "size-8 text-body" : "size-5 text-meta",
      )}
    >
      {initial ?? <UserRound className={large ? "size-4" : "size-3"} />}
    </span>
  );
};

export interface ProfileChipProps {
  ref?: Ref<HTMLButtonElement>;
  summary: ProfileSummary;
  fit: ChipFit;
  /** The phone header: the profile alone, 44px target. */
  phone?: boolean;
  open: boolean;
  onClick: () => void;
}

export const ProfileChip = ({ ref, summary, fit, phone, open, onClick }: ProfileChipProps) => {
  const username = summary.profileMeta?.username;
  const showUser = !!username && !phone && fit !== "profile";
  const showCount = !phone && fit === "full" && summary.shardsOwned > 0;
  return (
    <span className={cn("flex shrink-0 justify-end", phone ? "w-28 max-[379px]:w-auto" : CHIP_SLOT[fit])}>
      <button
        ref={ref}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Your profile: ${chipSummary(summary)}`}
        onClick={onClick}
        data-profile-chip
        className={cn(
          "hit-area focus-ring inline-flex h-8 max-w-full min-w-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control border pr-2 pl-1.5 transition-colors duration-(--duration-hover) [&>svg]:size-3 [&>svg]:shrink-0",
          phone ? "text-secondary" : "text-body",
          open ? "border-select/60 bg-select/10" : "border-line-strong bg-surface-control hover:bg-surface-hover",
        )}
      >
        <Avatar username={username} />
        <span className={cn("shrink-0 font-semibold text-fg", phone && "max-[379px]:hidden")}>{profileLabel(summary.profileType)}</span>
        {showUser && <span className="min-w-0 truncate text-fg-muted">· {username}</span>}
        {showCount && <span className="shrink-0 tabular-nums text-fg-meta">· {plural(summary.shardsOwned, "shard")}</span>}
        <ChevronDown aria-hidden className={cn("text-fg-meta transition-transform duration-(--duration-ink) ease-snappy", open && "rotate-180")} />
      </button>
    </span>
  );
};
