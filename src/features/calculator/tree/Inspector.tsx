import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { cn, IconButton, InfoHint, KitButton, KitInput, KitLabel, KitTooltip, LinkButton, Pill, RecipeEquation, surface } from "../../../components/ui";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { useCalculator } from "../context";
import { costText, plural, rateText } from "../format";
import { PinChip } from "./PinnedBar";
import { Label } from "./RowParts";
import { pricedShards, usageOf } from "./rows";
import { useTreeState } from "./treeState";
import { filterWays, optionDelta, viewWays, type OptionDelta, type WaysView } from "./ways";

// The inspector (mockup-spec §3): one body in two homes. Below 69 rem of content a panel under the row it was opened from
// (top 3 other ways); from 69 rem the right rail (top 5; with nothing selected it inspects the target). In this plan (the way
// per fusion), Other ways with their whole-plan delta and Use this (pins → recalculation → a toast with Undo), Farm / Buy
// instead, Don't use my inventory for this, and All N recipes in place with a filter.

/** "5x Glacite Walker + 2x Alligator → 2x" (one fusion), or "Direct 3,774/hr" / "Bazaar 1,000 coins each". */
const WayEquation = ({ option, shard, perFusion = false }: { option: RecipeOptionCost; shard: string; perFusion?: boolean }) => {
  const { byId, ironManView } = useCalculator();
  const { shown } = useTreeState();
  if (!option.recipe)
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-secondary">
        <span className="font-medium text-fg-body">{ironManView ? "Direct" : "Bazaar"}</span>
        <span className="text-fg-meta tabular-nums">{rateText(shown?.data.shards[shard]?.rate ?? 0, ironManView)}</span>
      </span>
    );
  const { inputs, outputQuantity } = option.recipe;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-secondary">
      <RecipeEquation
        operator={null}
        className="text-secondary"
        terms={inputs.map((id, index) => (
          <span key={`${id}-${index}`} className="inline-flex items-center gap-1.5">
            <Label id={id} quantity={byId.get(id)?.fuse_amount ?? 1} size="s" />
            {/* The output sticks to the last term ("5x Ghost → 2x"). */}
            {index === inputs.length - 1 && <span className="text-fg-meta tabular-nums">→ {outputQuantity}x</span>}
          </span>
        ))}
      />
      {perFusion && <span className="whitespace-nowrap text-fg-meta">per fusion</span>}
    </span>
  );
};

/** "47 sec each" / "1,000 coins each": one shard made this way. */
const EachText = ({ option }: { option: RecipeOptionCost }) => {
  const { ironManView } = useCalculator();
  return <span className={cn("tabular-nums", ironManView ? "text-time" : "text-coin")}>{costText(option.unitCostWithInventory, ironManView)} each</span>;
};

/** One other way: its equation and cost each, the whole-plan delta as the main number, Use this. */
const OptionRow = ({ option, shard, delta }: { option: RecipeOptionCost; shard: string; delta: OptionDelta | null }) => {
  const { pin } = useTreeState();
  return (
    <li className="space-y-1 border-t border-line py-2 first:border-t-0 first:pt-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <WayEquation option={option} shard={shard} />
        <span className="text-meta whitespace-nowrap">
          <EachText option={option} />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {delta && (
          <span className="text-secondary">
            <b className={cn("text-body font-semibold tabular-nums", delta.cheaper ? "text-gain" : "text-fg")}>{delta.text}</b>{" "}
            <span className="text-fg-muted">{delta.plan ? "on the whole plan" : "per shard"}</span>
          </span>
        )}
        {option.isCurrent ? (
          <Pill tone="select" className="ml-auto">
            Current
          </Pill>
        ) : (
          <KitButton className="ml-auto pointer-coarse:h-11 pointer-coarse:px-4" onClick={() => pin(shard, option.recipe, { focus: true })}>
            Use this
          </KitButton>
        )}
      </div>
    </li>
  );
};

/** Ways rendered at first, and added each time the end of the list comes into view (common shards have thousands). */
const PAGE = 40;

/** Every way, filtered by an input's name (All N recipes, in place), rendered as the list scrolls. */
const AllWays = ({ shard, ways, scroll }: { shard: string; ways: WaysView; scroll: boolean }) => {
  const { labels, ironManView } = useCalculator();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const shown = useMemo(() => filterWays(ways.options, query, (id) => labels[id]?.name ?? id), [ways.options, query, labels]);
  const more = shown.length > limit;
  useEffect(() => {
    const el = end.current;
    if (!more || !el) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setLimit((n) => n + PAGE), {
      root: scroll ? list.current : null,
      rootMargin: "200px 0px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [more, limit, scroll]);
  const name = labels[shard]?.name ?? shard;
  return (
    <div className="space-y-2">
      <KitInput
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(PAGE);
        }}
        placeholder="Filter by shard"
        aria-label={`Filter the ways to make ${name}`}
        className="pointer-coarse:h-11"
      />
      {shown.length === 0 ? (
        <p className="text-secondary text-fg-meta">No way uses “{query.trim()}”.</p>
      ) : (
        <ul ref={list} className={cn(scroll && "scrollbar-dark max-h-80 overflow-y-auto overscroll-contain pr-1")}>
          {shown.slice(0, limit).map((option, index) => (
            <OptionRow key={index} option={option} shard={shard} delta={optionDelta(option, ways, ironManView)} />
          ))}
          {more && <li ref={end} aria-hidden className="h-px" />}
        </ul>
      )}
      {ways.impossible > 0 && <p className="text-meta text-fg-meta">{plural(ways.impossible, "other way")} can’t be made with your settings.</p>}
    </div>
  );
};

/** The inspector of one shard (the row panel's and the rail's body). */
export const InspectorBody = ({ shard, variant, onClose }: { shard: string; variant: "panel" | "rail"; onClose?: () => void }) => {
  const { overrides, ironManView, useInventory, inventory } = useCalculator();
  const { rows, options, all, setAll, pin, unpin, takeFocusAfterPin } = useTreeState();
  const box = useRef<HTMLDivElement>(null);
  const pinned = overrides.some((o) => o.shardId === shard);
  // After Use this / Farm instead: focus stays here, on "Use the cheapest again".
  useEffect(() => {
    if (pinned && takeFocusAfterPin(shard)) box.current?.querySelector<HTMLElement>("[data-unpin]")?.focus();
  }, [pinned, shard, takeFocusAfterPin]);

  const raw = options.get(shard);
  const ways = viewWays(raw);
  const priced = raw !== undefined || !pricedShards(rows).some((p) => p.shard === shard);
  const use = usageOf(rows, shard);
  const top = variant === "rail" ? 5 : 3;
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
          {ways && (
            <section className="space-y-1">
              <KitLabel
                actions={
                  <InfoHint title="Other ways" width={300}>
                    Every other way to make this shard with your settings. The big number is what using it does to the whole plan; “each” is one shard made that
                    way. Use this pins it (Alternatives) and recalculates.
                  </InfoHint>
                }
              >
                {ways.others.length === 0 ? "No other way" : `Other ways · ${ways.others.length.toLocaleString("en-US")}`}
              </KitLabel>
              {ways.others.length > 0 &&
                (allOpen ? (
                  <AllWays shard={shard} ways={ways} scroll={variant === "panel"} />
                ) : (
                  <ul>
                    {ways.others.slice(0, top).map((option, index) => (
                      <OptionRow key={index} option={option} shard={shard} delta={optionDelta(option, ways, ironManView)} />
                    ))}
                  </ul>
                ))}
            </section>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-2.5 empty:hidden [&>button]:pointer-coarse:min-h-11">
        {ways && ways.others.length > top && (
          <LinkButton aria-expanded={allOpen} onClick={() => setAll(allOpen ? null : shard)} className="inline-flex items-center gap-1">
            All {plural(ways.recipes, "recipe")}
            <ChevronDown aria-hidden className={cn("size-3.5 transition-transform duration-(--duration-ink) ease-snappy", allOpen && "rotate-180")} />
          </LinkButton>
        )}
        {ways?.current?.recipe && ways.direct && (
          <LinkButton onClick={() => pin(shard, null, { focus: true })}>{ironManView ? "Farm instead" : "Buy instead"}</LinkButton>
        )}
        {useInventory && owned > 0 && !inventory.disabled.has(shard) && (
          <LinkButton onClick={() => inventory.setDisabled(new Set([...inventory.disabled, shard]))}>Don’t use my inventory for this</LinkButton>
        )}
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
        if (e.key !== "Escape" || e.defaultPrevented) return;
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
