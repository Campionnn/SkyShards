// Class recipes shared by the dialogs in this folder (P2.9 theme pass; docs/design-system/). Full literal
// strings only: Tailwind emits what it finds verbatim.

/** A whole-row choice inside a dialog (Welcome's profiles, Copy Tree's formats, a recipe option). */
export const OPTION_ROW =
  "focus-ring flex w-full cursor-pointer items-center justify-between gap-3 rounded-control border border-line bg-surface-card p-3 text-left transition-colors duration-(--duration-hover) hover:border-line-strong hover:bg-surface-hover disabled:cursor-default";

/** A static row or tile inside a dialog (an override, a breakdown entry): the same box, no hover. */
export const STATIC_ROW = "rounded-control border border-line bg-surface-card";

/** The centred line(s) a list shows when it has nothing to show. */
export const EMPTY_STATE = "py-10 text-center text-body text-fg-muted";

/** A quantity in front of a shard name ("24x"). */
export const QTY = "text-secondary tabular-nums text-fg-body";
