import { Link } from "react-router-dom";
import { Bone, cn, EmptyState, ErrorState, surface } from "../../../components/ui";

// The results column without a result (mockup-spec §3 "States", approved labels): no target (the Guide link stays, F05),
// the first run (bones at the real blocks' sizes, F06) and a failed run (never the empty state; "Try again" reruns, F05).

export const EmptyResults = () => (
  <EmptyState title="Pick a shard to see how to make it" className="@min-[36rem]/tool-main:min-h-56">
    New here?{" "}
    <Link to="/guide#start" className="hit-area focus-ring rounded-inner text-go-fg underline underline-offset-[3px] hover:text-fg">
      Read the Guide
    </Link>
  </EmptyState>
);

/** Today's CalculatorErrorState in words: the Bazaar request (Normal profile) is the usual cause; the raw error small. */
export const ErrorResults = ({ error, onRetry }: { error: Error | null; onRetry: () => void }) => {
  const detail = error?.message ?? "";
  return (
    <ErrorState
      title="Calculation failed"
      message={
        detail.includes("/bazaar")
          ? "Couldn't load Bazaar prices from Hypixel. Check your connection and try again."
          : "Something went wrong while calculating."
      }
      detail={detail || undefined}
      onRetry={onRetry}
    />
  );
};

/** The first run: the KPI strip, Materials Needed and the Fusion Tree as bones (decorative: the status line says it). */
export const ResultsSkeleton = () => (
  <div aria-hidden data-results-skeleton className="animate-pulse space-y-4 motion-reduce:animate-none">
    <div className={cn(surface.card, "flex flex-wrap items-end gap-x-6 gap-y-3 px-4 py-3.5")}>
      <div className="space-y-2">
        <Bone className="h-3 w-24" />
        <Bone className="h-7 w-20" />
      </div>
      <Bone className="mb-1 h-8 w-px" />
      <div className="space-y-2">
        <Bone className="h-3 w-20" />
        <Bone className="h-5 w-16" />
      </div>
      <div className="space-y-2">
        <Bone className="h-3 w-20" />
        <Bone className="h-5 w-20" />
      </div>
      <div className="space-y-2">
        <Bone className="h-3 w-20" />
        <Bone className="h-5 w-24" />
      </div>
    </div>
    <div className={cn(surface.card, "space-y-2.5 p-4")}>
      <Bone className="h-4 w-44" />
      <Bone className="h-6 w-full" />
      <Bone className="h-6 w-full" />
      <Bone className="h-6 w-full" />
      <Bone className="h-6 w-full" />
    </div>
    <div className={cn(surface.card, "space-y-2.5 p-4")}>
      <div className="flex justify-between gap-4">
        <Bone className="h-4 w-28" />
        <Bone className="h-7 w-32" />
      </div>
      <Bone className="h-7" />
      <Bone className="ml-4 h-7" />
      <Bone className="ml-8 h-7" />
      <Bone className="ml-12 h-7" />
      <Bone className="ml-12 h-7" />
      <Bone className="ml-8 h-7" />
      <Bone className="ml-4 h-7" />
      <Bone className="ml-8 h-7" />
    </div>
  </div>
);
