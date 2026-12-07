import { lazy, Suspense, useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Search, X } from "lucide-react";
import { cn, IconButton, Kbd, KitButton, KitInput, surface } from "../../components/ui";
import type { Shard } from "../../types/types";
import { loadSearchResults, prefetchSearch, searchOptionId, type SearchResultsReport } from "./searchLoader";
import { SEARCH_KEYSHORTCUTS, searchShortcutKeys } from "./useSearchShortcut";

// The global shard search (connected-site S-LINK-08; approved mockup /mockup/profile), one component for the header field,
// its phone panel and the narrow-bar popover. After Greenhouse's WikiSearch: a combobox with an icon, the shortcut hint and
// a clear button over one flat list ranked best first (SearchResults). ↑↓ move, Enter opens, Escape clears, then closes.
// Closing (Escape on an empty field, an outside press, Tab out, a pick, Cancel) is the caller's: it clears the text.
// The field is in the entry chunk; the list, the search core and the data come on first use (searchLoader.ts).

const SearchResults = lazy(() => loadSearchResults().then((m) => ({ default: m.SearchResults })));

const shortcutKeys = searchShortcutKeys(typeof navigator === "undefined" ? "" : navigator.platform);

const NO_RESULTS: SearchResultsReport = { shards: [] };

export interface ShardSearchBoxProps {
  query: string;
  onQuery: (query: string) => void;
  onPick: (shard: Shard) => void;
  /** Escape on an empty field, an outside press or Tab out (dropdown). The caller closes and clears. */
  onClose?: () => void;
  /** dropdown: the list floats under the field (desktop header); panel: it flows below (phone, popover). */
  variant?: "dropdown" | "panel";
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Take focus when shown: focus() on mount, and `data-autofocus` for a Popover (it focuses once placed). */
  autoFocus?: boolean;
  /** The Ctrl K hint while empty. */
  showKbd?: boolean;
  /** 44px field and rows, no key footer (no Escape key on phones). */
  touch?: boolean;
  /** Next to the field (phone: Cancel). */
  trailing?: ReactNode;
}

export const ShardSearchBox = ({
  query,
  onQuery,
  onPick,
  onClose,
  variant = "dropdown",
  className,
  inputRef,
  autoFocus,
  showKbd = true,
  touch,
  trailing,
}: ShardSearchBoxProps) => {
  const [report, setReport] = useState(NO_RESULTS);
  const [at, setAt] = useState(0);
  // A new query (typed, or set from outside) starts again at the best match.
  const [atQuery, setAtQuery] = useState(query);
  if (atQuery !== query) {
    setAtQuery(query);
    setAt(0);
    // Closed: the next search starts without the last one's rows.
    if (!query.trim()) setReport(NO_RESULTS);
  }
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(inputRef, () => input.current as HTMLInputElement, []);
  const open = query.trim().length > 0;
  const hits = open ? report.shards : NO_RESULTS.shards;
  const active = Math.min(at, Math.max(0, hits.length - 1));

  // Shown (the phone panel): take focus now. A caller that can, focuses it inside the tap itself, so the phone keyboard opens.
  useEffect(() => {
    if (!autoFocus) return;
    prefetchSearch();
    if (document.activeElement !== input.current) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // The dropdown closes on a press outside it.
  useEffect(() => {
    if (!open || variant !== "dropdown" || !onClose) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, variant, onClose]);

  return (
    <div
      ref={box}
      className={cn("relative min-w-0", className)}
      onBlur={(e) => {
        // Tab out of the header field closes it (a click outside is the pointerdown above).
        if (variant === "dropdown" && e.relatedTarget && !box.current?.contains(e.relatedTarget as Node)) onClose?.();
      }}
    >
      <div className="flex items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-meta" />
          <KitInput
            ref={input}
            type="search"
            role="combobox"
            aria-expanded={hits.length > 0}
            aria-controls={hits.length > 0 ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={hits[active] ? searchOptionId(listId, hits[active]) : undefined}
            aria-keyshortcuts={SEARCH_KEYSHORTCUTS}
            aria-label="Search shards"
            placeholder="Search shards"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            data-autofocus={autoFocus || undefined}
            data-shard-search
            value={query}
            onFocus={prefetchSearch}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt(Math.min(hits.length - 1, active + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt(Math.max(0, active - 1));
              } else if (e.key === "Enter" && hits[active]) {
                e.preventDefault();
                onPick(hits[active]);
              } else if (e.key === "Escape") {
                // Clears the text first; on an empty field it closes (the header field also lets go of focus; a panel's
                // owner puts focus back on what opened it). Handled here, so a popover around it doesn't close on the first Escape.
                e.preventDefault();
                e.stopPropagation();
                if (query) onQuery("");
                else {
                  if (variant === "dropdown") e.currentTarget.blur();
                  onClose?.();
                }
              }
            }}
            className={cn("w-full pl-8 [&::-webkit-search-cancel-button]:hidden", touch ? "h-11 pr-11" : cn("h-8", showKbd ? "pr-16" : "pr-8"))}
          />
          {!query && showKbd && !touch && (
            <span aria-hidden className="pointer-events-none absolute top-1/2 right-1.5 flex -translate-y-1/2 gap-0.5">
              <Kbd>{shortcutKeys[0]}</Kbd>
              <Kbd>{shortcutKeys[1]}</Kbd>
            </span>
          )}
          {query && (
            <IconButton
              aria-label="Clear the search"
              size={touch ? "touch" : "sm"}
              className="absolute top-1/2 right-0.5 -translate-y-1/2"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onQuery("");
                input.current?.focus();
              }}
            >
              <X />
            </IconButton>
          )}
        </div>
        {trailing}
      </div>
      {(open || autoFocus) && (
        <div
          className={cn(
            "min-w-0",
            open &&
              variant === "dropdown" &&
              cn(surface.raised, "kit-pop-in absolute top-full right-0 z-(--z-popover) mt-1 w-[max(100%,24rem)] max-w-[calc(100vw-1rem)] p-1"),
            open && variant === "panel" && "mt-2",
          )}
        >
          <Suspense
            fallback={
              open && (
                <p role="status" className="px-2 py-3 text-body text-fg-muted">
                  Loading shards…
                </p>
              )
            }
          >
            <SearchResults
              query={query}
              active={active}
              listId={listId}
              variant={variant}
              touch={touch}
              eager={autoFocus}
              onReport={setReport}
              onPick={onPick}
              onHover={setAt}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
};

/** Phones: Cancel next to the full-width field (there is no Escape key). */
export const CancelSearch = ({ onCancel }: { onCancel: () => void }) => (
  <KitButton variant="ghost" size="touch" className="-mr-1 shrink-0 px-3" onClick={onCancel}>
    Cancel
  </KitButton>
);
