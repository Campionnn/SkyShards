import { useRef } from "react";
import { RotateCcw, RotateCw } from "lucide-react";
import { Bone, ButtonLink, Callout, Checkbox, ErrorState, KitButton, Spinner, ToolLayout, useToolLayoutMode } from "../../components/ui";
import { useCalculator } from "../calculator/context";
import { ResultsSkeleton } from "../calculator/results/States";
import { SettingsHeading } from "../calculator/settings/SettingsColumn";
import type { SharedError } from "./sharedSession";
import { SHARED_TEXT } from "./shareText";

// The shared view's own pieces (S8; the approved mockup research/share/mockup/NOTES.md "The shared view", review
// research/share/mockup/review/review.md): the banner at the top of the calculator (a kit Callout, not a modal), the /s/
// loading state and the error states that replace the page. Every word is shareText.ts'.

/** "Replaces your targets…" and the tick sit right under the buttons (review P1-2); the notes say what differs (D12: no result travels). */
export const SharedBanner = () => {
  const { shared } = useCalculator();
  if (!shared) return null;
  const { session, customOffer, adopt, takeCustom, setTakeCustom } = shared;
  return (
    <Callout title={SHARED_TEXT.title} hint={SHARED_TEXT.hint} meta={session.meta}>
      <ul data-shared-notes className="space-y-0.5 text-secondary text-pretty text-fg-muted">
        {session.notes.map((note) => (
          <li key={note.key} data-note={note.key} className={note.tone === "warn" ? "text-warn" : undefined}>
            {note.text}
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1.5">
        <div className="flex flex-wrap gap-1.5">
          <KitButton variant="primary" size="md" data-shared-use onClick={() => adopt(takeCustom)} className="pointer-coarse:h-11">
            {SHARED_TEXT.use}
          </KitButton>
          <ButtonLink to="/" size="md" className="pointer-coarse:h-11">
            {SHARED_TEXT.open}
          </ButtonLink>
        </div>
        <p className="text-meta text-pretty text-fg-meta">{SHARED_TEXT.replaces}</p>
        {customOffer && (
          <label className="flex min-h-8 w-fit cursor-pointer items-center gap-2 text-secondary text-fg-body pointer-coarse:min-h-11">
            <Checkbox checked={takeCustom} onChange={setTakeCustom} data-shared-take-custom />
            {customOffer.label}
          </label>
        )}
      </div>
    </Callout>
  );
};

/** The settings column while a /s/ link loads: its heading (with the pill) and its groups as bones. */
const SettingsBones = () => (
  <div className="flex min-w-0 flex-col gap-3">
    <SettingsHeading shared />
    <div aria-hidden className="animate-pulse space-y-3 motion-reduce:animate-none">
      <Bone className="h-8 w-full rounded-control" />
      <Bone className="h-8 w-full rounded-control" />
      <Bone className="h-8 w-full rounded-control" />
      <Bone className="h-24 w-full rounded-control" />
    </div>
  </div>
);

/** /s/<id> while the API answers (the Pages Function usually inlines the code, so this is rare): the banner says so over the page's bones. */
export const SharedLoadingView = () => {
  const layoutRef = useRef<HTMLDivElement>(null);
  const layout = useToolLayoutMode(layoutRef);
  return (
    <div data-shared-view="loading">
      <div className="max-w-3xl pt-1 pb-3">
        <Callout
          title={SHARED_TEXT.title}
          meta={
            <span role="status" className="inline-flex items-center gap-1.5">
              <Spinner className="size-3.5" /> {SHARED_TEXT.loading}
            </span>
          }
        />
      </div>
      <ToolLayout
        ref={layoutRef}
        mode={layout}
        className="pt-1 pb-6"
        left={<SettingsBones />}
        leftLabel="Settings"
        main={<ResultsSkeleton />}
        right={<Bone className="h-40 w-full animate-pulse rounded-container motion-reduce:animate-none" />}
        rightLabel="Inspector"
      />
    </div>
  );
};

export interface SharedErrorViewProps {
  error: SharedError;
  /** "unavailable": ask the API again. */
  onRetry: () => void;
}

/**
 * A link that can't be opened replaces the page: h1 "Calculator", what happened in words (the decoder's reason small), and
 * the way on — "Open the calculator" (primary), or Reload ("newer") / Try again ("unavailable") as the primary with it neutral.
 */
export const SharedErrorView = ({ error, onRetry }: SharedErrorViewProps) => {
  const again = error.reload || error.retry;
  return (
    <div data-shared-view="error" data-shared-error={error.kind} className="max-w-xl space-y-3 pt-1 pb-6">
      <h1 className="text-hero text-fg max-sm:text-title">Calculator</h1>
      <ErrorState title={error.title} message={error.message} detail={error.detail} className="[&_p]:text-pretty" />
      <div className="flex flex-wrap gap-1.5">
        {error.reload && (
          <KitButton variant="primary" size="md" onClick={() => window.location.reload()} className="pointer-coarse:h-11">
            <RotateCw aria-hidden /> {SHARED_TEXT.reload}
          </KitButton>
        )}
        {error.retry && (
          <KitButton variant="primary" size="md" onClick={onRetry} className="pointer-coarse:h-11">
            <RotateCcw aria-hidden /> {SHARED_TEXT.tryAgain}
          </KitButton>
        )}
        <ButtonLink to="/" variant={again ? "neutral" : "primary"} size="md" className="pointer-coarse:h-11">
          {SHARED_TEXT.openCalculator}
        </ButtonLink>
      </div>
    </div>
  );
};
