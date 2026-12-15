import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn, DialogFrame, InfoHint, LinkButton, ModalDialog } from "../../../components/ui";
import { pricesAge, useNow } from "../../../components/profit/freshness";
import { countOrders, getSpread, type OrderBook, type OrderLevel } from "../../../services";
import { formatLargeNumber } from "../../../utilities";
import { ShardLabel } from "../../shard/ShardLabel";
import { useProfits } from "../context";
import { DepthChart } from "./DepthChart";
import { cumulate, focusAfterBook, fullPrice } from "./depth";

// Today's order book modal (components/profit/OrderBookModal.tsx) on the kit (P6.4, the approved mockup's dialog):
// "Order book: <ShardLabel>" (the name opens the shard's peek above the dialog), the sides' summary (today's sentences in
// "(?)" hints, L52/L53), the depth chart, "Show order list" → Buy orders | Sell offers (Price · Amount · Orders · Total,
// prices in full, L54/L55; sticky heads; side by side from 40 rem of dialog body, stacked below), the snapshot line (L56).
// Escape / ✕ close; focus goes back to the button that opened it, or after a deep-linked book to the shard's own book button.

const DOT = { buy: "bg-series-buy", sell: "bg-series-sell" } as const;
type Side = keyof typeof DOT;

const Dot = ({ side }: { side: Side }) => <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[side])} />;

/** One side's headline: what it is (its hint), the best price, how much is listed (today's texts). */
const SideSummary = ({ side, levels, alignRight = false }: { side: Side; levels: OrderLevel[]; alignRight?: boolean }) => {
  const title = side === "buy" ? "Buy orders" : "Sell offers";
  const best = levels[0]?.price;
  const amount = levels.reduce((sum, level) => sum + level.amount, 0);
  return (
    <div className={cn("min-w-0 space-y-0.5", alignRight && "text-right")}>
      <div className={cn("flex items-center gap-1.5 text-body font-semibold text-fg", alignRight && "justify-end")}>
        <Dot side={side} />
        {title}
        <InfoHint title={title} width={240} label={`About ${title}`}>
          {side === "buy" ? "What instant sells fill, highest first." : "What instant buys take, cheapest first."}
        </InfoHint>
      </div>
      <div className="text-secondary text-fg-meta">
        best <span className="text-body font-semibold text-fg tabular-nums">{best === undefined ? "–" : formatLargeNumber(best)}</span>
      </div>
      <p className="text-secondary text-fg-muted tabular-nums">
        {countOrders(levels)} orders, {amount.toLocaleString()} {side === "buy" ? "total shards can be sold" : "total shards can be bought"}
      </p>
    </div>
  );
};

const SpreadSummary = ({ book, className }: { book: OrderBook; className?: string }) => {
  const spread = getSpread(book);
  return (
    <div className={cn("min-w-0 text-secondary text-fg-meta tabular-nums", className)}>
      <div>Spread</div>
      {spread ? (
        <>
          <div>
            <span className="text-body font-semibold text-fg">{formatLargeNumber(spread.spread)}</span> · {(spread.percent * 100).toFixed(1)}%
          </div>
          <div className="inline-flex items-center gap-1.5">
            <span aria-hidden className="w-3 border-t-2 border-dashed border-series-sell" />
            10% offer <span className="text-fg-body">{formatLargeNumber(spread.tenPercentOffer)}</span>
            <InfoHint title="10% offer" width={260} label="About 10% offer">
              The in-game &quot;10% of spread&quot; sell offer: the cheapest sell offer minus a tenth of the spread
            </InfoHint>
          </div>
        </>
      ) : (
        <div className="text-fg-meta">–</div>
      )}
    </div>
  );
};

/** Buy side left, the spread in the middle, sell side right (the chart's order); on a narrow body the spread goes below. */
const BookHeader = ({ book }: { book: OrderBook }) => (
  <div className="grid grid-cols-2 gap-x-3 gap-y-2 @min-[34rem]/book:grid-cols-[1fr_auto_1fr]">
    <SideSummary side="buy" levels={book.buyOrders} />
    <SpreadSummary book={book} className="col-span-2 row-start-2 @min-[34rem]/book:col-span-1 @min-[34rem]/book:row-start-auto @min-[34rem]/book:text-center" />
    <SideSummary side="sell" levels={book.sellOffers} alignRight />
  </div>
);

const HEAD = "border-b border-line bg-surface-panel px-2 py-1 text-right text-label text-fg-meta uppercase";
const CELL = "border-b border-line px-2 py-1 text-right";

/** One side as a table with a running total (how deep each price goes); the head sticks to the dialog body's top. */
const OrderSide = ({ side, levels }: { side: Side; levels: OrderLevel[] }) => {
  const title = side === "buy" ? "Buy orders" : "Sell offers";
  const titleId = useId();
  const steps = cumulate(levels);
  return (
    <div className="min-w-0">
      <table className="w-full border-separate border-spacing-0 text-secondary tabular-nums" aria-labelledby={titleId}>
        {/* -top-4: sticks at the scroller's edge, over DialogFrame's 1rem top padding (rows don't show through above it). */}
        <thead className="sticky -top-4 z-(--z-sticky)">
          <tr>
            <th colSpan={4} className="bg-surface-panel pt-0.5 pb-1 text-left">
              {/* h3 under the dialog's h2 title. */}
              <h3 id={titleId} className="flex items-center gap-1.5 text-body font-semibold text-fg">
                <Dot side={side} />
                {title}
              </h3>
            </th>
          </tr>
          <tr>
            <th scope="col" className={HEAD}>
              Price
            </th>
            <th scope="col" className={HEAD}>
              Amount
            </th>
            <th scope="col" className={HEAD}>
              <span className="inline-flex items-center justify-end gap-1">
                Orders
                <InfoHint title="Orders" width={220} label="About Orders">
                  Number of orders at this price
                </InfoHint>
              </span>
            </th>
            <th scope="col" className={HEAD}>
              <span className="inline-flex items-center justify-end gap-1">
                Total
                <InfoHint title="Total" width={220} label="About Total">
                  Amount at this price or better
                </InfoHint>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {levels.length === 0 ? (
            <tr>
              <td colSpan={4} className="py-4 text-fg-muted">
                No orders.
              </td>
            </tr>
          ) : (
            levels.map((level, i) => (
              <tr key={level.price}>
                <td className={cn(CELL, "text-fg-body")}>{fullPrice(level.price)}</td>
                <td className={cn(CELL, "text-fg-body")}>{level.amount.toLocaleString()}</td>
                <td className={cn(CELL, "text-fg-muted")}>{level.orders}</td>
                <td className={cn(CELL, "text-fg-muted")}>{steps[i].total.toLocaleString()}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};

/** The dialog for one shard (keyed by it, so the list toggle starts closed for each shard). */
const BookDialog = ({ shardId }: { shardId: string }) => {
  const { market, closeBook } = useProfits();
  const now = useNow(5000);
  const [showList, setShowList] = useState(false);
  const titleId = useId();
  const listId = useId();
  // What had focus when the dialog opened (read before ModalDialog's effect moves it): a book button, or nothing (the
  // body) when a deep link (`book=1`) opened it.
  const [opener] = useState(() => document.activeElement);
  const loaded = market.loaded;
  if (!loaded) return null;
  const book = loaded.orderBooks[shardId];
  const shard = loaded.data.shards[shardId];
  const age = pricesAge(loaded.updatedAt, now);
  const close = () => {
    closeBook();
    // ModalDialog gives focus back to the opener; with none (or one that is gone): the shard's own book button, else the
    // page's search box, instead of the body.
    if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) return;
    window.setTimeout(() => focusAfterBook(shard?.name ?? null), 0);
  };
  return (
    <ModalDialog labelledBy={titleId} onClose={close} maxWidth="max-w-3xl" align="top">
      <DialogFrame
        id={titleId}
        title={<>Order book: {shard ? <ShardLabel shard={{ id: shardId, name: shard.name, rarity: shard.rarity }} size="m" truncate /> : shardId}</>}
        onClose={close}
      >
        <div className="@container/book space-y-4">
          {book ? (
            <>
              <BookHeader book={book} />
              <DepthChart book={book} />
              <LinkButton
                aria-expanded={showList}
                aria-controls={listId}
                onClick={() => setShowList((shown) => !shown)}
                className="inline-flex items-center gap-1"
              >
                {showList ? "Hide order list" : "Show order list"}
                <ChevronDown aria-hidden className={cn("size-3.5 transition-transform duration-(--duration-ink) ease-snappy", showList && "rotate-180")} />
              </LinkButton>
              {showList && (
                <div id={listId} className="grid gap-x-6 gap-y-5 @min-[40rem]/book:grid-cols-2">
                  <OrderSide side="buy" levels={book.buyOrders} />
                  <OrderSide side="sell" levels={book.sellOffers} />
                </div>
              )}
            </>
          ) : (
            <p className="text-body text-fg-muted">This shard isn&apos;t on the Bazaar.</p>
          )}
          <p className="text-meta text-fg-meta">
            The Bazaar API shows the top 30 price levels per side, from the snapshot loaded{age === null ? ": unknown" : ` ${age}`}.
          </p>
        </div>
      </DialogFrame>
    </ModalDialog>
  );
};

/** The order book of `bookShardId` (a book button, or a `book=1` link); nothing while none is open. */
export const OrderBookDialog = () => {
  const { bookShardId, market } = useProfits();
  if (!bookShardId || !market.loaded) return null;
  return <BookDialog key={bookShardId} shardId={bookShardId} />;
};
