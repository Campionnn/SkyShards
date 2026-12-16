import { BookOpen, ExternalLink } from "lucide-react";
import { ButtonLink, Callout, cn, Pill } from "../../components/ui";
import type { ProfileType } from "../../utilities";
import { ImportEntry } from "../import/ImportEntry";
import { profileLabel } from "./chipText";

// D8, first run A (connected-site S-YOU-03; owner's pick 2026-12-06): the Welcome "Choose Profile" modal becomes this card
// at the top of the calculator's settings. Today's labels (Choose Profile, the options, their details and badges); the
// welcome sentences moved into the "?" (approved wording); Read the Guide is a link. The current profile (Ironman for a
// new visitor) is marked, and ✕ keeps it. Choosing writes what the modal's choice wrote (CalculatorPage.handleSelectProfile,
// via `recordProfileChoice`), so the card doesn't come back.
// Import v2 (owner decision 3, 2026-12-07): "Import from Hypixel" sits inside the card, not in a second card under it: an
// import answers the card's question (Hypixel's game mode sets the profile type). An applied import counts as the choice
// (CalculatorPage records it).

const PROFILES = [
  { value: "ironman", name: "Ironman", detail: "Self-sufficient progression", badge: "No Bazaar" },
  { value: "normal", name: "Normal", detail: "Bazaar trading allowed", badge: "Bazaar" },
] as const;

const OPTION =
  "focus-ring flex min-h-11 w-full min-w-0 cursor-pointer flex-col items-start justify-center gap-0.5 rounded-control border px-2.5 py-1.5 text-left transition-colors duration-(--duration-hover)";

export const FirstRunCard = ({ current, onChoose, className }: { current: ProfileType; onChoose: (profile: ProfileType) => void; className?: string }) => (
  <Callout
    title="Choose Profile"
    hintTitle="Welcome to SkyShards"
    hint={
      <>
        Pick the profile type you play, or import your SkyBlock profile from Hypixel: it sets the profile type and fills in your stats and inventory. You can
        change this later: in the profile chip at the top of every page, or with Ironman Profile / Normal Profile in the calculator.
      </>
    }
    actions={
      <ButtonLink to="/guide#start" newTab variant="ghost" className="-my-1">
        <BookOpen />
        Read the Guide
        <ExternalLink aria-hidden className="size-3 text-fg-meta" />
        <span className="sr-only">(opens in a new tab)</span>
      </ButtonLink>
    }
    onDismiss={() => onChoose(current)}
    dismissLabel={`Keep ${profileLabel(current)}`}
    className={className}
  >
    <div role="group" aria-label="Choose Profile" className="grid grid-cols-2 gap-2">
      {PROFILES.map((profile) => {
        const on = profile.value === current;
        return (
          <button
            key={profile.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChoose(profile.value)}
            className={cn(OPTION, on ? "border-select/60 bg-select/10" : "border-line bg-surface-well hover:border-line-control hover:bg-surface-hover")}
          >
            <span className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              <span className={cn("text-body font-medium", on ? "text-select-fg" : "text-fg")}>{profile.name}</span>
              <Pill tone={on ? "select" : "neutral"}>{profile.badge}</Pill>
            </span>
            <span className="text-meta text-fg-meta">{profile.detail}</span>
          </button>
        );
      })}
    </div>
    <ImportEntry variant="firstRun" className="mt-2" />
  </Callout>
);
