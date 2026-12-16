import { useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { cn, DialogFrame, InfoHint, KitInput, KitLabel, ModalDialog, Pill } from "../../../components/ui";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { useCalculator } from "../context";
import { costText, plural } from "../format";
import { Label } from "./RowParts";
import { viewWays } from "./ways";
import { WaysEntryList } from "./WaysGroupList";
import { groupWays, waysCount, waysEntries } from "./waysGroups";
import { EachText, TotalText, WayEquation } from "./WaysParts";

// "All N groups" (the inspector's button, a row's "All other ways…"): the old Alternative Recipes dialog on the kit, the
// judge's pick over an in-place list (2026-12-09, research/calculator-revamp/followup/ways-judge.md). Title "Alternative
// Recipes for <Shard>", the search "Search by input shard name or family...", In this plan (the way in use and the plan's
// total, the reference for every "+x on the whole plan"), farming / buying, then every group ("Alligator (67 recipes)") with
// its best other way: partner picker, whole-plan delta, Use this (pins, closes; focus then lands on "Use the cheapest again").
// The old footer; on phones only its count (the sentence is the title's hint). It keeps its height while a search narrows it.

/** The search takes the first focus on a mouse (a phone's keyboard would cover the list). */
const finePointer = () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

const ABOUT = "Recipes grouped by most common input • Best options shown first";

export const WaysDialog = ({ shard, raw, need, onClose }: { shard: string; raw: readonly RecipeOptionCost[]; need: number; onClose: () => void }) => {
  const { byId, outcome, ironManView } = useCalculator();
  const id = useId();
  const [query, setQuery] = useState("");
  const all = useMemo(() => groupWays(raw, (shardId) => byId.get(shardId)), [raw, byId]);
  const grouped = useMemo(() => (query.trim() ? groupWays(raw, (shardId) => byId.get(shardId), query) : all), [raw, byId, query, all]);
  const ways = viewWays(raw);
  const searching = query.trim() !== "";
  const entries = waysEntries(grouped);
  // One count for the chip, the inspector and here: the other ways (farming / buying and every recipe but the one in use).
  const total = ways?.others.length ?? waysCount(all);
  const listed = waysCount(grouped);
  const impossible = ways?.impossible ?? 0;
  const count = searching ? `${listed.toLocaleString("en-US")} of ${plural(total, "other way")}` : plural(total, "other way");

  // Its height before the first search: kept while a search narrows the list (a partner list stays inside it).
  const body = useRef<HTMLDivElement>(null);
  const [minHeight, setMinHeight] = useState<number | undefined>(undefined);
  const search = (next: string) => {
    const el = body.current;
    if (minHeight === undefined && el) {
      const style = getComputedStyle(el);
      setMinHeight(el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
    }
    setQuery(next);
  };

  return (
    <ModalDialog labelledBy={id} onClose={onClose} maxWidth="max-w-3xl" align="top">
      <DialogFrame
        id={id}
        bodyRef={body}
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            Alternative Recipes
            <span className="flex min-w-0 items-center gap-1 text-body font-normal text-fg-muted">
              <span>for</span>
              <Label id={shard} interactive truncate />
            </span>
          </span>
        }
        hint={
          <span className="sm:hidden">
            <InfoHint title="Alternative Recipes" guide="other-ways">
              {ABOUT}
            </InfoHint>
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
              onChange={(e) => search(e.target.value)}
              placeholder="Search by input shard name or family..."
              aria-label="Search by input shard name or family"
              className="w-full pl-8 pointer-coarse:h-11"
            />
          </div>
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 text-secondary text-fg-muted">
            <span className="hidden sm:inline">{ABOUT}</span>
            <span className="tabular-nums" aria-live="polite">
              {count}
            </span>
          </div>
        }
      >
        <div className="space-y-4" style={searching && minHeight ? { minHeight } : undefined}>
          {/* The way in use and the plan's total (each group shows its best other way; the partner lists mark this one "Current"). */}
          {!searching && ways?.current && (
            <section className="space-y-1 border-b border-line pb-3">
              <KitLabel
                actions={
                  outcome && (
                    <span className="text-meta text-fg-meta">
                      {ironManView ? "Total Time" : "Total Cost"}{" "}
                      <span className={cn("tabular-nums", ironManView ? "text-time" : "text-coin")}>{costText(outcome.result.totalTime, ironManView)}</span>
                    </span>
                  )
                }
              >
                In this plan
              </KitLabel>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <WayEquation option={ways.current} shard={shard} />
                <span className="ml-auto flex items-center gap-3">
                  <span className="flex flex-col items-end text-meta leading-tight">
                    <EachText option={ways.current} />
                    <TotalText option={ways.current} need={need} />
                  </span>
                  <Pill tone="select">Current</Pill>
                </span>
              </div>
            </section>
          )}
          {entries.length === 0 ? (
            <p className="py-8 text-center text-secondary text-fg-muted">
              {searching ? `No alternatives found matching “${query.trim()}”` : "No alternatives found"}
            </p>
          ) : (
            <WaysEntryList shard={shard} entries={entries} layout="dialog" need={need} onUsed={onClose} />
          )}
          {impossible > 0 && !searching && <p className="text-meta text-fg-meta">{plural(impossible, "other way")} can’t be made with your settings.</p>}
        </div>
      </DialogFrame>
    </ModalDialog>
  );
};
