import type { ReactNode } from "react";
import { cn } from "../../../components/ui";
import { countOrders, getSpread, type OrderBook, type OrderLevel } from "../../../services";
import { formatLargeNumber } from "../../../utilities";

// The top of a shard's order book in one line (L45): best buy order · spread · cheapest sell offer, with the orders and
// shards behind each side. No inline chart: "Show order book" opens the dialog with the chart and the lists.

const DOT = { buy: "bg-series-buy", sell: "bg-series-sell" } as const;

const Side = ({ side, levels }: { side: keyof typeof DOT; levels: OrderLevel[] }) => {
  const best = levels[0]?.price;
  const shards = levels.reduce((sum, level) => sum + level.amount, 0);
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      <span aria-hidden className={cn("size-2 shrink-0 self-center rounded-full", DOT[side])} />
      <span className="text-fg-meta">{side === "buy" ? "Buy orders" : "Sell offers"}</span>
      <span className="font-semibold text-fg">{best === undefined ? "–" : formatLargeNumber(best)}</span>
      <span className="text-fg-meta">
        · {countOrders(levels).toLocaleString()} orders, {shards.toLocaleString()} shards
      </span>
    </span>
  );
};

/** `name`: the shard's label, when the row has more than one shard (whose book this is). */
export const BookLine = ({ book, name, className }: { book: OrderBook | undefined; name?: ReactNode; className?: string }) => {
  const spread = getSpread(book);
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-secondary tabular-nums", className)}>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-label text-fg-meta uppercase">Order book</span>
        {name}
      </span>
      {book ? (
        <>
          <Side side="buy" levels={book.buyOrders} />
          <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-fg-meta">Spread</span>
            <span className="font-semibold text-fg">{spread ? formatLargeNumber(spread.spread) : "–"}</span>
            {spread && <span className="text-fg-meta">· {(spread.percent * 100).toFixed(1)}%</span>}
          </span>
          <Side side="sell" levels={book.sellOffers} />
        </>
      ) : (
        <span className="text-fg-muted">This shard isn&apos;t on the Bazaar.</span>
      )}
    </div>
  );
};
