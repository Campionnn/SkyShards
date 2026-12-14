import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight, ListTree, Search } from "lucide-react";
import { cn, Dropdown, IconButton, KitInput, ListRowButton, MenuItem, Popover, useRovingFocus, type RovingItemProps } from "../../../components/ui";
import { useMediaQuery } from "../../shard/sheetHooks";
import { useCalculator } from "../context";
import { costText, plural, rateText } from "../format";
import { ALL_TARGETS, stepPicker } from "./allTargets";
import { Label } from "./RowParts";
import { directGroupLabel, positionText, searchTargets, sortLabel, TARGET_SORTS, type TargetEntry, type TargetList } from "./targetPickerModel";
import { useTreeState } from "./treeState";

// The target picker (S4 follow-up; from 5 targets it replaces the tabs): "‹ [94x Grove · 36 min ▾] › 3 of 44 … Sort:
// Longest Time ▾" above the Fusion Tree card. The Sort is on the line itself (owner, 2026-12-14: not inside the popover):
// it orders the list, ‹ › and All targets' roots. The button opens the old "View Fusion Tree" selector as a kit Popover:
// the search ("Select a shard to view its fusion tree..."), "All targets" first (every tree at once, the default), and one
// row per target — quantity · name · its time (cost) · fusions (a farmed one: its rate) — the shown one marked and scrolled
// into view; the targets that are one farmed (bought) row in one group, open, placed by its total in the time / cost sorts
// and last otherwise. ‹ › step through that order. Keyboard: ↓ from the search goes into the list; ↑ ↓ Home End move,
// Enter picks (on the group: opens / closes it), a letter types into the search, Escape closes and focus goes back to the
// button.

/** The farmed-directly group's row id in the list (shard ids never look like this). */
const GROUP = "~direct";
const UNIT = { time: "text-time", coin: "text-coin" } as const;

/** One target in the list: quantity · icon · name, its time (cost), its fusions (a farmed one: its rate). */
const TargetRow = ({
  entry,
  selected,
  item,
  onPick,
  rate,
}: {
  entry: TargetEntry;
  selected: boolean;
  item: RovingItemProps;
  onPick: () => void;
  rate: number;
}) => {
  const { ironManView } = useCalculator();
  return (
    <ListRowButton
      {...item}
      selected={selected}
      aria-current={selected || undefined}
      data-target-option={entry.shard}
      onClick={onPick}
      className="items-center"
    >
      <span className="flex min-w-0 flex-1 items-center">
        <Label id={entry.shard} quantity={entry.quantity} truncate />
      </span>
      <span className={cn("shrink-0 text-secondary whitespace-nowrap tabular-nums", ironManView ? UNIT.time : UNIT.coin)}>
        {costText(entry.cost, ironManView)}
      </span>
      <span className="w-20 shrink-0 text-right text-meta whitespace-nowrap tabular-nums text-fg-meta">
        {entry.direct ? (ironManView ? rateText(rate, true) : "Bazaar") : plural(entry.crafts, "fusion")}
      </span>
    </ListRowButton>
  );
};

/** "All targets": every tree at once, with the whole plan's time (cost) and fusions. */
const AllRow = ({ selected, item, onPick }: { selected: boolean; item: RovingItemProps; onPick: () => void }) => {
  const { outcome, ironManView } = useCalculator();
  return (
    <ListRowButton
      {...item}
      selected={selected}
      aria-current={selected || undefined}
      data-target-option={ALL_TARGETS}
      onClick={onPick}
      className="items-center"
    >
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-body font-medium text-fg">
        <ListTree aria-hidden className="size-4 shrink-0 text-fg-muted" />
        All targets
      </span>
      {outcome && (
        <>
          <span className={cn("shrink-0 text-secondary whitespace-nowrap tabular-nums", ironManView ? UNIT.time : UNIT.coin)}>
            {costText(outcome.result.totalTime, ironManView)}
          </span>
          <span className="w-20 shrink-0 text-right text-meta whitespace-nowrap tabular-nums text-fg-meta">
            {plural(outcome.result.craftsNeeded, "fusion")}
          </span>
        </>
      )}
    </ListRowButton>
  );
};

/**
 * The target order (All targets' roots, the picker list, ‹ ›): a quiet "⇅ Longest Time ▾" at the end of All targets' own line
 * in the card (owner, 2026-12-14: the bordered "Sort: …" button looked out of place and took a row of its own; Greenhouse's
 * plain sort menu). Its accessible name says what it is: "Sort: Longest Time".
 */
export const TargetSortMenu = ({ className }: { className?: string }) => {
  const { ironManView } = useCalculator();
  const { targetSort, setTargetSort } = useTreeState();
  const current = sortLabel(targetSort, ironManView);
  return (
    <span data-target-sort className={cn("inline-flex shrink-0", className)}>
      <Dropdown
        look="plain"
        label={`Sort: ${current}`}
        width={180}
        align="end"
        className="hit-area inline-flex h-7 items-center gap-1 rounded-inner px-1 text-secondary text-fg-muted transition-colors duration-(--duration-hover) hover:text-fg pointer-coarse:h-11"
        button={
          <>
            <ArrowDownUp aria-hidden className="size-3.5 text-fg-meta" />
            {current}
          </>
        }
      >
        {(close) =>
          TARGET_SORTS.map((sort) => (
            <MenuItem
              key={sort}
              checked={sort === targetSort}
              onSelect={() => {
                setTargetSort(sort);
                close();
              }}
            >
              {sortLabel(sort, ironManView)}
            </MenuItem>
          ))
        }
      </Dropdown>
    </span>
  );
};

/** The popover's body: search, All targets, the targets, the farmed-directly group (open). */
const PickerPanel = ({ list, tab, onPick }: { list: TargetList; tab: string | null; onPick: (shard: string) => void }) => {
  const { ironManView } = useCalculator();
  const { shown } = useTreeState();
  const coarse = useMediaQuery("(pointer: coarse)");
  const [query, setQuery] = useState("");
  // Open (owner, 2026-12-14: "uncollapse the farmed directly shards"); it still folds.
  const [groupOpen, setGroupOpen] = useState(true);
  const [active, setActive] = useState<string | null>(tab);
  const search = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const searching = query.trim() !== "";
  const found = searchTargets(list, query);
  // The group sits where the sort places it (by its total in the time / cost sorts).
  const before = found.fused.slice(0, found.groupAt);
  const after = found.fused.slice(found.groupAt);
  const ids = [
    ...(searching ? [] : [ALL_TARGETS]),
    ...before.map((e) => e.shard),
    ...(found.direct.length > 0 ? [GROUP] : []),
    ...(groupOpen ? found.direct.map((e) => e.shard) : []),
    ...after.map((e) => e.shard),
  ];
  const toggleGroup = () => setGroupOpen((open) => !open);

  const roving = useRovingFocus({
    ids,
    activeId: active,
    onActiveChange: setActive,
    isExpandable: (id) => id === GROUP,
    isExpanded: (id) => id === GROUP && groupOpen,
    onExpand: () => setGroupOpen(true),
    onCollapse: () => setGroupOpen(false),
    onActivate: (id) => (id === GROUP ? toggleGroup() : onPick(id)),
  });

  // The shown target in view when the list opens (centred in the list; the page itself never scrolls).
  useLayoutEffect(() => {
    const box = scroller.current;
    const el = tab ? box?.querySelector<HTMLElement>(`[data-target-option="${CSS.escape(tab)}"]`) : null;
    if (box && el) box.scrollTop = Math.max(0, el.offsetTop - (box.clientHeight - el.offsetHeight) / 2);
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** List keys on top of the roving ones: ↑ from the first row back to the search, a letter types into it. */
  const listKeys = (id: string, item: RovingItemProps) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowUp" && id === ids[0] && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      search.current?.focus();
      return;
    }
    // The key goes on to the field focused here, so the letter lands in the search.
    if (e.key.length === 1 && e.key !== " " && !e.altKey && !e.ctrlKey && !e.metaKey) {
      search.current?.focus();
      return;
    }
    item.onKeyDown(e);
  };
  const itemProps = (id: string): RovingItemProps => {
    const item = roving.getItemProps(id);
    return { ...item, onKeyDown: listKeys(id, item) };
  };

  const searchKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && roving.activeId) {
      e.preventDefault();
      roving.focusItem(roving.activeId);
    } else if (e.key === "Enter") {
      const first = before[0] ?? found.direct[0] ?? after[0];
      const pick = searching ? first?.shard : tab;
      if (!pick) return;
      e.preventDefault();
      onPick(pick);
    }
  };

  const rateOf = (shard: string) => shown?.data.shards[shard]?.rate ?? 0;
  const nothing = searching && found.fused.length === 0 && found.direct.length === 0;
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center border-b border-line p-1.5">
        <span className="relative flex min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-meta" />
          <KitInput
            ref={search}
            type="search"
            aria-label="Search targets"
            placeholder="Select a shard to view its fusion tree..."
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            data-autofocus={coarse ? undefined : true}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              // A search that finds a farmed-directly target opens its group.
              if (searchTargets(list, e.target.value).direct.length > 0 && e.target.value.trim()) setGroupOpen(true);
            }}
            onKeyDown={searchKeys}
            className="w-full pl-8 pointer-coarse:h-11"
          />
        </span>
      </div>
      {/* On phones its last rows scroll clear of the bottom ad (`--ad-bottom`), as the nav sheet's links do. */}
      <div
        ref={scroller}
        className="scrollbar-dark relative max-h-96 min-h-0 overflow-y-auto overscroll-contain p-1 pointer-coarse:max-h-[60dvh] pointer-coarse:pb-[calc(0.25rem+var(--ad-bottom,0px))]"
      >
        {nothing ? (
          <p role="status" className="px-2 py-1.5 text-secondary text-fg-meta">
            No targets match “{query.trim()}”
          </p>
        ) : (
          <ul aria-label="Targets" className="flex flex-col gap-px">
            {!searching && (
              <li className="mb-1 border-b border-line pb-1">
                <AllRow selected={tab === ALL_TARGETS} item={itemProps(ALL_TARGETS)} onPick={() => onPick(ALL_TARGETS)} />
              </li>
            )}
            {before.map((entry) => (
              <li key={entry.shard}>
                <TargetRow
                  entry={entry}
                  selected={entry.shard === tab}
                  item={itemProps(entry.shard)}
                  onPick={() => onPick(entry.shard)}
                  rate={rateOf(entry.shard)}
                />
              </li>
            ))}
            {found.direct.length > 0 && (
              <li className={cn(before.length > 0 && "mt-1 border-t border-line pt-1", after.length > 0 && "mb-1 border-b border-line pb-1")}>
                <ListRowButton {...itemProps(GROUP)} aria-expanded={groupOpen} onClick={toggleGroup} className="items-center">
                  <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-fg-meta", groupOpen && "rotate-90")} />
                  <span className="min-w-0 flex-1 text-secondary font-medium text-fg-muted">
                    {directGroupLabel(searching ? found.direct.length : list.direct.length, ironManView)}
                  </span>
                  <span className={cn("shrink-0 text-secondary whitespace-nowrap tabular-nums", ironManView ? UNIT.time : UNIT.coin)}>
                    {costText(list.directCost, ironManView)}
                  </span>
                  <span aria-hidden className="w-20 shrink-0" />
                </ListRowButton>
                {groupOpen && (
                  <ul aria-label={directGroupLabel(list.direct.length, ironManView)} className="flex flex-col gap-px">
                    {found.direct.map((entry) => (
                      <li key={entry.shard}>
                        <TargetRow
                          entry={entry}
                          selected={entry.shard === tab}
                          item={itemProps(entry.shard)}
                          onPick={() => onPick(entry.shard)}
                          rate={rateOf(entry.shard)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )}
            {after.map((entry) => (
              <li key={entry.shard}>
                <TargetRow
                  entry={entry}
                  selected={entry.shard === tab}
                  item={itemProps(entry.shard)}
                  onPick={() => onPick(entry.shard)}
                  rate={rateOf(entry.shard)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/** The place in the list ("3 of 44") inside the button when the bar is narrow (a phone); beside the button otherwise. */
const InnerPosition = ({ text }: { text: string }) => (
  <span className="hidden shrink-0 text-meta whitespace-nowrap tabular-nums text-fg-meta @max-[30rem]/picker:inline">{text}</span>
);

/** What the button shows: the shown target's quantity, name and time (cost); the time wraps under the name in a narrow bar. */
const Face = ({ entry, position }: { entry: TargetEntry; position: string }) => {
  const { ironManView } = useCalculator();
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5">
      <span className="flex max-w-full min-w-0 items-center">
        <Label id={entry.shard} quantity={entry.quantity} truncate />
      </span>
      <span className={cn("shrink-0 text-secondary whitespace-nowrap tabular-nums", ironManView ? UNIT.time : UNIT.coin)}>
        {costText(entry.cost, ironManView)}
      </span>
      <InnerPosition text={position} />
    </span>
  );
};

/** The button's face for All targets: "All targets 3 d 7 hr 11 min". */
const AllFace = ({ position }: { position: string }) => {
  const { outcome, ironManView } = useCalculator();
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5">
      <span className="flex items-center gap-1.5 text-body font-medium whitespace-nowrap text-fg">
        <ListTree aria-hidden className="size-4 shrink-0 text-fg-muted" />
        All targets
      </span>
      {outcome && (
        <span className={cn("shrink-0 text-secondary whitespace-nowrap tabular-nums", ironManView ? UNIT.time : UNIT.coin)}>
          {costText(outcome.result.totalTime, ironManView)}
        </span>
      )}
      <InnerPosition text={position} />
    </span>
  );
};

/**
 * "‹ [94x Grove · 36 min ▾] › 3 of 44 … Sort: Longest Time ▾" (All targets: "‹ [All targets 3 d 7 hr ▾] › 44 targets"): from 5
 * targets, above the Fusion Tree card; the Sort wraps under it on a narrow line.
 */
export const TargetPicker = () => {
  const { labels, layout } = useCalculator();
  const { tab, setTab, targetList } = useTreeState();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  if (!targetList) return null;
  const all = tab === ALL_TARGETS;
  const entry = tab ? targetList.byShard.get(tab) : undefined;
  const prev = stepPicker(targetList, tab, -1);
  const next = stepPicker(targetList, tab, 1);
  const position = positionText(targetList, tab);
  return (
    // All targets has no per-target line under it: the card keeps its distance.
    <div
      role="group"
      aria-label="Target shown in the Fusion Tree"
      data-target-picker
      className={cn("@container/picker flex min-w-0 flex-wrap items-center gap-x-1 gap-y-2", all && "mb-3")}
    >
      <IconButton aria-label="Previous target" disabled={!prev} onClick={() => prev && setTab(prev)} className="size-9 pointer-coarse:size-11">
        <ChevronLeft />
      </IconButton>
      <button
        ref={setAnchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          // On a phone the list opens from the top of the screen: all of it above the phone bar and the bottom ad.
          if (!open && layout === "stack") e.currentTarget.scrollIntoView({ block: "start" });
          setOpen((o) => !o);
        }}
        className={cn(
          "focus-ring flex min-h-9 max-w-xl min-w-0 flex-1 basis-40 scroll-mt-3 cursor-pointer items-center gap-2 rounded-control border border-line-control bg-surface-well px-2.5 py-1 text-left transition-colors duration-(--duration-hover) hover:bg-surface-panel pointer-coarse:min-h-11",
          open && "border-select/60",
        )}
      >
        {all ? (
          <AllFace position={position} />
        ) : entry ? (
          <Face entry={entry} position={position} />
        ) : (
          <span className="min-w-0 truncate text-body text-fg-body">{(tab && labels[tab]?.name) ?? ""}</span>
        )}
        <ChevronDown
          aria-hidden
          className={cn("ml-auto size-3.5 shrink-0 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy", open && "rotate-180")}
        />
      </button>
      <IconButton aria-label="Next target" disabled={!next} onClick={() => next && setTab(next)} className="size-9 pointer-coarse:size-11">
        <ChevronRight />
      </IconButton>
      <span className="shrink-0 pl-1 text-secondary whitespace-nowrap tabular-nums text-fg-meta @max-[30rem]/picker:hidden">{position}</span>
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        label="Targets"
        width={Math.min(Math.max(anchor?.offsetWidth ?? 0, 400), 560)}
        className="flex flex-col overflow-hidden p-0"
      >
        <PickerPanel
          list={targetList}
          tab={tab}
          onPick={(shard) => {
            setTab(shard);
            setOpen(false);
          }}
        />
      </Popover>
    </div>
  );
};
