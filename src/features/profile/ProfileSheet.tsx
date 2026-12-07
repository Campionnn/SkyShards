import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { BodyPortal, IconButton } from "../../components/ui";
import { floatingLayers, focusablesIn } from "../../components/ui/contextMenuContext";

/**
 * Phones (connected-site S-YOU-05): the chip's panel as a bottom sheet docked above Mediavine's adhesion ad
 * (`bottom: var(--ad-bottom)`, Greenhouse's StatsDrawer). Modal: focus moves in, Tab stays inside, Escape and the scrim
 * close it, the page behind doesn't scroll, and focus returns to the chip.
 */
export const ProfileSheet = ({ title, meta, onClose, children }: { title: string; meta?: string; onClose: () => void; children: ReactNode }) => {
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
      // Hints, menus and Manage Inventory (a native dialog) handle their own Escape first.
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
      <div className="fixed inset-0 z-(--z-drawer)" data-profile-sheet>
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
            {meta && <span className="min-w-0 truncate text-secondary text-fg-meta">{meta}</span>}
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
