import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ClipboardCopy } from "lucide-react";
import { BottomSheet, cn, InfoHint, KitButton, KitInput, KitLabel, LinkButton, Popover, SettingSwitchRow, Spinner, useToast } from "../../components/ui";
import type { Shard } from "../../types/types";
import * as linkFns from "./shareLinkChunk";
import type { CalculatorShareSource, ShareOptions } from "./shareLinkFromCalculator";
import { SharePreview } from "./SharePreview";
import { startShareRun, writeClipboard, type RunLink, type ShareLinkOk, type ShareRun } from "./shareRun";
import { noDiscordCardText, SHARE_STATUS, SHARE_TEXT, SHARE_TOASTS } from "./shareText";

// The Share popover (S8; the approved mockup research/share/mockup/NOTES.md "The popover", placement B; Greenhouse's
// SharePopover): the click on Share already copied the link (shareRun.ts); this shows it in a read-only field, focused and
// selected (Ctrl+C works when the clipboard refused), the status ("Copied" / "New link copied" / "Copy it below" / "Making
// a short link…"), Copy link, the options that apply (each change makes a new link and copies it, in that click), the note
// that links never carry the inventory, and what Discord shows (or, when no short link could be made for a long one, that
// Discord shows nothing for it + Try again). Desktop: a popover under the button; phones: the kit bottom sheet above the ad.

const COPIED_TOAST = { id: "share-copied", ...SHARE_TOASTS.copied, variant: "success" as const };
const REFUSED_TOAST = { id: "share-copied", ...SHARE_TOASTS.refused, variant: "error" as const };

interface PanelState {
  run: ShareRun;
  /** An option change made this run: the status says "New link copied". */
  renewed: boolean;
  model: ShareLinkOk | null;
  link: RunLink | null;
  copy: "copied" | "refused" | null;
}

const stateOf = (run: ShareRun, renewed: boolean): PanelState => ({ run, renewed, model: run.model, link: run.link, copy: null });

export interface SharePanelProps {
  /** The run the click on Share started (its copy is already under way). */
  run: ShareRun;
  /** The calculator as it was at that click: option changes make new links from it. */
  source: CalculatorShareSource;
  /** Every shard (names, rarities, icons for the preview). */
  shards: readonly Shard[];
  /** The phone sheet: 44 px controls; the sheet's header carries the title. */
  touch?: boolean;
}

export const SharePanel = ({ run: firstRun, source, shards, touch = false }: SharePanelProps) => {
  const { toast } = useToast();
  const [state, setState] = useState<PanelState>(() => stateOf(firstRun, false));
  const field = useRef<HTMLInputElement>(null);
  const live = useRef(true);
  const current = useRef(state.run);
  useLayoutEffect(() => {
    current.current = state.run;
  });

  // Each run: its link once known (a long one after the API), then whether the clipboard took it (toast when it did; on a
  // refusal the status says "Copy it below" and the field is already selected).
  useEffect(() => {
    const run = state.run;
    let mine = true;
    void run.ready.then((done) => {
      if (mine && done) setState((s) => (s.run === run ? { ...s, model: done.model, link: done.link } : s));
    });
    void run.copied.then((ok) => {
      if (!mine) return;
      setState((s) => (s.run === run ? { ...s, copy: ok ? "copied" : "refused" } : s));
      if (ok) toast(COPIED_TOAST);
    });
    return () => {
      mine = false;
    };
  }, [state.run, toast]);

  // Closing stops the run in flight (a short link still on its way isn't copied after the popover is gone). Deferred, so
  // StrictMode's test unmount (an immediate remount) doesn't stop it.
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      queueMicrotask(() => {
        if (!live.current) current.current.stop();
      });
    };
  }, []);

  // The phone sheet focuses itself after its content's effects: the link field takes the focus after that.
  useEffect(() => {
    if (touch) queueMicrotask(() => field.current?.focus({ preventScroll: true }));
  }, [touch]);

  // A link that arrives later (the short one) is selected when the field has the focus.
  const url = state.link?.url ?? "";
  useEffect(() => {
    if (url && document.activeElement === field.current) field.current?.select();
  }, [url]);

  const remake = (options: ShareOptions | undefined, renewed: boolean) => {
    state.run.stop();
    // In this click: a /c/ link is copied at once, a long one as the API answers (shareRun.ts).
    setState(stateOf(startShareRun(source, options, linkFns), renewed));
  };

  const copyAgain = () => {
    const { link, run } = state;
    if (!link) return;
    void writeClipboard(link.url).then((ok) => {
      if (!live.current) return;
      setState((s) => (s.run === run ? { ...s, copy: ok ? "copied" : "refused", renewed: false } : s));
      if (ok) toast(COPIED_TOAST);
      else {
        toast(REFUSED_TOAST);
        field.current?.focus({ preventScroll: true });
        field.current?.select();
      }
    });
  };

  const { model, link, copy } = state;
  const pending = link === null && model?.long === true;
  // "Making a short link…" is said once, here (the field waits empty, Copy link keeps its name).
  const status = pending ? (
    <>
      <Spinner className="size-3.5" /> {SHARE_STATUS.shortening}
    </>
  ) : copy === "copied" ? (
    <>
      <Check aria-hidden className="size-3.5" /> {state.renewed ? SHARE_STATUS.newLinkCopied : SHARE_STATUS.copied}
    </>
  ) : copy === "refused" ? (
    SHARE_STATUS.copyBelow
  ) : null;

  const about = (
    <InfoHint title={SHARE_TEXT.title} label={SHARE_TEXT.aboutLabel} width={280}>
      {SHARE_TEXT.about}
    </InfoHint>
  );
  const options = model?.options ?? [];
  const notes = options.length > 0 || model?.inventoryNote;

  return (
    <div data-share-panel className={cn("space-y-3", touch ? "px-4 py-3" : "p-2")}>
      <div className="space-y-2">
        <div className="flex min-h-6 items-center gap-1.5">
          {/* The sheet's header already says "Share link": on phones the row is the status, with the "?" at its end. */}
          {!touch && (
            <>
              <span className="text-body font-semibold text-fg">{SHARE_TEXT.title}</span>
              {about}
            </>
          )}
          <span
            role="status"
            data-share-status
            className={cn("inline-flex items-center gap-1 text-secondary", !touch && "ml-auto", copy === "copied" && !pending ? "text-go-fg" : "text-fg-meta")}
          >
            {status}
          </span>
          {touch && <span className="ml-auto inline-flex">{about}</span>}
        </div>
        <div className="flex min-w-0 gap-1.5">
          {/* First focus (the Popover's data-autofocus): the link, selected by its onFocus. */}
          <KitInput
            ref={field}
            data-autofocus
            data-share-field
            readOnly
            value={url}
            aria-label={SHARE_TEXT.title}
            title={url || undefined}
            onFocus={(e) => e.currentTarget.select()}
            className={cn("min-w-0 flex-1 font-mono text-secondary", touch && "h-11")}
          />
          <KitButton size={touch ? "touch" : "md"} disabled={link === null} onClick={copyAgain}>
            <ClipboardCopy /> {SHARE_TEXT.copyLink}
          </KitButton>
        </div>
      </div>

      {notes && (
        <div role="group" aria-label="What the link includes" className="space-y-1 border-t border-line pt-2">
          {options.length > 0 && (
            <>
              <div className="-mx-1 space-y-px">
                {options.map((option) => (
                  <SettingSwitchRow
                    key={option.key}
                    label={option.label}
                    hint={option.hint}
                    checked={option.on}
                    onChange={(on) => remake({ includeCustom: on }, true)}
                  />
                ))}
              </div>
              <p className="text-meta text-fg-meta">{SHARE_TEXT.optionsChange}</p>
            </>
          )}
          {model?.inventoryNote && (
            <p data-share-inventory-note className="text-meta text-fg-meta">
              {model.inventoryNote}
            </p>
          )}
        </div>
      )}

      {model && (
        <div className="border-t border-line pt-2">
          {link?.kind === "fallback" ? (
            // The API couldn't store the long link: the copied /c/ link works, but Discord shows nothing for it (over 2,048).
            <section aria-label={SHARE_TEXT.discordPreview} data-share-no-card className="space-y-1.5">
              <KitLabel>{SHARE_TEXT.discordPreview}</KitLabel>
              <p className="text-secondary text-pretty text-warn">
                {noDiscordCardText(model.length)} <LinkButton onClick={() => remake(state.run.options, state.renewed)}>{SHARE_TEXT.tryAgain}</LinkButton>
              </p>
            </section>
          ) : (
            // What Discord shows for the link in the field (while a short link is on its way: the long /c/ one's card).
            <SharePreview input={model.input} share={link?.share ?? { code: model.code }} shards={shards} />
          )}
        </div>
      )}
    </div>
  );
};

export interface SharePopoverProps extends SharePanelProps {
  anchor: HTMLElement | null;
  /** The phone layout: the kit bottom sheet instead of the popover. */
  sheet: boolean;
  onClose: () => void;
}

/** Desktop: a popover under the Share button. Phones: the kit's bottom sheet (docked above the adhesion ad), as the S6 pages. */
export const SharePopover = ({ anchor, sheet, onClose, ...panel }: SharePopoverProps) =>
  sheet ? (
    <BottomSheet title={SHARE_TEXT.title} onClose={onClose} data-share-sheet>
      <SharePanel {...panel} touch />
    </BottomSheet>
  ) : (
    <Popover anchor={anchor} open onClose={onClose} label={SHARE_TEXT.title} width={400} align="end">
      <SharePanel {...panel} />
    </Popover>
  );
