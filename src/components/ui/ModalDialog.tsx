import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import { focusablesIn } from "./contextMenuContext";
import { IconButton } from "./kit";
import { BodyPortal, PortalHost } from "./Portal";

/**
 * A native modal `<dialog>` in a portal (Escape, inert background, backdrop click closes), like
 * FlowExportDialog. The body is passed as children so SSR tests can render it without the portal.
 * `maxWidth` is a Tailwind max-width class ("max-w-lg").
 *
 * - First focus: the dialog itself (Tab then starts at Close), or the control marked `data-autofocus`
 *   (a search box), as in `Popover`. React's `autoFocus` is lost: `showModal()` runs after the
 *   children's own effects.
 * - Tab wraps inside the dialog (last → first, Shift+Tab first → last), as the legacy Modal did,
 *   instead of leaving for the browser's toolbar.
 * - Phones: the dialog and its scrim stop above Mediavine's adhesion ad (`--ad-bottom`,
 *   useBottomAdInset), so the footer stays reachable and the ad stays uncovered.
 * - `align="top"`: anchored near the top (min(8dvh, 4rem); 0.5rem on phones) and growing downward, for a dialog whose
 *   height changes between states (loading → preview → error): its controls stay where the pointer is. The gap is
 *   `--dialog-top`, which `DialogFrame` subtracts from its own max height too.
 */
export const ModalDialog: React.FC<{ labelledBy: string; onClose: () => void; maxWidth?: string; align?: "center" | "top"; children: React.ReactNode }> = ({
  labelledBy,
  onClose,
  maxWidth = "max-w-lg",
  align = "center",
  children,
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  // Tooltips / popovers inside portal into the dialog: it is in the top layer, above <body>.
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    setHost(element);
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    element.showModal();
    // A marked control takes the first focus; otherwise the dialog itself does (Tab then starts at
    // Close), so a dialog that opens on its own (first visit) doesn't greet you with a focus ring.
    (element.querySelector<HTMLElement>("[data-autofocus]") ?? element).focus();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);
  return (
    <BodyPortal>
      <dialog
        ref={dialog}
        tabIndex={-1}
        aria-labelledby={labelledBy}
        // Opaque panel (not surface.raised's translucent glass): a dialog is read for a while. The
        // scrim is the page colour at 70%, so the page recedes without a blur pass. Opacity-only
        // entrance: a transform (even an identity one left by an animation) would make the dialog
        // the containing block of the position:fixed hints and popovers inside it, offsetting and
        // clipping them.
        className={cn(
          "fixed inset-x-0 top-0 bottom-[var(--ad-bottom,0px)] outline-none w-[calc(100%-1rem)] rounded-container border border-line-strong bg-surface-panel p-0 text-body text-fg-body shadow-raised kit-fade-in sm:w-[calc(100%-2rem)]",
          align === "top"
            ? "mx-auto mt-(--dialog-top) mb-auto [--dialog-top:0.5rem] max-h-[calc(100dvh-var(--dialog-top)-0.5rem-var(--ad-bottom,0px))] sm:[--dialog-top:min(8dvh,4rem)] sm:max-h-[calc(100dvh-var(--dialog-top)-1rem-var(--ad-bottom,0px))]"
            : "m-auto max-h-[calc(100dvh-1rem-var(--ad-bottom,0px))] sm:max-h-[calc(100dvh-2rem-var(--ad-bottom,0px))]",
          "backdrop:bottom-[var(--ad-bottom,0px)] backdrop:bg-surface-page/70",
          maxWidth,
        )}
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onKeyDown={(e) => {
          // A popover inside wraps its own Tab (preventDefault); a nested dialog's keys bubble here
          // through React's tree but aren't ours.
          if (e.key !== "Tab" || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
          const controls = focusablesIn(e.currentTarget);
          if (!controls.length) return;
          const at = controls.indexOf(document.activeElement as HTMLElement);
          if (e.shiftKey && at <= 0) {
            e.preventDefault();
            controls[controls.length - 1].focus();
          } else if (!e.shiftKey && at === controls.length - 1) {
            e.preventDefault();
            controls[0].focus();
          }
        }}
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const b = e.currentTarget.getBoundingClientRect();
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) onClose();
        }}
      >
        <PortalHost container={host}>{children}</PortalHost>
      </dialog>
    </BodyPortal>
  );
};

/**
 * Header / scrolling body / footer layout for a dialog body. `toolbar` sits between the header and
 * the body and doesn't scroll (a search and filters over a long list); `bodyRef` is the scrolling body.
 * `actions`: icon buttons in the header, left of Close (e.g. "Clear all"). `hint`: an InfoHint after the title, kept
 * out of the dialog's accessible name (`id` names the dialog by the title text alone).
 */
export const DialogFrame: React.FC<{
  id: string;
  title: React.ReactNode;
  hint?: React.ReactNode;
  onClose: () => void;
  footer?: React.ReactNode;
  toolbar?: React.ReactNode;
  actions?: React.ReactNode;
  bodyRef?: React.Ref<HTMLDivElement>;
  children: React.ReactNode;
}> = ({ id, title, hint, onClose, footer, toolbar, actions, bodyRef, children }) => (
  // The gaps around the dialog: 1rem / 2rem when centred; `--dialog-top` + 0.5rem / 1rem for ModalDialog align="top";
  // minus the dialog's 1 px borders (border-box), or a long body scrolls the whole dialog by 2 px.
  <div className="flex max-h-[calc(100dvh-var(--dialog-top,0.5rem)-0.5rem-2px-var(--ad-bottom,0px))] flex-col sm:max-h-[calc(100dvh-var(--dialog-top,1rem)-1rem-2px-var(--ad-bottom,0px))]">
    <div className="flex items-center justify-between gap-3 border-b border-line py-3 pr-3 pl-4 sm:pl-5">
      <h2 className="flex min-w-0 items-center gap-2 text-title text-fg">
        <span id={id} className="flex min-w-0 items-center gap-2">
          {title}
        </span>
        {hint}
      </h2>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        <IconButton size="md" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <X />
        </IconButton>
      </div>
    </div>
    {toolbar && <div className="shrink-0 space-y-3 border-b border-line px-4 py-3 sm:px-5">{toolbar}</div>}
    <div ref={bodyRef} className="min-h-0 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
      {children}
    </div>
    {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 sm:px-5">{footer}</div>}
  </div>
);
