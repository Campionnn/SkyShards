import { useEffect, useId, useState, type Ref } from "react";
import { LayoutGrid, Search } from "lucide-react";
import { Combobox, IconButton, cn } from "../../components/ui";
import { DataService } from "../../services/dataService";
import type { Shard } from "../../types/types";
import { ShardLabel } from "../shard/ShardLabel";
import { familyLine } from "./browse";

// One of the bar's two shard fields (INPUT SHARD | OUTPUT SHARD) on the kit Combobox: today's search (name-only: names
// first, then the attribute title / description; 100 ms after the last key, at most 10 suggestions). The picked shard is
// the field's value, at once after a pick (selected, so typing replaces it); focusing the field selects it, leaving it
// without a pick puts the name back. ⊞ "Browse all shards" (today's) sits in the field: a pointer target, not a Tab stop;
// keyboards press Alt+↓ on a field with nothing to suggest (with suggestions Alt+↓ is the combobox's own key). Phones drop
// the search icon so the placeholder fits beside ⊞.

const SUGGESTIONS = 10;

interface Found {
  query: string;
  shards: Shard[];
}

export const ShardField = ({
  id,
  label,
  current,
  onPick,
  onBrowse,
  inputRef,
  className,
}: {
  id: string;
  /** The field's name ("Input Shard" / "Output Shard"). */
  label: string;
  /** The picked shard's name on this side. */
  current: string | null;
  onPick: (shard: Shard) => void;
  onBrowse: () => void;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
}) => {
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found>({ query: "", shards: [] });
  const hintId = useId();
  const q = editing ? query.trim() : "";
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
  const options = q ? found.shards.slice(0, SUGGESTIONS) : [];

  return (
    <div
      className={cn("relative min-w-0", className)}
      data-recipes-field={id}
      onFocus={(e) => {
        // The field keeps the picked name; focusing selects it, so typing starts a new search.
        const field = e.target;
        if (field instanceof HTMLInputElement && !editing) requestAnimationFrame(() => document.activeElement === field && field.select());
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEditing(false);
      }}
      onKeyDown={(e) => {
        // With nothing to suggest, the list behind Alt+↓ is every shard: Browse all shards.
        if (e.altKey && e.key === "ArrowDown" && options.length === 0) {
          e.preventDefault();
          onBrowse();
        }
      }}
    >
      <span id={hintId} className="sr-only">
        Type to search, or Alt+Down to browse all shards
      </span>
      <Combobox<Shard>
        label={label}
        placeholder="Search for a shard..."
        query={editing ? query : (current ?? "")}
        onQueryChange={(text) => {
          setEditing(true);
          setQuery(text);
        }}
        options={options}
        getKey={(shard) => shard.id}
        loading={editing ? found.query !== q : true}
        clearOnPick={false}
        onPick={(shard) => {
          onPick(shard);
          // The picked name shows in the field at once, selected: typing replaces it.
          setEditing(false);
          setQuery("");
          requestAnimationFrame(() => {
            const field = document.activeElement;
            if (field instanceof HTMLInputElement && field.getAttribute("role") === "combobox") field.select();
          });
        }}
        emptyText={(text) => `No shard matches “${text}”`}
        listLabel="Matching shards"
        icon={<Search className="size-3.5" />}
        inputRef={inputRef}
        inputProps={{ id, enterKeyHint: "done", "aria-describedby": hintId }}
        className="[&_input]:pr-9 pointer-coarse:[&_input]:pl-2.5 pointer-coarse:[&>span[aria-hidden]]:hidden"
        renderOption={(shard) => (
          <span className="min-w-0 flex-1">
            <ShardLabel shard={shard} interactive={false} truncate />
            <span className="block truncate pl-6.5 text-meta text-fg-meta">{familyLine(shard)}</span>
          </span>
        )}
      />
      <IconButton
        tabIndex={-1}
        aria-label="Browse all shards"
        title="Browse all shards (Alt+↓)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onBrowse}
        className="absolute top-1/2 right-0.5 size-7 -translate-y-1/2"
      >
        <LayoutGrid />
      </IconButton>
    </div>
  );
};
