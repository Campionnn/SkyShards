import { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { DialogFrame, KitInput, KitLabel, ModalDialog, Pill } from "../../../components/ui";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { useCalculator } from "../context";
import { plural } from "../format";
import { Label } from "./RowParts";
import { viewWays } from "./ways";
import { WaysEntryList } from "./WaysGroupList";
import { groupWays, waysEntries } from "./waysGroups";
import { EachText, WayEquation } from "./WaysParts";

// Variant B of the grouped ways (owner 2026-12-09: "try both"): the old Alternative Recipes dialog on the kit — title
// "Alternative Recipes for <Shard>", the search "Search by input shard name or family...", the way in use, farming / buying,
// then every group ("Alligator (67 recipes)") with its best other way, the whole-plan delta, Use this (pins and closes) and a
// partner picker; the old footer. Opened from the inspector's "All N groups" (?ways=dialog); Escape and ✕ close it, focus
// goes back.

/** The search takes the first focus on a mouse (a phone's keyboard would cover the list). */
const finePointer = () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

export const WaysDialog = ({ shard, raw, onClose }: { shard: string; raw: readonly RecipeOptionCost[]; onClose: () => void }) => {
  const { byId } = useCalculator();
  const id = useId();
  const [query, setQuery] = useState("");
  const grouped = useMemo(() => groupWays(raw, (shardId) => byId.get(shardId), query), [raw, byId, query]);
  const ways = viewWays(raw);
  const searching = query.trim() !== "";
  const entries = waysEntries(grouped);
  const recipes = grouped.groups.reduce((sum, group) => sum + group.options.length, 0);
  // Farming / buying counts in the footer also when it is the way in use (shown under "In this plan").
  const direct = grouped.direct ?? (!searching && ways?.direct?.isCurrent ? ways.direct : null);
  const impossible = ways?.impossible ?? 0;

  return (
    <ModalDialog labelledBy={id} onClose={onClose} maxWidth="max-w-3xl" align="top">
      <DialogFrame
        id={id}
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            Alternative Recipes
            <span className="flex min-w-0 items-center gap-1 text-body font-normal text-fg-muted">
              <span>for</span>
              <Label id={shard} interactive truncate />
            </span>
          </span>
        }
        onClose={onClose}
        toolbar={
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-meta" />
            <KitInput
              type="search"
              {...(finePointer() ? { "data-autofocus": true } : {})}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by input shard name or family..."
              aria-label="Search by input shard name or family"
              className="w-full pl-8 pointer-coarse:h-11"
            />
          </div>
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 text-secondary text-fg-muted">
            <span>Recipes grouped by most common input • Best options shown first</span>
            <span className="tabular-nums">
              {direct ? "1 direct + " : ""}
              {plural(recipes, "fusion recipe")}
              {searching && " (filtered)"}
            </span>
          </div>
        }
      >
        {/* The way in use (each group shows its best other way; the partner lists mark this one "Current"). */}
        {!searching && ways?.current && (
          <section className="space-y-1 border-b border-line pb-3">
            <KitLabel>In this plan</KitLabel>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <WayEquation option={ways.current} shard={shard} />
              <EachText option={ways.current} className="text-meta" />
              <Pill tone="select" className="ml-auto">
                Current
              </Pill>
            </div>
          </section>
        )}
        {entries.length === 0 ? (
          <p className="py-8 text-center text-secondary text-fg-muted">
            {searching ? `No alternatives found matching “${query.trim()}”` : "No alternatives found"}
          </p>
        ) : (
          <WaysEntryList shard={shard} entries={entries} layout="dialog" onUsed={onClose} />
        )}
        {impossible > 0 && !searching && <p className="text-meta text-fg-meta">{plural(impossible, "other way")} can’t be made with your settings.</p>}
      </DialogFrame>
    </ModalDialog>
  );
};
