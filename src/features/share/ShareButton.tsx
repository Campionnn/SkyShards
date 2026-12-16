import { lazy, Suspense, useEffect, useState } from "react";
import { Share2 } from "lucide-react";
import { cn, IconButton, KitButton, KitTooltip } from "../../components/ui";
import { useCalculator } from "../calculator/context";
import { useYou } from "../profile";
import { shareAvailable, shareSiteFor, shareSourceOf } from "./shareButtonModel";
import type { CalculatorShareSource } from "./shareLinkFromCalculator";
import { preloadShareLink, startShareRun, type ShareRun } from "./shareRun";
import { SHARE_TEXT } from "./shareText";

// Share (S8, placement B of the approved mockup, research/share/mockup/NOTES.md): "Share" at the top of the results column,
// and on phones a 44 px icon button "Share" in the phone bar (placed by the shell). One click, as Greenhouse: the click
// builds the link and copies it in its own task (shareRun.ts), then the popover (desktop) or the bottom sheet (phones)
// shows it. Without a target Share is unavailable but focusable, its tooltip says why. Not in the shared view (the address
// bar already holds the link).
//
// Light on purpose: it lives in the calculator's first chunk. The link code is preloaded while the page is idle once Share
// is usable; the popover, its preview and the drawing load on the first open (hover / focus / press start them early).

const loadPopover = () => import("./SharePopover");
const SharePopover = lazy(() => loadPopover().then((m) => ({ default: m.SharePopover })));
const preloadPopover = () => void loadPopover().catch(() => {});

/** Preloads the link code when the browser is idle (Safari has no requestIdleCallback: a short timer). */
const whenIdle = (task: () => void): (() => void) => {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(task, { timeout: 4000 });
    return () => window.cancelIdleCallback(handle);
  }
  const timer = window.setTimeout(task, 1500);
  return () => window.clearTimeout(timer);
};

export interface ShareButtonProps {
  /** "label": the results column's "Share" button; "icon": the phone bar's 44×44 icon button named "Share". */
  variant?: "label" | "icon";
  className?: string;
}

export const ShareButton = ({ variant = "label", className }: ShareButtonProps) => {
  const api = useCalculator();
  const customRates = useYou((you) => you.customRates);
  const customPrices = useYou((you) => you.customPrices);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState<{ run: ShareRun; source: CalculatorShareSource } | null>(null);
  const shared = api.shared !== null;
  const available = !shared && shareAvailable(api.targets, api.byId);

  useEffect(() => (available ? whenIdle(preloadShareLink) : undefined), [available]);

  if (shared) return null;

  const icon = variant === "icon";
  if (!available)
    return (
      <KitTooltip label={SHARE_TEXT.button} hint={SHARE_TEXT.noTarget} className={className}>
        {icon ? (
          <IconButton
            variant="neutral"
            size="touch"
            aria-label={SHARE_TEXT.button}
            aria-disabled
            data-share-button="icon"
            onClick={(e) => e.preventDefault()}
            className="cursor-default opacity-40 hover:bg-surface-control active:scale-100"
          >
            <Share2 />
          </IconButton>
        ) : (
          <KitButton
            size="md"
            aria-disabled
            data-share-button="label"
            onClick={(e) => e.preventDefault()}
            className="cursor-default opacity-40 hover:bg-surface-control active:scale-100 pointer-coarse:h-11"
          >
            <Share2 /> {SHARE_TEXT.button}
          </KitButton>
        )}
      </KitTooltip>
    );

  const intent = () => {
    preloadShareLink();
    preloadPopover();
  };
  const toggle = () => {
    if (open) return setOpen(null);
    const source = shareSourceOf(
      {
        form: api.form,
        targets: api.targets,
        overrides: api.overrides,
        shards: api.shards,
        outcomeForm: api.outcomeForm,
        outcomeUsedInventory: api.outcomeUsedInventory,
        useInventory: api.useInventory,
        inventoryTypes: api.inventory.forResult.size,
        customRates,
        customPrices,
      },
      Date.now(),
      shareSiteFor(window.location, import.meta.env.BASE_URL),
    );
    // In this task: the clipboard write must start inside the click (Safari).
    const run = startShareRun(source);
    preloadPopover();
    setOpen({ run, source });
  };
  const trigger = {
    "aria-haspopup": "dialog" as const,
    "aria-expanded": open !== null,
    "data-share-button": variant,
    onClick: toggle,
    onPointerEnter: intent,
    onPointerDown: intent,
    onFocus: intent,
  };

  return (
    <>
      {icon ? (
        <IconButton ref={setAnchor} variant="neutral" size="touch" aria-label={SHARE_TEXT.button} className={className} {...trigger}>
          <Share2 />
        </IconButton>
      ) : (
        <KitButton ref={setAnchor} size="md" className={cn("pointer-coarse:h-11", className)} {...trigger}>
          <Share2 /> {SHARE_TEXT.button}
        </KitButton>
      )}
      {open && (
        <Suspense fallback={null}>
          <SharePopover anchor={anchor} sheet={api.layout === "stack"} run={open.run} source={open.source} shards={api.shards} onClose={() => setOpen(null)} />
        </Suspense>
      )}
    </>
  );
};
