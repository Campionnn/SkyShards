import { RefreshCw } from "lucide-react";
import { cn, KitButton } from "../../../components/ui";
import { pricesAge, useNow } from "../../../components/profit/freshness";
import type { ProfitsMarket } from "../context";

// The header's freshness (today's texts): "Bazaar prices from 26s ago" (phones: "Prices 26s ago") ticking every 5 s with the
// full date as its title, Refresh, "Already the newest prices · …" when a Refresh brings the same snapshot (final-verify
// P2), and today's line when a refresh fails (the rows keep the prices loaded before).

export const Freshness = ({ market, compact = false, className }: { market: ProfitsMarket; compact?: boolean; className?: string }) => {
  const now = useNow(5000);
  const { loaded, refreshing, refresh, unchanged, failed } = market;
  const age = loaded ? pricesAge(loaded.updatedAt, now) : null;
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-secondary text-fg-muted", className)} aria-live="polite" data-prf-freshness>
      {loaded && (
        <span title={loaded.updatedAt === null ? undefined : new Date(loaded.updatedAt).toLocaleString()} className="tabular-nums">
          {compact ? "Prices" : "Bazaar prices from"}
          {age === null && ":"} <span className="text-fg-body">{age ?? "unknown"}</span>
        </span>
      )}
      <KitButton variant="ghost" size="sm" onClick={refresh} disabled={refreshing} aria-label="Refresh">
        <RefreshCw aria-hidden className={cn("size-3.5", refreshing && "animate-spin motion-reduce:animate-none")} />
        {!compact && "Refresh"}
      </KitButton>
      {unchanged && !refreshing && <span className="text-fg-meta">Already the newest prices · Hypixel updates them about once a minute</span>}
      {failed && loaded && <span className="text-problem">Could not refresh Bazaar prices; showing prices from{age === null ? ": unknown" : ` ${age}`}.</span>}
    </div>
  );
};

/** The author credit as a footer line (D7): above the site footer, quiet. */
export const CreditLine = ({ className }: { className?: string }) => (
  <p className={cn("text-secondary text-fg-meta", className)} data-prf-credit>
    Profits page by{" "}
    <a
      href="https://github.com/MoltenOre"
      target="_blank"
      rel="noopener noreferrer"
      className="focus-ring rounded-inner text-fg-body underline decoration-fg-meta underline-offset-[3px] hover:text-fg"
    >
      MoltenOre
    </a>{" "}
    ·{" "}
    <a
      href="https://ko-fi.com/moltenore"
      target="_blank"
      rel="noopener noreferrer"
      className="focus-ring rounded-inner text-fg-body underline decoration-fg-meta underline-offset-[3px] hover:text-fg"
    >
      Buy him a coffee
    </a>
  </p>
);
