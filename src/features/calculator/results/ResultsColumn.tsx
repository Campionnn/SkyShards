import type { ReactNode } from "react";
import { useCalculator } from "../context";

// STUB (lead, S4): lane `results` owns this file and replaces it with the results column (mockup-spec §3): states, KPI
// strip, suggestions, Materials Needed, Inventory Shards Used, then `treeCard` (lane `tree`) while there is a result.
export const ResultsColumn = ({ treeCard }: { treeCard: ReactNode }) => {
  const { status, pending } = useCalculator();
  return (
    <div id="calc-results" aria-busy={pending} data-status={status}>
      {(status === "result" || status === "recalc") && treeCard}
    </div>
  );
};
