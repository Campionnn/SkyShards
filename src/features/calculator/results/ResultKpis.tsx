import { useEffect, useState } from "react";
import { KpiStrip } from "../../../components/ui";
import { DataService } from "../../../services/dataService";
import { useCalculator } from "../context";
import { kpiOf } from "./derive";
import { ageText, kpiItems, NO_PRICE } from "./kpi";

// The KPI strip (mockup-spec §3, F42/F43/F58/F64): the shown outcome's headline numbers in its own units, and on the
// Normal profile how old the Bazaar prices are (F41: the snapshot is loaded once per visit; Hypixel's `lastUpdated`).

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

export const ResultKpis = () => {
  const { outcome, outcomeTargets, ironManView } = useCalculator();
  const age = useBazaarAge(!ironManView);
  const kpi = kpiOf(outcome, outcomeTargets, ironManView);
  if (!kpi) return null;
  const items = kpiItems(kpi, ironManView).map((item) =>
    item.value === NO_PRICE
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
  return <KpiStrip label="Result" items={items} footer={age ? `Bazaar prices · ${age}` : undefined} />;
};
