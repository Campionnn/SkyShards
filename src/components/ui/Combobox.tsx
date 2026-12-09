import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { cn } from "./cn";
import { KitInput } from "./kit";
import { Popover } from "./Popover";

// A type-ahead field with a suggestion list (docs/design-system/components.md "Combobox"; the Calculator mockup's
// rail/ShardCombobox.tsx, whose shard search stays with the calculator): role=combobox + a listbox in the kit Popover. The
// caller owns the query and the search (debounce, ranking, limit); this owns the keyboard: ↑ ↓ move (wrapping), Enter
// picks, Escape clears the query and then cancels, a press on the list keeps focus in the field.

type InputPassthrough = Pick<InputHTMLAttributes<HTMLInputElement>, "id" | "name" | "disabled" | "enterKeyHint" | "aria-describedby"> & {
  [key: `data-${string}`]: string | number | boolean | undefined;
};

export interface ComboboxProps<T> {
  /** The field's accessible name. */
  label: string;
  placeholder?: string;
  query: string;
  onQueryChange: (query: string) => void;
  /** The suggestions for `query` (already filtered and limited by the caller). */
  options: readonly T[];
  getKey: (option: T) => string;
  renderOption: (option: T, active: boolean) => ReactNode;
  onPick: (option: T) => void;
  /** Escape on an empty field, or leaving the field without a pick. */
  onCancel?: (how: "escape" | "blur") => void;
  /** Clears the query after a pick (default true: the field stays for the next one). */
  clearOnPick?: boolean;
  /** Shown when the search has settled with nothing (default: No matches for “q”). */
  emptyText?: (query: string) => ReactNode;
  /** The search is still running: an empty list stays closed instead of saying "no matches". */
  loading?: boolean;
  /** A leading icon inside the field (Search, Plus). */
  icon?: ReactNode;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  inputProps?: InputPassthrough;
  /** Names the list (default "Suggestions"). */
  listLabel?: string;
  /** The list's width in px (default: the field's, at least 300). */
  listWidth?: number;
  className?: string;
}

const assignRef = <T,>(ref: Ref<T> | undefined, value: T | null) => {
  if (typeof ref === "function") ref(value);
  else if (ref) ref.current = value;
};

export const Combobox = <T,>({
  label,
  placeholder,
  query,
  onQueryChange,
  options,
  getKey,
  renderOption,
  onPick,
  onCancel,
  clearOnPick = true,
  emptyText = (q) => `No matches for “${q}”`,
  loading = false,
  icon,
  autoFocus = false,
  inputRef,
  inputProps,
  listLabel = "Suggestions",
  listWidth,
  className,
}: ComboboxProps<T>) => {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(autoFocus);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const listId = useId();
  const input = useRef<HTMLInputElement | null>(null);
  /** Moved by the keyboard: scroll the active option into view (not on hover). */
  const keyed = useRef(false);

  // A field that opens focused (a row's picker) puts its caret after what was typed to open it.
  useEffect(() => {
    const el = input.current;
    if (!autoFocus || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  const q = query.trim();
  const shown = open && q !== "" && (options.length > 0 || !loading);
  const at = Math.min(active, Math.max(0, options.length - 1));
  const optionId = (i: number) => `${listId}-o${i}`;

  useEffect(() => {
    if (!keyed.current || !shown) return;
    keyed.current = false;
    document.getElementById(optionId(at))?.scrollIntoView({ block: "nearest" });
  });

  const pick = (option: T) => {
    onPick(option);
    if (clearOnPick) onQueryChange("");
    setActive(0);
  };

  return (
    <div ref={setAnchor} className={cn("relative min-w-0", className)}>
      {icon != null && (
        <span aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-meta [&>svg]:size-3.5">
          {icon}
        </span>
      )}
      <KitInput
        {...inputProps}
        ref={(el) => {
          input.current = el;
          assignRef(inputRef, el);
        }}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={shown && options.length > 0 ? optionId(at) : undefined}
        autoComplete="off"
        spellCheck={false}
        value={query}
        placeholder={placeholder}
        onChange={(e) => {
          onQueryChange(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          onCancel?.("blur");
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            if (!options.length) return;
            e.preventDefault();
            setOpen(true);
            keyed.current = true;
            setActive((at + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
          } else if (e.key === "Enter" && shown && options[at] !== undefined) {
            e.preventDefault();
            pick(options[at]);
          } else if (e.key === "Escape") {
            e.preventDefault();
            if (query) onQueryChange("");
            else onCancel?.("escape");
          }
        }}
        className={cn("w-full pointer-coarse:h-11", icon != null && "pl-8")}
      />
      <Popover
        anchor={anchor}
        open={shown}
        onClose={() => setOpen(false)}
        label={listLabel}
        initialFocus="none"
        width={listWidth ?? Math.max(anchor?.offsetWidth ?? 0, 300)}
      >
        {options.length ? (
          // mousedown keeps focus in the field (a press on the list or its scrollbar must not close it).
          <ul
            id={listId}
            role="listbox"
            aria-label={listLabel}
            onMouseDown={(e) => e.preventDefault()}
            className="scrollbar-dark max-h-96 overflow-y-auto overscroll-contain"
          >
            {options.map((option, i) => (
              <li
                key={getKey(option)}
                id={optionId(i)}
                role="option"
                aria-selected={i === at}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(option)}
                className={cn(
                  "flex min-w-0 cursor-pointer items-center gap-2 rounded-inner px-2 py-1 transition-colors duration-(--duration-hover) pointer-coarse:min-h-11",
                  i === at && "bg-surface-hover",
                )}
              >
                {renderOption(option, i === at)}
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="px-2 py-1.5 text-secondary text-fg-meta">
            {emptyText(q)}
          </p>
        )}
      </Popover>
    </div>
  );
};
