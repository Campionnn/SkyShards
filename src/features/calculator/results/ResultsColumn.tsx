import { useMemo, type ReactNode } from "react";
import { cn, ProgressLine } from "../../../components/ui";
import { ShareButton } from "../../share/ShareButton";
import { useCalculator } from "../context";
import { inventoryUsedByOutcome } from "../outcome";
import { kpiOf, statusText } from "./derive";
import { InventoryUsedCard } from "./InventoryUsedCard";
import { MaterialsCard } from "./MaterialsCard";
import { ResultKpis } from "./ResultKpis";
import { EmptyResults, ErrorResults, ResultsSkeleton } from "./States";
import { Suggestion } from "./Suggestion";

// The results column (mockup-spec §3, docs/revamp/calculator-revamp.md §4 lane `results`): the states (empty, first run,
// error), then the result — KPI strip, one suggestion, Materials Needed, Inventory Shards Used — and the Fusion Tree card
// (`treeCard`, lane `tree`). Recalculating keeps the last result (F06, F09); once the run is visibly slow it dims slightly
// (10 %: every text pair stays AA) under a 2 px line. A polite status line says what changed. `aria-busy` while a run is
// scheduled or running (the e2e helpers wait on it).
//
// Share (S8, placement B): the column's own top row, right-aligned, level with the settings column's h1 — a page action for
// the whole calculation, in every state (unavailable without a target). Phones (stack) have it in the phone bar instead;
// the shared view has none (ShareButton renders nothing there, and the row goes with it).

export const ResultsColumn = ({ treeCard }: { treeCard: ReactNode }) => {
  const { status, pending, slow, error, retry, outcome, outcomeTargets, ironManView, layout, shared } = useCalculator();
  // What the shown plan takes from the inventory (its trees' inventory leaves; empty without Use Inventory).
  const used = useMemo(() => inventoryUsedByOutcome(outcome, outcomeTargets), [outcome, outcomeTargets]);
  const shown = status === "result" || status === "recalc";
  const busy = status === "recalc" && slow;
  const said = statusText(status, slow, kpiOf(outcome, outcomeTargets, ironManView), ironManView);
  return (
    <div id="calc-results" role="region" aria-label="Results" aria-busy={pending} data-status={status} className="relative min-w-0 scroll-mt-4">
      <p role="status" className="sr-only">
        {said}
      </p>
      {layout !== "stack" && shared === null && (
        <div data-results-actions className="mb-4 flex min-h-8 items-center justify-end gap-2">
          <ShareButton />
        </div>
      )}
      {status === "empty" && <EmptyResults />}
      {status === "loading" && <ResultsSkeleton />}
      {status === "error" && <ErrorResults error={error} onRetry={retry} />}
      {shown && (
        <div className="relative">
          {busy && <ProgressLine className="absolute inset-x-0 -top-2.5" />}
          {/* No transition: a recalculation lands in milliseconds; the dim only shows for slow runs. */}
          <div data-results-body className={cn("space-y-4", busy && "opacity-90")}>
            <ResultKpis />
            <Suggestion used={used} />
            <MaterialsCard used={used} />
            <InventoryUsedCard used={used} />
            {treeCard}
          </div>
        </div>
      )}
    </div>
  );
};
