import type { MarketSettings } from "../../services";
import type { RecipeTree } from "../../types/types";
import type { ProfitRequest, ProfitResponse, TableView, ViewQuery } from "./tableView";
import type { Loaded } from "./types";

/*
 * The main thread's side of the profit worker: one worker for the page's lifetime, the current
 * market sent to it once per load (not per request), then small view and tree requests.
 */

type Pending = { resolve: (response: ProfitResponse) => void; reject: (error: Error) => void };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
/** Each market object gets an id; the worker holds the last one sent. */
const marketIds = new WeakMap<Loaded, number>();
let nextMarketId = 1;
let sentMarketId: number | null = null;

const failAll = (error: Error) => {
  for (const { reject } of pending.values()) reject(error);
  pending.clear();
};

const getWorker = (): Worker => {
  if (worker) return worker;
  const created = new Worker(new URL("../../workers/profitWorker.ts", import.meta.url), { type: "module" });
  created.onmessage = (event: MessageEvent<ProfitResponse>) => {
    const response = event.data;
    const waiting = pending.get(response.id);
    if (!waiting) return;
    pending.delete(response.id);
    waiting.resolve(response);
  };
  created.onerror = (event) => {
    // A broken worker is replaced on the next request; whatever it was doing is lost.
    failAll(new Error(event.message || "Profit worker failed"));
    created.terminate();
    worker = null;
    sentMarketId = null;
  };
  return (worker = created);
};

/** Sends `loaded` to the worker unless it already has it, and returns its id. */
const syncMarket = (target: Worker, loaded: Loaded): number => {
  let marketId = marketIds.get(loaded);
  if (marketId === undefined) marketIds.set(loaded, (marketId = nextMarketId++));
  if (sentMarketId !== marketId) {
    target.postMessage({ type: "market", marketId, loaded } satisfies ProfitRequest);
    sentMarketId = marketId;
  }
  return marketId;
};

const ask = (build: (id: number, marketId: number) => ProfitRequest, loaded: Loaded): Promise<ProfitResponse> => {
  const target = getWorker();
  const marketId = syncMarket(target, loaded);
  const id = nextId++;
  return new Promise<ProfitResponse>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    target.postMessage(build(id, marketId));
  });
};

const unwrap = <T extends ProfitResponse["type"]>(response: ProfitResponse, type: T): Extract<ProfitResponse, { type: T }> | null => {
  if (response.type === "error") throw new Error(response.message);
  return response.type === type ? (response as Extract<ProfitResponse, { type: T }>) : null;
};

/**
 * One tab's view, worked out in the worker; null when a newer view request on the same `channel` replaced it.
 * Views asked at the same time for different purposes (the table, a one-row headline) use different channels.
 */
export const requestView = async (loaded: Loaded, query: ViewQuery, channel?: string): Promise<TableView<unknown> | null> =>
  unwrap(await ask((id, marketId) => ({ type: "view", id, marketId, query, channel }), loaded), "view")?.view ?? null;

/** The quantified tree of a Fusion chains row (for its details), worked out in the worker. */
export const requestChainTree = async (loaded: Loaded, settings: MarketSettings, outputId: string): Promise<RecipeTree | null> =>
  unwrap(await ask((id, marketId) => ({ type: "chainTree", id, marketId, settings, outputId }), loaded), "chainTree")?.tree ?? null;
