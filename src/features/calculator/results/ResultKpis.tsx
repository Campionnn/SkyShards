import { useEffect, useMemo, useState } from "react";
import { cn, KpiStrip, LinkButton } from "../../../components/ui";
import { DataService } from "../../../services/dataService";
import { useCalculator } from "../context";
import { ownResults } from "../outcome";
import { useTreeState } from "../tree/treeState";
import { kpiOf } from "./derive";
import { ageText, kpiItems, mostOf, NO_PRICE, NO_PRICE_TITLE, type MostOf } from "./kpi";

// The KPI strip (mockup-spec §3, F42/F43/F58/F64): the shown outcome's headline numbers in its own units, and on the
// Normal profile how old the Bazaar prices are (F41: the snapshot is loaded once per visit; Hypixel's `lastUpdated`).
// From 4 targets (S4 follow-up, critique §1c) a line under it names the targets that take most of the total ("Most of the
// time: Sparrow 21 hr · Seagull 21 hr · Bitbug 7 hr 50 min"); each name shows that target's Fusion Tree.

/** Normal: when Hypixel last updated the Bazaar snapshot the prices come from (DataService's cached load), ticking each minute. */
const useBazaarAge = (enabled: boolean): string | null => {
  const [at, setAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    DataService.getInstance()
      .loadBazaarUpdatedAt()
      .then((value) => {
        if (!alive) return;
        setAt(value);
        setNow(Date.now());
      })
      .catch(() => {});
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      alive = false;
      clearInterval(tick);
    };
  }, [enabled]);
  return enabled && at !== null ? ageText(at, now) : null;
};

/** "Most of the time: Sparrow 21 hr · …": a name shows its target's tree and scrolls the Fusion Tree card into view. */
const MostOfLine = ({ most }: { most: MostOf }) => {
  const { labels, ironManView } = useCalculator();
  const { setTab } = useTreeState();
  const show = (shard: string) => {
    setTab(shard);
    const tree = document.getElementById("calc-tree");
    tree?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    // Keyboard users land in that tree (its one Tab stop); the Steps view has none, so focus stays here.
    requestAnimationFrame(() => tree?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus({ preventScroll: true }));
  };
  return (
    // A wrapping row of "name time" pairs (a pair never splits); on touch each name is a 44 px target.
    <p data-most-of className="mt-1.5 flex flex-wrap items-center gap-x-1.5 px-4 text-secondary text-fg-muted">
      <span>{most.label}</span>
      {most.items.map(({ shard, cost }, i) => {
        const name = labels[shard]?.name ?? shard;
        return (
          <span key={shard} className="inline-flex items-center gap-1 whitespace-nowrap">
            <LinkButton
              aria-label={`${name}: show its Fusion Tree`}
              onClick={() => show(shard)}
              className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
            >
              {name}
            </LinkButton>
            <span className={cn("tabular-nums", ironManView ? "text-time" : "text-coin")}>{cost}</span>
            {/* The separator ends a pair, so a wrapped line never starts with one. */}
            {i < most.items.length - 1 && <span aria-hidden>·</span>}
          </span>
        );
      })}
    </p>
  );
};

export const ResultKpis = () => {
  const { outcome, outcomeTargets, ironManView } = useCalculator();
  const age = useBazaarAge(!ironManView);
  const most = useMemo(() => mostOf(ownResults(outcome, outcomeTargets), outcomeTargets.length, ironManView), [outcome, outcomeTargets, ironManView]);
  const kpi = kpiOf(outcome, outcomeTargets, ironManView);
  if (!kpi) return null;
  // The "no Bazaar price" dash says why to screen readers too (a time or cost that isn't finite is a plain "—").
  const items = kpiItems(kpi, ironManView).map((item) =>
    item.value === NO_PRICE && item.title === NO_PRICE_TITLE
      ? {
          ...item,
          value: (
            <>
              {NO_PRICE}
              <span className="sr-only"> (a target has no Bazaar price)</span>
            </>
          ),
        }
      : item,
  );
  const strip = <KpiStrip label="Result" items={items} footer={age ? `Bazaar prices · ${age}` : undefined} />;
  if (!most) return strip;
  return (
    <div>
      {strip}
      <MostOfLine most={most} />
    </div>
  );
};
