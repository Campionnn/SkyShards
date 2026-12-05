import { createProfitServer, type ProfitRequest, type ProfitResponse } from "../components/profit/tableView";

/**
 * The Profits page worker: it keeps the loaded market and builds, filters and sorts each tab's
 * rows (components/profit/tableView.ts), sending back only the rows on screen. Spawned once by
 * components/profit/profitClient.ts.
 */

const server = createProfitServer((response) => (postMessage as (message: ProfitResponse) => void)(response));

self.onmessage = (event: MessageEvent<ProfitRequest>) => server.receive(event.data);
