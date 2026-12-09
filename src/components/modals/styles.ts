// Class recipes shared by the dialogs in this folder (P2.9 theme pass; docs/design-system/). Full literal
// strings only: Tailwind emits what it finds verbatim.

/** A whole-row choice inside a dialog (Welcome's profiles, Copy Tree's formats, a recipe option). */
export const OPTION_ROW =
  "focus-ring flex w-full cursor-pointer items-center justify-between gap-3 rounded-control border border-line bg-surface-card p-3 text-left transition-colors duration-(--duration-hover) hover:border-line-strong hover:bg-surface-hover disabled:cursor-default";

/**
 * A row's main button when the row also holds other controls (a link, an action): the button's ::after covers the row, so
 * a press anywhere on it is the button's, and its focus ring outlines the row; nothing is nested. The row is `relative`
 * (`OPTION_CARD`, or a `relative` row); put the other controls after the button in `relative` / `hit-area` boxes so they
 * sit on top. Mark the button `data-stretched` (the row's hover keys off it).
 */
export const STRETCHED_BUTTON =
  "cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-control focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-solid focus-visible:after:outline-focus";

/** `OPTION_ROW`'s look for a row that holds a `STRETCHED_BUTTON` and other controls (Copy Tree's formats + their links). */
export const OPTION_CARD =
  "relative flex w-full items-center justify-between gap-3 rounded-control border border-line bg-surface-card p-3 transition-colors duration-(--duration-hover) has-[[data-stretched]:hover]:border-line-strong has-[[data-stretched]:hover]:bg-surface-hover";

/** A static row or tile inside a dialog (an override, a breakdown entry): the same box, no hover. */
export const STATIC_ROW = "rounded-control border border-line bg-surface-card";

/** The centred line(s) a list shows when it has nothing to show. */
export const EMPTY_STATE = "py-10 text-center text-body text-fg-muted";

/** A quantity in front of a shard name ("24x"). */
export const QTY = "text-secondary tabular-nums text-fg-body";
