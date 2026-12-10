import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { cn, IconButton, InfoHint, KitInput, KitLabel, KitTooltip, LinkButton, Pill, surface } from "../../../components/ui";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { useCalculator } from "../context";
import { plural } from "../format";
import { PinChip } from "./PinnedBar";
import { Label } from "./RowParts";
import { pricedShards, usageOf } from "./rows";
import { useTreeState } from "./treeState";
import { viewWays } from "./ways";
import { useDontUseInventory } from "./waysActions";
import { WaysDialog } from "./WaysDialog";
import { WaysEntryList } from "./WaysGroupList";
import { groupWays, waysEntries } from "./waysGroups";
import { EachText, WayEquation } from "./WaysParts";
import { WAYS_VARIANT } from "./waysVariant";

// The inspector (mockup-spec §3; grouped ways since 2026-12-09): one body in two homes. Below 69 rem of content a panel under
// the row it was opened from (top 3 entries); from 69 rem the right rail (top 5; with nothing selected it inspects the
// target). In this plan (the way per fusion), Other ways grouped by their shared input (WaysGroupList: farming first, then
// the groups by their whole-plan delta, each with a partner picker and Use this → pin → recalculation → a toast with Undo),
// All N groups, Farm / Buy instead, Don't use my inventory for this. All N groups: variant A lists every group in place with
// the old dialog's search; variant B (?ways=dialog, dev; top 3 in both homes) opens the Alternative Recipes dialog.

/** Every entry, in place (All N groups), with the old Alternative Recipes search; the row panel scrolls it on its own. */
const AllGroups = ({ shard, raw, scroll }: { shard: string; raw: readonly RecipeOptionCost[]; scroll: boolean }) => {
  const { labels, byId } = useCalculator();
  const [query, setQuery] = useState("");
  const entries = useMemo(() => waysEntries(groupWays(raw, (id) => byId.get(id), query)), [raw, byId, query]);
  const impossible = viewWays(raw)?.impossible ?? 0;
  const name = labels[shard]?.name ?? shard;
  return (
    <div className="space-y-2">
      <KitInput
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by input shard name or family..."
        aria-label={`Search the ways to make ${name} by input shard name or family`}
        className="w-full pointer-coarse:h-11"
      />
      {entries.length === 0 ? (
        <p className="text-secondary text-fg-meta">No alternatives found matching “{query.trim()}”</p>
      ) : (
        <WaysEntryList
          shard={shard}
          entries={entries}
          layout="inspector"
          className={cn(scroll && "scrollbar-dark max-h-96 overflow-y-auto overscroll-contain pr-1")}
        />
      )}
      {impossible > 0 && <p className="text-meta text-fg-meta">{plural(impossible, "other way")} can’t be made with your settings.</p>}
    </div>
  );
};

/** The inspector of one shard (the row panel's and the rail's body). */
export const InspectorBody = ({ shard, variant, onClose }: { shard: string; variant: "panel" | "rail"; onClose?: () => void }) => {
  const { overrides, ironManView, useInventory, inventory, byId } = useCalculator();
  const { rows, options, all, setAll, pin, unpin, takeFocusAfterPin } = useTreeState();
  const dontUse = useDontUseInventory();
  const box = useRef<HTMLDivElement>(null);
  const pinned = overrides.some((o) => o.shardId === shard);
  // After Use this / Farm instead: focus stays here, on "Use the cheapest again".
  useEffect(() => {
    if (pinned && takeFocusAfterPin(shard)) box.current?.querySelector<HTMLElement>("[data-unpin]")?.focus();
  }, [pinned, shard, takeFocusAfterPin]);

  const raw = options.get(shard);
  const ways = viewWays(raw);
  const grouped = useMemo(() => (raw ? groupWays(raw, (id) => byId.get(id)) : null), [raw, byId]);
  const entries = useMemo(() => (grouped ? waysEntries(grouped) : []), [grouped]);
  const priced = raw !== undefined || !pricedShards(rows).some((p) => p.shard === shard);
  const use = usageOf(rows, shard);
  const dialog = WAYS_VARIANT === "dialog";
  const top = variant === "rail" && !dialog ? 5 : 3;
  // A: every group in place; B: the Alternative Recipes dialog.
  const allOpen = all === shard;
  const owned = inventory.owned.get(shard) ?? 0;
  const facts = [
    use.crafts > 0 ? plural(use.crafts, "fusion") : null,
    use.fromInventory > 0 ? `${use.fromInventory.toLocaleString("en-US")} from inventory` : null,
    pinned ? "pinned" : null,
  ].filter(Boolean);

  return (
    <div ref={box} className="space-y-3">
      {/* The shard (its sheet, also on phones where row names are plain text), what the plan does with it, ✕. */}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Label id={shard} quantity={use.quantity || null} size={variant === "rail" ? "l" : "m"} interactive truncate />
          {facts.length > 0 && <div className="mt-0.5 text-meta tabular-nums text-fg-meta">{facts.join(" · ")}</div>}
        </div>
        {onClose && (
          <KitTooltip label="Close" kbd={["Esc"]}>
            <IconButton aria-label="Close" title="" onClick={onClose} className="-my-1 -mr-1 pointer-coarse:size-11">
              <X />
            </IconButton>
          </KitTooltip>
        )}
      </div>
      {!priced ? (
        <p className="text-secondary text-fg-meta">Pricing the other ways…</p>
      ) : (
        <>
          <section className="space-y-1">
            <KitLabel>In this plan</KitLabel>
            {ways?.current ? (
              <div className="space-y-1">
                <WayEquation option={ways.current} shard={shard} perFusion />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-fg-meta">
                  <EachText option={ways.current} />
                  {use.fromInventory > 0 && <span>· {use.fromInventory.toLocaleString("en-US")} from your inventory</span>}
                  <Pill tone="select" className="ml-auto">
                    Current
                  </Pill>
                </div>
              </div>
            ) : (
              <p className="text-secondary text-fg-meta">
                {use.fromInventory > 0 ? `${use.fromInventory.toLocaleString("en-US")} from your inventory` : "Not made in this plan"}
              </p>
            )}
          </section>
          {ways && raw && (
            <section className="space-y-1">
              <KitLabel
                actions={
                  <InfoHint title="Other ways" width={300}>
                    Every other way to make this shard with your settings, grouped by the input most of them share, the best first. The big number is what using
                    it does to the whole plan; “each” is one shard made that way. Pick another partner from a group’s list; Use this pins it (Alternatives) and
                    recalculates.
                  </InfoHint>
                }
              >
                {ways.others.length === 0 ? "No other way" : `Other ways · ${ways.others.length.toLocaleString("en-US")}`}
              </KitLabel>
              {ways.others.length > 0 &&
                (allOpen && !dialog ? (
                  <AllGroups shard={shard} raw={raw} scroll={variant === "panel"} />
                ) : (
                  <WaysEntryList shard={shard} entries={entries.slice(0, top)} layout="inspector" />
                ))}
            </section>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-2.5 empty:hidden [&>button]:pointer-coarse:min-h-11">
        {grouped &&
          ways &&
          ways.others.length > 0 &&
          entries.length > top &&
          (dialog ? (
            <LinkButton aria-haspopup="dialog" onClick={() => setAll(shard)}>
              All {plural(grouped.groups.length, "group")}
            </LinkButton>
          ) : (
            <LinkButton aria-expanded={allOpen} onClick={() => setAll(allOpen ? null : shard)} className="inline-flex items-center gap-1">
              All {plural(grouped.groups.length, "group")}
              <ChevronDown aria-hidden className={cn("size-3.5 transition-transform duration-(--duration-ink) ease-snappy", allOpen && "rotate-180")} />
            </LinkButton>
          ))}
        {dialog && allOpen && raw && <WaysDialog shard={shard} raw={raw} onClose={() => setAll(null)} />}
        {ways?.current?.recipe && ways.direct && (
          <LinkButton onClick={() => pin(shard, null, { focus: true })}>{ironManView ? "Farm instead" : "Buy instead"}</LinkButton>
        )}
        {useInventory && owned > 0 && !inventory.disabled.has(shard) && <LinkButton onClick={() => dontUse(shard)}>Don’t use my inventory for this</LinkButton>}
        {pinned && (
          <LinkButton data-unpin onClick={() => unpin(shard)}>
            Use the cheapest again
          </LinkButton>
        )}
      </div>
    </div>
  );
};

/**
 * Below 69 rem: the inspector as a panel under the row it was opened from (rendered after the tree element, placed with
 * flex `order`). Escape inside it, or with nothing focused, closes it; ✕ too; focus goes back to the row.
 */
export const RowPanel = ({ shard, indent, order, onClose }: { shard: string; indent: number; order?: number; onClose: () => void }) => {
  const { labels } = useCalculator();
  const name = labels[shard]?.name ?? shard;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.activeElement !== document.body) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="group"
      aria-label={`Ways to make ${name}`}
      data-row-panel={shard}
      onKeyDown={(e) => {
        // Not an Escape that a partner list or a dialog opened from here (portaled, but bubbling through React) handles.
        if (e.key !== "Escape" || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      className={cn(surface.well, "my-1 mr-0.5 p-3 [--panel-indent:40px] @max-[28rem]/tree:[--panel-indent:6px]")}
      style={{ order, marginLeft: `min(${indent}px, var(--panel-indent, 40px))` }}
    >
      <InspectorBody shard={shard} variant="panel" onClose={onClose} />
    </div>
  );
};

/** Before any tree: the pinned recipes and one hint. */
export const RailIdle = () => {
  const { overrides } = useCalculator();
  return (
    <div className="space-y-3">
      <section className="space-y-1.5">
        <KitLabel>Pinned recipes</KitLabel>
        {overrides.length === 0 ? (
          <p className="text-secondary text-fg-meta">None</p>
        ) : (
          <ul className="flex flex-col items-start gap-1.5">
            {overrides.map((override) => (
              <li key={override.shardId} className="max-w-full">
                <PinChip override={override} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="border-t border-line pt-2.5 text-secondary text-fg-muted">Select a row to compare other ways.</p>
    </div>
  );
};
