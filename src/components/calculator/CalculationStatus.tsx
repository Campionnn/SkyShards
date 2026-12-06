import { Menu, RotateCcw, TriangleAlert } from "lucide-react";
import type { WorkerProgress } from "../../services";

/** Progress bar shown while a calculation runs. */
export const CalculationProgress = ({ progress }: { progress: WorkerProgress | null }) => {
  const percent = Math.round((progress?.progress || 0) * 100);

  return (
    <div className="bg-purple-500/10 border border-purple-500/20 rounded-md p-3">
      <div className="flex items-center justify-between">
        <div className="text-white text-sm font-medium">{progress?.message || "Calculating..."}</div>
        {typeof progress?.progress === "number" && <div className="text-purple-300 text-xs">{percent}%</div>}
      </div>
      <div className="mt-2 h-2 bg-white/10 rounded">
        <div className="h-2 bg-purple-400 rounded" style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
    </div>
  );
};

/**
 * The progress bar over a result that is being recalculated. It takes no space (the result
 * doesn't move) and sticks to the top of the screen while the result scrolls under it.
 */
export const RecalculatingOverlay = ({ progress }: { progress: WorkerProgress | null }) => (
  <div className="sticky top-2 z-10 h-0">
    <div className="bg-slate-950 rounded-md shadow-lg shadow-black/40">
      <CalculationProgress progress={progress} />
    </div>
  </div>
);

/** Placeholder before anything has been calculated. */
export const CalculatorEmptyState = () => (
  <div className="text-center py-10 bg-white/5 border border-white/10 rounded-md">
    <div className="max-w-md mx-auto space-y-3">
      <div className="w-12 h-12 bg-purple-500/20 border border-purple-500/20 rounded-md flex items-center justify-center mx-auto">
        <Menu className="w-6 h-6 text-purple-400" />
      </div>
      <h3 className="text-lg font-medium text-white">Ready to Calculate</h3>
      <h5 className="text-sm font-medium text-white">
        If this is your first time using SkyShards, check out the{" "}
        <a href="/guide" className="underline text-purple-300 hover:text-purple-200">
          guide!
        </a>
      </h5>
      <p className="text-slate-400 text-sm mt-1">Configure your settings and select a shard to see optimal fusion paths</p>
    </div>
  </div>
);

/**
 * A calculation that failed, in place of the result (never the empty state): what happened,
 * the raw error for bug reports, and Try again. The usual cause is the Bazaar request
 * (Normal profile) failing; DataService drops a failed request, so a retry fetches again.
 */
export const CalculatorErrorState = ({ error, onRetry }: { error: Error; onRetry: () => void }) => (
  <div role="alert" className="text-center py-10 bg-white/5 border border-white/10 rounded-md">
    <div className="max-w-md mx-auto space-y-3 px-3">
      <div className="w-12 h-12 bg-red-500/20 border border-red-500/20 rounded-md flex items-center justify-center mx-auto">
        <TriangleAlert className="w-6 h-6 text-red-400" />
      </div>
      <h3 className="text-lg font-medium text-white">Calculation failed</h3>
      <p className="text-slate-300 text-sm">
        {error.message.includes("/bazaar")
          ? "Couldn't load Bazaar prices from Hypixel. Check your connection and try again."
          : "Something went wrong while calculating."}
      </p>
      <p className="text-slate-500 text-xs break-words">{error.message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-500/10 border border-purple-500/20 hover:border-purple-400/30 hover:bg-purple-500/20 rounded-md text-white text-sm font-medium transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/50"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        Try again
      </button>
    </div>
  </div>
);
