import { useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Search, X } from "lucide-react";
import { cn, IconButton, Kbd, KitButton, KitInput, LinkButton, surface } from "../../components/ui";
import type { Shard } from "../../types/types";
import { getRarityColor, shardIconUrl } from "../../utilities";
import { highlightSegments, type ShardSearchHit } from "./shardSearch";
import { SEARCH_KEYSHORTCUTS, searchShortcutKeys } from "./useSearchShortcut";
import { prefetchShardSearch, useShardSearch } from "./useShardSearch";

// The global shard search (connected-site S-LINK-08; approved mockup /mockup/profile), one component for the header field,
// its phone panel and the narrow-bar popover. After Greenhouse's WikiSearch: a combobox with an icon, the shortcut hint and
// a clear button; one flat list ranked best first (rarity is the name's colour, the match is bold), the id on the right, a
// second line only when the match came from something other than the name (attribute title, old name, family), and the
// keys in a footer. ↑↓ move, Enter opens, Escape clears, then closes. "Nothing found" / loading / failed is a status line
// outside the listbox. Closing (Escape on an empty field, an outside press, Tab out, a pick, Cancel) is the caller's: it
// clears the text.

const LIMIT = 8;

const shortcutKeys = searchShortcutKeys(typeof navigator === "undefined" ? "" : navigator.platform);

const Highlight = ({
  text,
  hit,
  className,
  markClassName = "font-semibold text-fg",
}: {
  text: string;
  hit: ShardSearchHit | null;
  className?: string;
  markClassName?: string;
}) => (
  <span className={className}>
    {hit
      ? highlightSegments(text, hit.ranges).map((segment, i) =>
          segment.match ? (
            <b key={i} className={markClassName}>
              {segment.text}
            </b>
          ) : (
            <span key={i}>{segment.text}</span>
          ),
        )
      : text}
  </span>
);

/** A match that didn't come from the name says where it came from on a second line. */
const SECOND_LINE: ReadonlySet<ShardSearchHit["matchedOn"]> = new Set(["attribute", "internal", "family"]);

const Option = ({
  hit,
  id,
  active,
  touch,
  onPick,
  onHover,
}: {
  hit: ShardSearchHit;
  id: string;
  active: boolean;
  touch?: boolean;
  onPick: () => void;
  onHover: () => void;
}) => {
  const { shard, matchedOn } = hit;
  const ref = useRef<HTMLDivElement>(null);
  // Arrow keys keep the active option in view (the list scrolls on short screens).
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <div
      ref={ref}
      id={id}
      role="option"
      aria-selected={active}
      // The field keeps focus (and the phone keyboard stays up).
      onMouseDown={(e) => e.preventDefault()}
      // A moving pointer picks the row, not one the list merely appeared under (the arrow keys keep theirs).
      onMouseMove={active ? undefined : onHover}
      onClick={onPick}
      className={cn(
        "flex min-w-0 cursor-pointer items-center gap-2.5 rounded-control px-2 py-1 text-body",
        touch ? "min-h-12" : "min-h-10",
        active && "bg-surface-hover",
      )}
    >
      <img src={shardIconUrl(shard.id)} alt="" width={24} height={24} loading="lazy" className="size-6 shrink-0 object-contain" />
      <span className="min-w-0 flex-1">
        <Highlight
          text={shard.name}
          hit={matchedOn === "name" ? hit : null}
          className={cn("block truncate font-medium", getRarityColor(shard.rarity))}
          markClassName="font-bold"
        />
        {SECOND_LINE.has(matchedOn) && <Highlight text={hit.text} hit={hit} className="block truncate text-meta text-fg-meta" />}
      </span>
      <Highlight text={shard.id} hit={matchedOn === "id" ? hit : null} className="shrink-0 font-mono text-meta text-fg-meta" />
    </div>
  );
};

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
  const search = useShardSearch(query, { flat: true, limit: LIMIT, active: !!autoFocus });
  const [at, setAt] = useState(0);
  // A new query (typed, or set from outside) starts again at the best match.
  const [atQuery, setAtQuery] = useState(query);
  if (atQuery !== query) {
    setAtQuery(query);
    setAt(0);
  }
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(inputRef, () => input.current as HTMLInputElement, []);
  const term = search.query;
  const open = term.length > 0;
  const hits = search.status === "ready" ? search.hits : [];
  const active = Math.min(at, Math.max(0, hits.length - 1));
  const optionId = (hit: ShardSearchHit) => `${listId}-${hit.shard.id}`;

  // Shown (the phone panel): take focus now. A caller that can, focuses it inside the tap itself, so the phone keyboard opens.
  useEffect(() => {
    if (autoFocus && document.activeElement !== input.current) input.current?.focus({ preventScroll: true });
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

  const status =
    search.status === "loading" ? (
      "Loading shards…"
    ) : search.status === "error" ? (
      <>
        Couldn't load the shards. <LinkButton onClick={search.retry}>Try again</LinkButton>
      </>
    ) : open && hits.length === 0 ? (
      `No shard matches “${term}”`
    ) : null;

  const results = open && (
    <div
      className={cn(
        "min-w-0",
        variant === "dropdown"
          ? cn(surface.raised, "kit-pop-in absolute top-full right-0 z-(--z-popover) mt-1 w-[max(100%,24rem)] max-w-[calc(100vw-1rem)] p-1")
          : "mt-2",
      )}
    >
      {hits.length > 0 && (
        <div
          id={listId}
          role="listbox"
          aria-label="Matching shards"
          className={cn("scrollbar-dark overflow-y-auto overscroll-contain", variant === "dropdown" && "max-h-[min(26rem,55dvh)]")}
        >
          {hits.map((hit, i) => (
            <Option
              key={hit.shard.id}
              hit={hit}
              id={optionId(hit)}
              active={i === active}
              touch={touch}
              onPick={() => onPick(hit.shard)}
              onHover={() => setAt(i)}
            />
          ))}
        </div>
      )}
      {status && (
        <p role="status" className="px-2 py-3 text-body text-fg-muted">
          {status}
        </p>
      )}
      {hits.length > 0 && (!touch || search.total > hits.length) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-2 pt-1.5 pb-1 text-meta text-fg-meta">
          {search.total > hits.length && <span className="tabular-nums">{search.total - hits.length} more: keep typing</span>}
          {!touch && (
            <span className="ml-auto flex items-center gap-2">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> move
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Enter</Kbd> open
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Esc</Kbd> close
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );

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
            aria-activedescendant={hits[active] ? optionId(hits[active]) : undefined}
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
            onFocus={prefetchShardSearch}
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
                onPick(hits[active].shard);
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
      {results}
    </div>
  );
};

/** Phones: Cancel next to the full-width field (there is no Escape key). */
export const CancelSearch = ({ onCancel }: { onCancel: () => void }) => (
  <KitButton variant="ghost" size="touch" className="-mr-1 shrink-0 px-3" onClick={onCancel}>
    Cancel
  </KitButton>
);
