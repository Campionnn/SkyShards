import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { floatingLayers, focusablesIn } from "./contextMenuContext";
import { IconButton } from "./kit";
import { BodyPortal } from "./Portal";

// The phone's bottom sheet (docs/design-system/components.md "BottomSheet"; promoted in S6 from Profits' Market sheet, the
// profile chip's ProfileSheet pattern, Greenhouse StatsDrawer): docked above Mediavine's adhesion ad
// (`bottom: var(--ad-bottom)`), modal (focus moves in, Tab stays inside, Escape and the scrim close it, the page behind
// doesn't scroll, focus returns to where it was), its body scrolls on its own (overscroll contained). Mount it while open.

export interface BottomSheetProps {
  /** The sheet's name: its heading and the dialog's accessible name ("Market", "Filters"). */
  title: string;
  /** Escape, the scrim, the ✕. */
  onClose: () => void;
  children: ReactNode;
  /** Data attributes on the sheet's root, for tests ("data-prf-sheet"). Every sheet also carries `data-bottom-sheet`. */
  [data: `data-${string}`]: string | boolean | undefined;
}

export const BottomSheet = ({ title, onClose, children, ...data }: BottomSheetProps) => {
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });
  const titleId = useId();

  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // Hints and menus inside handle their own Escape first.
      if (e.key !== "Escape" || e.defaultPrevented || floatingLayers.length || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const el = panel.current;
    if (e.key !== "Tab" || !el || !el.contains(e.target as Node)) return;
    const controls = focusablesIn(el);
    if (!controls.length) return;
    const at = controls.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && at <= 0) {
      e.preventDefault();
      controls[controls.length - 1].focus();
    } else if (!e.shiftKey && (at === -1 || at === controls.length - 1)) {
      e.preventDefault();
      controls[0].focus();
    }
  };

  return (
    <BodyPortal>
      <div {...data} data-bottom-sheet className="fixed inset-0 z-(--z-drawer)">
        <div aria-hidden className="kit-fade-in absolute inset-x-0 top-0 bg-surface-page/70" style={{ bottom: "var(--ad-bottom, 0px)" }} onClick={onClose} />
        <aside
          ref={panel}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onKeyDown={onKeyDown}
          className="kit-rise-in absolute inset-x-0 flex max-h-[calc(88dvh-var(--ad-bottom,0px))] flex-col rounded-t-container border-t border-line-strong bg-surface-panel outline-none"
          style={{ bottom: "var(--ad-bottom, 0px)" }}
        >
          <header className="flex shrink-0 items-center gap-2 border-b border-line py-1.5 pr-1.5 pl-4">
            <h2 id={titleId} className="shrink-0 text-title text-fg">
              {title}
            </h2>
            <IconButton size="touch" className="ml-auto" aria-label="Close" onClick={onClose}>
              <X />
            </IconButton>
          </header>
          {/* scroll-padding: a control Tab scrolls into view keeps its whole focus ring. */}
          <div
            className="scrollbar-dark min-h-0 flex-1 scroll-py-3 overflow-y-auto overscroll-contain"
            style={{ paddingBottom: "max(0px, calc(env(safe-area-inset-bottom, 0px) - var(--ad-bottom, 0px)))" }}
          >
            {children}
          </div>
        </aside>
      </div>
    </BodyPortal>
  );
};
