import type { OrderLevel } from "../../../services";

// The order book dialog's pure parts (unit-tested in book.test.ts): the depth chart's steps and ticks, the order lists'
// full prices, and where focus goes when a book that nothing on the page opened (a deep link) closes.

/** Levels further than this factor from the best prices would squash the chart, so they're cut off (as today). */
export const RANGE_FACTOR = 2;
/** 11 px Inter, tabular digits: about this wide per character (for the axis room and tick spacing). */
export const CHAR_PX = 6.6;

export interface DepthStep {
  price: number;
  /** Shards at this price or better. */
  total: number;
}

/** Each level with the running total of its side (best price first). */
export const cumulate = (levels: readonly OrderLevel[]): DepthStep[] => {
  let total = 0;
  return levels.map((level) => ({ price: level.price, total: (total += level.amount) }));
};

/** About `count` round tick values covering min..max (steps of 1, 2, 2.5 or 5 × a power of ten). */
export const niceTicks = (min: number, max: number, count: number): number[] => {
  const span = max - min;
  if (span <= 0) return [min];
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => span / s <= count + 1) ?? 10 * magnitude;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-9; value += step) ticks.push(value);
  return ticks;
};

/** A chart label's width at 11 px. */
export const textWidth = (text: string) => text.length * CHAR_PX;

/** An order list price in full ("25,312.3"): levels a tenth of a coin apart would all read "25.31K" (L55). */
export const fullPrice = (price: number) => price.toLocaleString(undefined, { maximumFractionDigits: 1 });

/**
 * Where focus goes when a book that nothing opened (a deep link: `book=1`) closes, instead of the body: the shard's own
 * "Show order book" button on the page (its row's), else the page's search box (not the header's site search).
 */
export const focusAfterBook = (shardName: string | null) => {
  const shown = (el: Element): el is HTMLElement => el instanceof HTMLElement && el.getClientRects().length > 0;
  const label = `Show order book: ${shardName}`;
  const button = shardName
    ? [...document.querySelectorAll("main [aria-label^='Show order book: ']")].find((el) => el.getAttribute("aria-label") === label && shown(el))
    : undefined;
  const search = [...document.querySelectorAll("main input[type='search']")].find(shown);
  const target = button ?? search;
  if (target instanceof HTMLElement) target.focus();
};
