// Class strings shared by Prose and the blocks that sit inside a content page (the About contact rows, the Not found page).

/** A link in running text: go-fg, underlined; hover brightens it to fg with a full-strength underline. */
export const PROSE_LINK =
  "focus-ring rounded-inner text-go-fg underline decoration-go-fg/45 underline-offset-[3px] transition-colors duration-(--duration-hover) hover:text-fg hover:decoration-go-fg";

/** An external link's "↗" (a pseudo-element: it never wraps onto a line of its own; empty alt text for screen readers). */
export const PROSE_EXTERNAL = "after:ml-0.5 after:text-fg-meta after:content-['↗'_/_'']";

/** Inline code (a path, a value): a well chip in mono, a size below the prose so it sits in the 28 px line; a chip that
 *  wraps gets its edges on each line (box-decoration-clone). */
export const PROSE_CODE = "rounded-inner border border-line bg-surface-well box-decoration-clone px-1 py-px font-mono text-body break-words text-fg";

/**
 * Above an h2 that follows other content: a hairline and room. The chapter signal of a long page (the Guide: 10 h2s, 23
 * h3s), on top of the h2's 18 px.
 */
export const PROSE_SECTION = "mt-10 border-t border-line pt-6";

/**
 * The measure every content page's text keeps to: 36 rem (576 px) of text-prose (Inter 15 px, ~7.2 px a character) ≈ 80
 * characters a line at most — the widest that passes the detector's line-length check on Guide, About and Privacy at every
 * width (37 rem: Privacy at 1920 fails; 68ch = 643 px renders 86–94). rem, so it follows browser zoom and text size.
 */
export const PROSE_MAX_W = "max-w-[36rem]";
