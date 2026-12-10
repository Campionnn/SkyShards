import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEvent, ReactNode, Ref } from "react";
import { Pencil, X } from "lucide-react";
import { cn } from "./cn";
import { KitTooltip } from "./Hint";
import { IconButton } from "./kit";

// Buttons for rows, chips and inline values (docs/design-system/components.md "Row buttons"; audit-2 P2-7: the mockup's
// hand-made buttons, now kit pieces): ListRowButton (a whole list row), ChipButton (the "68 other ways · +7 sec" chip),
// RemovableChip (a pinned recipe with ✕), EditableValueButton (a value with a pencil that turns into its picker).

type DataAttributes = { [key: `data-${string}`]: string | number | boolean | undefined };

export type ListRowButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  DataAttributes & {
    /** The selected / current row: the select tint and a bar on its left edge. */
    selected?: boolean;
    ref?: Ref<HTMLButtonElement>;
  };

/**
 * A full-width list row that is one button (a "Fuse in this order" step, a result row): hover, the inset focus ring (rows
 * sit edge to edge), 36 px (44 on touch). Lay out its content inside (`gap-2.5`, a flex row). Spread `useRovingFocus`'s item
 * props on it for one Tab stop.
 */
export const ListRowButton = ({ selected = false, className, children, type = "button", ref, ...rest }: ListRowButtonProps) => (
  <button
    ref={ref}
    type={type}
    {...rest}
    className={cn(
      "focus-ring-inset relative flex min-h-9 w-full cursor-pointer gap-2.5 rounded-control p-1.5 text-left transition-colors duration-(--duration-hover) pointer-coarse:min-h-11 pointer-coarse:py-2.5 disabled:cursor-default disabled:opacity-40",
      selected ? "bg-select/10" : "enabled:hover:bg-surface-hover/50",
      className,
    )}
  >
    {selected && <span aria-hidden className="pointer-events-none absolute inset-y-1 left-0 w-0.5 rounded-full bg-select" />}
    {children}
  </button>
);

export type ChipTone = "neutral" | "gain";

const CHIP = {
  base: "hit-area relative inline-flex h-6 shrink-0 items-center gap-2 whitespace-nowrap rounded-inner border px-1.5 text-meta font-medium transition-colors duration-(--duration-hover) pointer-coarse:h-11 pointer-coarse:px-2.5",
  selected: "border-select/60 bg-select/15 text-select-fg",
  neutral: "border-line-strong bg-surface-well text-fg-muted hover:border-line-control hover:text-fg-body",
  gain: "border-gain/40 bg-gain/10 text-gain hover:border-gain/60",
} as const;

type ChipBase = {
  /** Its target is open (the inspector of that row). */
  selected?: boolean;
  /** `gain`: the whole chip says "a cheaper way exists"; colour only a delta inside instead with `text-gain`. */
  tone?: ChipTone;
  children: ReactNode;
  className?: string;
};

export type ChipButtonProps = ChipBase &
  (
    | ({ as?: "button"; ref?: Ref<HTMLButtonElement> } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> & DataAttributes)
    | ({ as: "span" } & Omit<HTMLAttributes<HTMLSpanElement>, "children" | "className"> & DataAttributes)
  );

/**
 * A small bordered chip that opens something ("68 other ways  +7 sec"): 24 px (44 on touch). `as="span"` is the decorative
 * mode for a chip inside a focusable row (a treeitem): aria-hidden, no Tab stop, a pointer shortcut only — the row's Enter
 * and its description carry the same for keyboards and screen readers. Stop the click's propagation in `onClick` there.
 */
export const ChipButton = (props: ChipButtonProps) => {
  if (props.as === "span") {
    const { as, selected = false, tone = "neutral", className, children, ...rest } = props;
    void as; // not a DOM attribute
    return (
      <span aria-hidden {...rest} className={cn(CHIP.base, rest.onClick && "cursor-pointer", selected ? CHIP.selected : CHIP[tone], className)}>
        {children}
      </span>
    );
  }
  const { as, selected = false, tone = "neutral", className, children, type = "button", ...rest } = props;
  void as;
  return (
    <button
      type={type}
      {...rest}
      className={cn(CHIP.base, "focus-ring cursor-pointer disabled:pointer-events-none disabled:opacity-40", selected ? CHIP.selected : CHIP[tone], className)}
    >
      {children}
    </button>
  );
};

export interface RemovableChipProps {
  /** What the chip shows ("Caiman ← 2x Alligator + 5x Ghost"). */
  children: ReactNode;
  /** Pressing the chip's text (inspect it); without it the text is static. */
  onClick?: () => void;
  /** The text button's name when its content isn't enough ("Caiman: pinned recipe, show other ways"). */
  label?: string;
  onRemove: () => void;
  /** The ✕'s name ("Unpin Caiman"). */
  removeLabel: string;
  /** The select tint: a chosen thing (a pinned recipe), or the one being inspected. */
  selected?: boolean;
  className?: string;
}

/** A chip with its own ✕ (a pinned recipe in the Pinned bar, a filter): two buttons side by side, never nested. */
export const RemovableChip = ({ children, onClick, label, onRemove, removeLabel, selected = false, className }: RemovableChipProps) => (
  <span
    className={cn(
      "inline-flex min-h-7 max-w-full items-center gap-0.5 rounded-control border py-0.5 pr-0.5 pl-2 transition-colors duration-(--duration-hover)",
      selected ? "border-select/40 bg-select/10" : "border-line-strong bg-surface-well",
      onClick &&
        (selected
          ? "has-[[data-chip-main]:hover]:border-select/70 has-[[data-chip-main]:hover]:bg-select/15"
          : "has-[[data-chip-main]:hover]:border-line-control has-[[data-chip-main]:hover]:bg-surface-hover"),
      className,
    )}
  >
    {onClick ? (
      <button type="button" data-chip-main onClick={onClick} aria-label={label} className="hit-area focus-ring min-w-0 cursor-pointer rounded-inner text-left">
        {children}
      </button>
    ) : (
      <span className="min-w-0">{children}</span>
    )}
    <IconButton aria-label={removeLabel} onClick={onRemove} className="size-6">
      <X />
    </IconButton>
  </span>
);

export interface EditableValueButtonProps extends DataAttributes {
  /** The value as it shows (a ShardLabel, a number). */
  children: ReactNode;
  /** The button's name and tooltip ("Change Tiamat"). */
  label: string;
  /** The tooltip's second line ("Pick another shard for this row"). */
  hint?: ReactNode;
  onClick: () => void;
  /** A printable key pressed on it (start the picker with that letter, as typing into a field would). */
  onTypeKey?: (key: string) => void;
  /** Layout of the wrapper (`min-w-0 flex-1` in a row); the button fills it. */
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * A value with a visible pencil that turns into its editor or picker when pressed (a target row's shard → the shard search).
 * Not a field, so it doesn't read as a second input. 32 px (44 on touch), taller when its value wraps. The caller swaps it for the picker (focused) and
 * back on Escape / blur, returning focus to it; no aria-haspopup (it is replaced, nothing pops up from it).
 */
export const EditableValueButton = ({ children, label, hint, onClick, onTypeKey, className, ref, ...rest }: EditableValueButtonProps) => {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!onTypeKey || e.key.length !== 1 || e.key === " " || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    onTypeKey(e.key);
  };
  return (
    <KitTooltip label={label} hint={hint} className={cn("min-w-0", className)}>
      <button
        ref={ref}
        type="button"
        {...rest}
        aria-label={label}
        onClick={onClick}
        onKeyDown={onKeyDown}
        // min-h: a value that wraps (ShardLabel `wrap`) grows the button; one line stays 32 px (44 on touch).
        className="group/edit focus-ring -ml-1 flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-control px-1 py-0.5 text-left transition-colors duration-(--duration-hover) hover:bg-surface-hover pointer-coarse:min-h-11"
      >
        {children}
        <Pencil aria-hidden className="size-3 shrink-0 text-fg-meta transition-colors duration-(--duration-hover) group-hover/edit:text-fg-body" />
      </button>
    </KitTooltip>
  );
};
