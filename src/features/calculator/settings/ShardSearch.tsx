import { useEffect, useState, type ReactNode, type Ref } from "react";
import { Combobox } from "../../../components/ui";
import { DataService } from "../../../services";
import type { Shard } from "../../../types/types";
import { ShardLabel } from "../../shard/ShardLabel";
import { useCalculator } from "../context";
import { SUGGESTION_LIMIT, suggestionRate } from "./values";

// The shard type-ahead behind "Add a shard" and a target row's change picker, on the kit Combobox. Today's search
// (ShardAutocomplete, name-only: names first, then the attribute title / description when no name matches, so "Nature
// Elemental" finds Grove Elemental), 100 ms after the last key, at most 10; a late answer for an older query is ignored.
// Each suggestion: icon + name, family · type, and the player's own rate (Ironman) or price (Normal) from the shown result.

interface Found {
  query: string;
  shards: Shard[];
}

interface ShardSearchProps {
  /** The field's accessible name. */
  label: string;
  placeholder: string;
  /** Shard ids not to suggest (the targets already listed). */
  skip: ReadonlySet<string>;
  onPick: (shard: Shard) => void;
  /** Escape on an empty field, or leaving it without a pick. */
  onCancel?: (how: "escape" | "blur") => void;
  initialQuery?: string;
  autoFocus?: boolean;
  icon: ReactNode;
  /** `data-target-search`: the column's main "Add a shard" field (scripts and the phone bar's "Targets ↑" find it). */
  targetSearch?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
}

export const ShardSearch = ({
  label,
  placeholder,
  skip,
  onPick,
  onCancel,
  initialQuery = "",
  autoFocus,
  icon,
  targetSearch,
  inputRef,
  className,
}: ShardSearchProps) => {
  const { outcome, ironManView } = useCalculator();
  const [query, setQuery] = useState(initialQuery);
  const [found, setFound] = useState<Found>({ query: "", shards: [] });

  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let live = true;
    const timer = window.setTimeout(() => {
      DataService.getInstance()
        .searchShardsByNameOnly(q)
        .then((shards) => live && setFound({ query: q, shards }))
        .catch(() => live && setFound({ query: q, shards: [] }));
    }, 100);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [q]);

  // The last answer stays up while the next one is on its way (no flicker between keys).
  const options = q ? found.shards.filter((s) => !skip.has(s.id)).slice(0, SUGGESTION_LIMIT) : [];
  const rates = outcome?.data.shards;

  return (
    <Combobox<Shard>
      label={label}
      placeholder={placeholder}
      query={query}
      onQueryChange={setQuery}
      options={options}
      getKey={(shard) => shard.id}
      loading={found.query !== q}
      onPick={onPick}
      onCancel={onCancel}
      emptyText={(text) => `No shard matches “${text}”`}
      listLabel="Matching shards"
      icon={icon}
      autoFocus={autoFocus}
      inputRef={inputRef}
      inputProps={{ "data-target-search": targetSearch || undefined, enterKeyHint: "done" }}
      className={className}
      renderOption={(shard) => {
        const rate = suggestionRate(rates?.[shard.id]?.rate, ironManView);
        return (
          <>
            <span className="min-w-0 flex-1">
              <ShardLabel shard={shard} interactive={false} truncate />
              <span className="block truncate pl-6.5 text-meta text-fg-meta">
                {shard.family && shard.family !== "Unknown Family" ? `${shard.family} · ${shard.type}` : shard.type}
              </span>
            </span>
            {rate && <span className="shrink-0 self-start pt-0.5 text-meta text-fg-muted tabular-nums">{rate}</span>}
          </>
        );
      }}
    />
  );
};
