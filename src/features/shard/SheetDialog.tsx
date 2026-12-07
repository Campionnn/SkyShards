import { useEffect, useRef } from "react";
import { ArrowLeft, BookOpen, Link2, X } from "lucide-react";
import { ButtonLink, IconButton } from "../../components/ui/kit";
import { DialogFrame, ModalDialog } from "../../components/ui/ModalDialog";
import { shareUrl, useCopyWithToast } from "./labelParts";
import type { ShardSheetApi } from "./sheetContext";
import type { ShardIndex } from "./sheetHooks";
import { SheetBody } from "./SheetBody";
import { SheetActions, SheetSkeleton, SheetTitle, SheetTitleSkeleton, SheetUnknown } from "./SheetParts";
import type { ShardSheetData } from "./useShardSheetData";

/** Full height on every width, so loading → loaded never moves it; above the phone adhesion ad (`--ad-bottom`). */
const DIALOG = "max-w-4xl h-[calc(100dvh-1rem-var(--ad-bottom,0px))] sm:h-[calc(100dvh-2rem-var(--ad-bottom,0px))]";
const PREFIX = "shard-sheet";

/**
 * The sheet as a dialog (direction A, Greenhouse CropMutationInfoModal): "All details", search picks and phones. The
 * header and the actions come before the scrolling body in the DOM, so Shift+Tab from the body reaches Market, Fusion
 * line, Recipes, Calculate (audit P1-3); the body is a focusable region with its own ring (audit-2 P1-2).
 */
export const SheetDialog = ({ data, index, api }: { data: ShardSheetData; index: ShardIndex; api: ShardSheetApi }) => {
  const bodyRef = useRef<HTMLDivElement>(null);
  const copy = useCopyWithToast();
  const entry = api.current;
  const ready = data.status === "ready";

  // On open, swap, Back and section change: the top of the shard (or the section asked for), and focus on the body so
  // the arrow keys scroll it.
  const key = entry?.key;
  const section = entry?.section ?? null;
  useEffect(() => {
    const body = bodyRef.current;
    if (!ready || !body) return;
    const place = () => {
      const target = section ? body.querySelector<HTMLElement>(`#${PREFIX}-${section}`) : null;
      body.scrollTop = target ? body.scrollTop + target.getBoundingClientRect().top - body.getBoundingClientRect().top - 16 : 0;
    };
    place();
    const raf = requestAnimationFrame(() => body.focus({ preventScroll: true }));
    if (!section) return () => cancelAnimationFrame(raf);
    // Sections above it fill in as their data arrives: keep the one asked for in place until the reader scrolls.
    const observer = new ResizeObserver(place);
    if (body.firstElementChild) observer.observe(body.firstElementChild);
    const stop = () => observer.disconnect();
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const type of events) body.addEventListener(type, stop, { passive: true });
    const timer = window.setTimeout(stop, 3000);
    return () => {
      cancelAnimationFrame(raf);
      stop();
      window.clearTimeout(timer);
      for (const type of events) body.removeEventListener(type, stop);
    };
  }, [key, section, ready]);

  if (data.status === "unknown" || data.status === "failed")
    return (
      <ModalDialog labelledBy={`${PREFIX}-problem`} onClose={api.close} maxWidth="max-w-lg">
        <DialogFrame id={`${PREFIX}-problem`} title="Couldn’t open this shard" onClose={api.close}>
          {data.status === "unknown" ? (
            <SheetUnknown query={data.query ?? ""} index={index} />
          ) : (
            <p role="alert" className="text-body text-fg-body">
              The shard data didn’t load. Reload the page to try again.
            </p>
          )}
        </DialogFrame>
      </ModalDialog>
    );

  const header = data.header;
  const previous = api.previous;
  const backTo = previous ? ((previous.shardId ? index.byId[previous.shardId]?.name : undefined) ?? previous.query) : null;
  const titleId = `${PREFIX}-title`;
  const close = (
    <IconButton size="md" aria-label="Close" title="Close (Esc)" onClick={api.close} className="pointer-coarse:size-11">
      <X />
    </IconButton>
  );
  return (
    <ModalDialog labelledBy={titleId} onClose={api.close} maxWidth={DIALOG}>
      <div className="flex h-full flex-col">
        <div className="shrink-0 space-y-3 border-b border-line px-3 pt-3 pb-3 sm:px-5">
          {header ? (
            <SheetTitle
              header={header}
              headingId={titleId}
              lead={
                backTo !== null && (
                  <IconButton size="md" aria-label={`Back to ${backTo}`} onClick={api.back} className="-ml-1 pointer-coarse:size-11">
                    <ArrowLeft />
                  </IconButton>
                )
              }
              actions={
                <>
                  <IconButton
                    size="md"
                    aria-label="Copy link"
                    title="Copy a link to this shard"
                    onClick={() => void copy(shareUrl(header.shard), `Copied the link to ${header.shard.name}`)}
                    className="pointer-coarse:size-11"
                  >
                    <Link2 />
                  </IconButton>
                  <ButtonLink to={data.links?.page ?? "/shards"} variant="ghost" size="md" title="The shard’s own page" className="px-2 pointer-coarse:h-11">
                    <BookOpen aria-hidden />
                    <span className="max-sm:sr-only">Shard page</span>
                  </ButtonLink>
                  {close}
                </>
              }
            />
          ) : (
            <SheetTitleSkeleton headingId={titleId} actions={close} />
          )}
          {header && data.links && <SheetActions links={data.links} yours={data.yours} />}
        </div>
        <div
          ref={bodyRef}
          role="region"
          aria-label={header ? `${header.shard.name} details` : "Shard details"}
          tabIndex={0}
          className="scrollbar-dark min-h-0 flex-1 scroll-py-6 overflow-y-auto overscroll-contain rounded-b-container px-4 pt-4 pb-6 focus-ring-inset sm:px-5"
        >
          {ready && header ? <SheetBody key={data.shardId} data={data} index={index} prefix={PREFIX} /> : <SheetSkeleton />}
        </div>
      </div>
    </ModalDialog>
  );
};
