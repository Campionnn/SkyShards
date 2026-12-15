import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn, surface } from "../../../components/ui";
import { getSpread, type OrderBook } from "../../../services";
import { formatLargeNumber } from "../../../utilities";
import { cumulate, niceTicks, RANGE_FACTOR, textWidth, type DepthStep } from "./depth";

// Today's market depth chart (components/profit/DepthChart.tsx, Steam-style: price along the bottom, buy orders building
// up to the left of the best buy order, sell offers to the right of the cheapest sell offer, the empty band between = the
// spread), on tokens. Drawn at its real pixel width (measured), not scaled from a fixed viewBox, so every label is 11 px at
// every width; `series-buy` / `series-sell`, the grid on `line` tokens, a crosshair + raised tooltip on hover (today's
// texts). The order list under it is the accessible version of its data.

/** Room for the rotated "Shards (total)" title. */
const Y_TITLE = 18;

interface Hover {
  x: number;
  side: "buy" | "sell" | "none";
  text: string;
}

const SWATCH = { buy: "bg-series-buy", sell: "bg-series-sell", none: "bg-fg-meta" } as const;

/** `height` grows with the width (200 px on phones). */
export const DepthChart = ({ book }: { book: OrderBook }) => {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<Hover | null>(null);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    setWidth(node.clientWidth);
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const height = width < 480 ? 200 : 248;

  const chart = useMemo(() => {
    const { buyOrders, sellOffers } = book;
    const bestBuy = buyOrders[0]?.price;
    const bestSell = sellOffers[0]?.price;
    if ((bestBuy === undefined && bestSell === undefined) || width === 0) return null;

    const low = (bestBuy ?? bestSell!) / RANGE_FACTOR;
    const high = (bestSell ?? bestBuy!) * RANGE_FACTOR;
    const buyShown = buyOrders.filter((level) => level.price >= low);
    const sellShown = sellOffers.filter((level) => level.price <= high);
    const hidden = buyOrders.length - buyShown.length + sellOffers.length - sellShown.length;
    const buy = cumulate(buyShown);
    const sell = cumulate(sellShown);
    const prices = [...buy, ...sell].map((step) => step.price);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const margin = (maxPrice - minPrice) * 0.05 || maxPrice * 0.05 || 1;
    const xMin = Math.max(0, minPrice - margin);
    const xMax = maxPrice + margin;
    const yMax = Math.max(buy.at(-1)?.total ?? 0, sell.at(-1)?.total ?? 0, 1) * 1.1;

    // The plot's box: the left edge leaves room for the widest amount label and the rotated title.
    const top = 8;
    const bottom = 38;
    const right = 10;
    const plotH = height - top - bottom;
    const yTicks = niceTicks(0, yMax, Math.max(2, Math.floor(plotH / 40))).filter((tick) => tick <= yMax);
    const left = Y_TITLE + Math.ceil(Math.max(...yTicks.map((tick) => textWidth(formatLargeNumber(tick))))) + 8;
    const plotW = Math.max(40, width - left - right);

    const x = (price: number) => left + ((price - xMin) / (xMax - xMin)) * plotW;
    const y = (amount: number) => top + plotH - (amount / yMax) * plotH;
    const base = y(0);

    // Price ticks: about one per 84 px, and none whose label would touch the one before.
    const xTicks: number[] = [];
    let lastRight = -Infinity;
    for (const tick of niceTicks(xMin, xMax, Math.max(2, Math.floor(plotW / 84)))) {
      if (tick < xMin || tick > xMax) continue;
      const half = textWidth(formatLargeNumber(tick)) / 2;
      const at = x(tick);
      if (at - half < lastRight + 8 || at + half > width) continue;
      xTicks.push(tick);
      lastRight = at + half;
    }

    const stepShape = (steps: DepthStep[], edge: number) => {
      if (steps.length === 0) return null;
      let line = `M ${x(steps[0].price)} ${base}`;
      steps.forEach((step, i) => {
        const next = steps[i + 1];
        line += ` L ${x(step.price)} ${y(step.total)} L ${next ? x(next.price) : edge} ${y(step.total)}`;
      });
      return { line, area: `${line} L ${edge} ${base} Z` };
    };

    return {
      spread: getSpread(book),
      buy,
      sell,
      bestBuy,
      bestSell,
      hidden,
      xMin,
      xMax,
      x,
      y,
      top,
      left,
      plotW,
      plotH,
      base,
      buyShape: stepShape(buy, left),
      sellShape: stepShape(sell, left + plotW),
      xTicks,
      yTicks,
    };
  }, [book, width, height]);

  const empty = book.buyOrders.length === 0 && book.sellOffers.length === 0;
  if (empty) return <p className="py-6 text-secondary text-fg-muted">No orders on either side.</p>;

  const onMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!chart) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const svgX = event.clientX - rect.left;
    if (svgX < chart.left || svgX > chart.left + chart.plotW) return setHover(null);
    const price = chart.xMin + ((svgX - chart.left) / chart.plotW) * (chart.xMax - chart.xMin);
    if (chart.bestBuy !== undefined && price <= chart.bestBuy) {
      const total = chart.buy.filter((step) => step.price >= price).at(-1)?.total ?? 0;
      setHover({ x: svgX, side: "buy", text: `${total.toLocaleString()} shards wanted at ${formatLargeNumber(price)} or more` });
    } else if (chart.bestSell !== undefined && price >= chart.bestSell) {
      const total = chart.sell.filter((step) => step.price <= price).at(-1)?.total ?? 0;
      setHover({ x: svgX, side: "sell", text: `${total.toLocaleString()} shards for sale at ${formatLargeNumber(price)} or less` });
    } else {
      setHover({ x: svgX, side: "none", text: `${formatLargeNumber(price)}: inside the spread, no orders` });
    }
  };

  const tenX = chart?.spread ? chart.x(chart.spread.tenPercentOffer) : null;
  // The "10% of spread" label sits left of its line, or right of it when the line is near the left edge.
  const tenLeft = tenX !== null && chart !== null && tenX - textWidth("10% of spread") - 4 < chart.left;

  return (
    <div className="space-y-1.5">
      <div ref={box} className="relative min-w-0" style={{ height }}>
        {chart && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            className="block touch-pan-y text-meta tabular-nums select-none"
            role="img"
            aria-label="Market depth chart: buy orders and sell offers by price"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {chart.yTicks.map((tick) => (
              <g key={`y${tick}`}>
                <line x1={chart.left} x2={chart.left + chart.plotW} y1={chart.y(tick)} y2={chart.y(tick)} className="stroke-line" strokeWidth={1} />
                <text x={chart.left - 6} y={chart.y(tick)} textAnchor="end" dominantBaseline="middle" className="fill-fg-meta">
                  {formatLargeNumber(tick)}
                </text>
              </g>
            ))}
            {chart.xTicks.map((tick) => (
              <text key={`x${tick}`} x={chart.x(tick)} y={chart.base + 15} textAnchor="middle" className="fill-fg-meta">
                {formatLargeNumber(tick)}
              </text>
            ))}
            <line x1={chart.left} x2={chart.left + chart.plotW} y1={chart.base} y2={chart.base} className="stroke-line-control" strokeWidth={1} />
            <text x={chart.left + chart.plotW / 2} y={height - 3} textAnchor="middle" className="fill-fg-muted">
              Price per shard (coins)
            </text>
            <text
              x={11}
              y={chart.top + chart.plotH / 2}
              textAnchor="middle"
              className="fill-fg-muted"
              transform={`rotate(-90 11 ${chart.top + chart.plotH / 2})`}
            >
              Shards (total)
            </text>
            {chart.buyShape && (
              <g>
                <path d={chart.buyShape.area} className="fill-series-buy/20" />
                <path d={chart.buyShape.line} fill="none" className="stroke-series-buy" strokeWidth={2} strokeLinejoin="round" />
              </g>
            )}
            {chart.sellShape && (
              <g>
                <path d={chart.sellShape.area} className="fill-series-sell/20" />
                <path d={chart.sellShape.line} fill="none" className="stroke-series-sell" strokeWidth={2} strokeLinejoin="round" />
              </g>
            )}
            {tenX !== null && (
              <g>
                <line x1={tenX} x2={tenX} y1={chart.top} y2={chart.base} className="stroke-series-sell" strokeWidth={1.5} strokeDasharray="6 4" />
                <text x={tenX + (tenLeft ? 4 : -4)} y={chart.top + 10} textAnchor={tenLeft ? "start" : "end"} className="fill-fg-muted">
                  10% of spread
                </text>
              </g>
            )}
            {hover && <line x1={hover.x} x2={hover.x} y1={chart.top} y2={chart.base} className="stroke-fg-body" strokeWidth={1} strokeDasharray="3 3" />}
          </svg>
        )}
        {hover && width > 0 && (
          <div
            className={cn(surface.raised, "pointer-events-none absolute top-1 max-w-[calc(100%-1rem)] px-2 py-1 text-secondary whitespace-nowrap text-fg-body")}
            // Keep the tooltip on the side of the crosshair that has room.
            style={hover.x < width / 2 ? { left: hover.x + 8 } : { right: width - hover.x + 8 }}
          >
            <span aria-hidden className={cn("mr-1.5 inline-block size-2 rounded-full align-middle", SWATCH[hover.side])} />
            {hover.text}
          </div>
        )}
      </div>
      {chart && chart.hidden > 0 && (
        <p className="text-meta text-fg-meta">
          {chart.hidden} price {chart.hidden === 1 ? "level lies" : "levels lie"} far from the spread and {chart.hidden === 1 ? "isn't" : "aren't"} drawn; the
          order list has them.
        </p>
      )}
    </div>
  );
};
