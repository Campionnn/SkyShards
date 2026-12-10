import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn, KitButton, KitInput, ListRowButton, Pill, Popover } from "../../../components/ui";
import type { RecipeOptionCost } from "../../../engine/recipeOptions";
import { useCalculator } from "../context";
import { plural } from "../format";
import { Label } from "./RowParts";
import { useTreeState } from "./treeState";
import { EachText, PartnerText, PlanDelta, TotalText, WayEquation } from "./WaysParts";
import { filterPartners, optionKey, type WaysEntry, type WaysGroup } from "./waysGroups";

// The grouped "other ways" (owner 2026-12-09; the old Alternative Recipes dialog's groups): farming / buying first, then one
// entry per group of recipes sharing an input — "Caiman (39 recipes)", the way it shows (its best other than the one in use),
// a partner picker to switch to another recipe of the group, the whole-plan delta and Use this, in that order in both homes.
// The inspector lists the top few; the Alternative Recipes dialog (WaysDialog, judge 2026-12-09) lists them all, wider: its
// picker shows the whole equation and the total.

export type WaysLayout = "inspector" | "dialog";

/** Partners rendered at first in a picker's list, and added as its end scrolls into view (Grove's groups hold 268). */
const PAGE = 50;
/** A partner list this long gets its own search. */
const SEARCH_FROM = 9;

const finePointer = () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

/** ↑ ↓ Home End between a picker's partners (and from its search into the list). */
const moveFocus = (e: KeyboardEvent<HTMLElement>, list: HTMLElement | null) => {
  if (!list || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const items = [...list.querySelectorAll<HTMLElement>("button[data-partner]")];
  if (!items.length) return;
  e.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? Math.min(at + 1, items.length - 1) : at <= 0 ? 0 : at - 1;
  items[next].focus();
  items[next].scrollIntoView({ block: "nearest" });
};

/** "47 sec each" over "Total: 18 min" (right-aligned, as the old dialog's options). */
const Costs = ({ option, need, total = true }: { option: RecipeOptionCost; need: number; total?: boolean }) => (
  <span className="flex shrink-0 flex-col items-end text-meta leading-tight">
    <EachText option={option} />
    {total && <TotalText option={option} need={need} />}
  </span>
);

/** What a group's picker (or its static line) shows: the partner in the inspector, the whole equation in the dialog. */
const WayLine = ({ shard, group, option, layout, need }: { shard: string; group: WaysGroup; option: RecipeOptionCost; layout: WaysLayout; need: number }) => (
  <>
    <span className="min-w-0 flex-1">
      {layout === "dialog" ? <WayEquation option={option} shard={shard} /> : <PartnerText option={option} groupKey={group.key} tags={false} />}
    </span>
    <Costs option={option} need={need} total={layout === "dialog"} />
  </>
);

/**
 * The group's partner picker: a field-like button showing the chosen way and its cost, opening the group's recipes best first
 * (each + total; the interchangeable partners of a reptile line last), with its own search when the list is long.
 */
const PartnerPicker = ({
  shard,
  group,
  chosen,
  layout,
  need,
  onPick,
}: {
  shard: string;
  group: WaysGroup;
  chosen: RecipeOptionCost;
  layout: WaysLayout;
  need: number;
  onPick: (option: RecipeOptionCost) => void;
}) => {
  const { byId, labels } = useCalculator();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const name = labels[group.key]?.name ?? group.key;
  const listed = filterPartners(group, query, (id) => byId.get(id));
  const more = listed.length > limit;

  useEffect(() => {
    const el = end.current;
    if (!open || !more || !el) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setLimit((n) => n + PAGE), {
      root: list.current,
      rootMargin: "120px 0px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, more, limit]);

  const close = () => {
    setOpen(false);
    setQuery("");
    setLimit(PAGE);
  };

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="focus-ring flex min-h-8 w-full min-w-0 cursor-pointer touch-manipulation items-center gap-2 rounded-control border border-line-control bg-surface-well px-2 py-1 text-left transition-colors duration-(--duration-hover) select-none hover:bg-surface-hover pointer-coarse:min-h-11"
      >
        <WayLine shard={shard} group={group} option={chosen} layout={layout} need={need} />
        <span className="sr-only">, other recipes with {name}</span>
        <ChevronDown
          aria-hidden
          className={cn("size-3.5 shrink-0 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy", open && "rotate-180")}
        />
      </button>
      <Popover anchor={anchor} open={open} onClose={close} label={`Other recipes with ${name}`} width={Math.max(anchor?.offsetWidth ?? 0, 300)} className="p-0">
        {group.options.length >= SEARCH_FROM && (
          <div className="border-b border-line p-2">
            <KitInput
              type="search"
              {...(finePointer() ? { "data-autofocus": true } : {})}
              placeholder="Search name or family..."
              aria-label="Search name or family"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE);
              }}
              onKeyDown={(e) => moveFocus(e, list.current)}
              className="h-8 w-full pointer-coarse:h-11"
            />
          </div>
        )}
        {listed.length === 0 ? (
          <p role="status" className="px-3 py-2.5 text-secondary text-fg-muted">
            No shards found
          </p>
        ) : (
          <ul
            ref={list}
            aria-label={`Recipes with ${name}`}
            onKeyDown={(e) => moveFocus(e, list.current)}
            className="scrollbar-dark max-h-72 overflow-y-auto overscroll-contain p-1"
          >
            {listed.slice(0, limit).map((option) => {
              const selected = optionKey(option) === optionKey(chosen);
              return (
                <li key={optionKey(option)}>
                  <ListRowButton
                    data-partner
                    selected={selected}
                    aria-current={selected || undefined}
                    onClick={() => {
                      onPick(option);
                      close();
                    }}
                    className="touch-manipulation items-center px-2 select-none"
                  >
                    <span className="min-w-0 flex-1">
                      <PartnerText option={option} groupKey={group.key} />
                    </span>
                    <Costs option={option} need={need} />
                  </ListRowButton>
                </li>
              );
            })}
            {more && <li ref={end} aria-hidden className="h-px" />}
          </ul>
        )}
      </Popover>
    </>
  );
};

/** Use this (pins the way; the dialog closes after it; focus then goes to "Use the cheapest again"), or "Current" for the way in use. */
const UseThis = ({ shard, option, onUsed }: { shard: string; option: RecipeOptionCost; onUsed?: () => void }) => {
  const { pin } = useTreeState();
  if (option.isCurrent)
    return (
      <Pill tone="select" className="ml-auto">
        Current
      </Pill>
    );
  return (
    <KitButton
      className="ml-auto pointer-coarse:h-11 pointer-coarse:px-4"
      onClick={() => {
        pin(shard, option.recipe, { focus: true });
        onUsed?.();
      }}
    >
      Use this
    </KitButton>
  );
};

interface EntryProps {
  shard: string;
  layout: WaysLayout;
  /** Shards of it this plan makes (the totals). */
  need: number;
  onUsed?: () => void;
}

const ITEM: Record<WaysLayout, string> = {
  inspector: "space-y-1.5 border-t border-line py-2 first:border-t-0 first:pt-1",
  dialog: "space-y-1.5 border-t border-line py-3 first:border-t-0 first:pt-0",
};

/** The way's controls in order: the picker (or its line), then the whole-plan delta and Use this; one row in the dialog. */
const Controls = ({
  layout,
  picker,
  shard,
  option,
  onUsed,
}: {
  layout: WaysLayout;
  picker: ReactNode;
  shard: string;
  option: RecipeOptionCost;
  onUsed?: () => void;
}) => (
  <div className={cn(layout === "dialog" && "flex flex-wrap items-center gap-x-3 gap-y-1.5", layout === "inspector" && "space-y-1.5")}>
    <div className={cn("min-w-0", layout === "dialog" && "basis-full sm:basis-0 sm:flex-1")}>{picker}</div>
    {(layout === "dialog" || !option.isCurrent) && (
      <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", layout === "dialog" && "w-full sm:w-auto sm:min-w-64")}>
        {!option.isCurrent && <PlanDelta shard={shard} option={option} />}
        <UseThis shard={shard} option={option} onUsed={onUsed} />
      </div>
    )}
  </div>
);

/** Farming / buying it: "Direct 3,774/hr · 16 sec each", its whole-plan delta, Use this. */
const DirectItem = ({ shard, option, layout, need, onUsed }: EntryProps & { option: RecipeOptionCost }) => (
  <li data-ways-direct className={ITEM[layout]}>
    <Controls
      layout={layout}
      shard={shard}
      option={option}
      onUsed={onUsed}
      picker={
        <div className="flex min-h-8 min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1">
            <WayEquation option={option} shard={shard} />
          </span>
          <Costs option={option} need={need} total={layout === "dialog"} />
        </div>
      }
    />
  </li>
);

/** One group: "Caiman (39 recipes)", the way it shows (a partner picker to switch), the whole-plan delta, Use this. */
const GroupItem = ({ shard, group, layout, need, onUsed }: EntryProps & { group: WaysGroup }) => {
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = (picked !== null ? group.options.find((option) => optionKey(option) === picked) : undefined) ?? group.shown;
  const n = group.options.length;
  return (
    <li data-ways-group={group.key} className={ITEM[layout]}>
      <div className="flex min-w-0 items-center gap-1.5">
        <Label id={group.key} size="s" truncate className="min-w-0" />
        <span className="shrink-0 text-meta whitespace-nowrap text-fg-meta tabular-nums">({plural(n, "recipe")})</span>
        {layout === "inspector" && chosen.isCurrent && (
          <Pill tone="select" className="ml-auto">
            Current
          </Pill>
        )}
      </div>
      <Controls
        layout={layout}
        shard={shard}
        option={chosen}
        onUsed={onUsed}
        picker={
          n > 1 ? (
            <PartnerPicker shard={shard} group={group} chosen={chosen} layout={layout} need={need} onPick={(option) => setPicked(optionKey(option))} />
          ) : (
            // A group of one: the same line, nothing to pick.
            <div className="flex min-h-8 min-w-0 items-center gap-2 rounded-control border border-transparent px-2 py-1">
              <WayLine shard={shard} group={group} option={chosen} layout={layout} need={need} />
            </div>
          )
        }
      />
    </li>
  );
};

/** The entries in order (farming / buying first, then the groups by their number). */
export const WaysEntryList = ({ shard, entries, layout, need, onUsed, className }: EntryProps & { entries: readonly WaysEntry[]; className?: string }) => (
  <ul className={className}>
    {entries.map((entry) =>
      entry.kind === "direct" ? (
        <DirectItem key="direct" shard={shard} option={entry.option} layout={layout} need={need} onUsed={onUsed} />
      ) : (
        <GroupItem key={entry.group.key} shard={shard} group={entry.group} layout={layout} need={need} onUsed={onUsed} />
      ),
    )}
  </ul>
);
