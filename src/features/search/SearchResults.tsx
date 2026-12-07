import { useEffect, useRef } from "react";
import { cn, Kbd, LinkButton } from "../../components/ui";
import type { Shard } from "../../types/types";
import { getRarityColor, shardIconUrl } from "../../utilities";
import { highlightSegments, type ShardSearchHit } from "./shardSearch";
import { SEARCH_RESULT_LIMIT, searchOptionId, type SearchResultsReport } from "./searchLoader";
import { useShardSearch } from "./useShardSearch";

// The header search's list (connected-site S-LINK-08), loaded with the search core when the search is first used
// (searchLoader.ts). One flat list ranked best first: the name in its rarity colour with the match bold, the id on the
// right, a second line only when the match came from something other than the name (attribute title, old name, family),
// "N more: keep typing" and the keys in a footer. Loading / failed / nothing found is a status line outside the listbox.
// The field (ShardSearchBox) owns focus, the active row and the keys; this reports the rows it shows back to it.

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

export interface SearchResultsProps {
  query: string;
  /** The active row (the field's ↑↓). */
  active: number;
  listId: string;
  variant: "dropdown" | "panel";
  touch?: boolean;
  /** Load the data even while the query is empty (a panel just opened). */
  eager?: boolean;
  onReport: (report: SearchResultsReport) => void;
  onPick: (shard: Shard) => void;
  onHover: (index: number) => void;
}

export const SearchResults = ({ query, active, listId, variant, touch, eager, onReport, onPick, onHover }: SearchResultsProps) => {
  const search = useShardSearch(query, { flat: true, limit: SEARCH_RESULT_LIMIT, active: eager });
  const hits = search.status === "ready" ? search.hits : [];
  const open = search.query.length > 0;

  useEffect(() => {
    onReport({ shards: search.status === "ready" ? search.hits.map((hit) => hit.shard) : [] });
  }, [search, onReport]);

  if (!open) return null;

  const status =
    search.status === "loading" ? (
      "Loading shards…"
    ) : search.status === "error" ? (
      <>
        Couldn't load the shards. <LinkButton onClick={search.retry}>Try again</LinkButton>
      </>
    ) : hits.length === 0 ? (
      `No shard matches “${search.query}”`
    ) : null;

  return (
    <>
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
              id={searchOptionId(listId, hit.shard)}
              active={i === Math.min(active, hits.length - 1)}
              touch={touch}
              onPick={() => onPick(hit.shard)}
              onHover={() => onHover(i)}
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
    </>
  );
};
