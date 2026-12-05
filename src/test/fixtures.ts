import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { vi } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../constants";
import type { CalculationFormData } from "../schemas";
import type { CalculationParams, Data, FusionJson, InventoryRecipeTree, Recipe, RecipeTree } from "../types/types";

export const PUBLIC_DIR = fileURLToPath(new URL("../../public/", import.meta.url));

const readJson = <T>(name: string): T => JSON.parse(readFileSync(PUBLIC_DIR + name, "utf8")) as T;

/**
 * The real shipped data, not a fixture copy. Goldens are only meaningful if they
 * are pinned against what the app actually loads; the cost of that is that a
 * `update-fusions.yml` data sync legitimately changes the snapshots.
 */
export const loadFusionJson = () => readJson<FusionJson>("fusion-data.json");
export const loadDefaultRates = () => readJson<Record<string, number>>("rates.json");

export const makeParams = (overrides: Partial<CalculationParams> = {}): CalculationParams => ({
  ...DEFAULT_CALCULATION_PARAMS,
  ...overrides,
});

/**
 * Stand-in Bazaar prices for the `rateAsCoinValue` path, derived from rates.json so
 * they are deterministic and committed. Cheaper-to-farm shards come out cheaper to
 * buy, which is the shape of the real price data.
 */
export const coinValueRates = (): Record<string, number> => {
  const rates = loadDefaultRates();
  const prices: Record<string, number> = {};
  for (const [shardId, rate] of Object.entries(rates)) {
    if (rate > 0) prices[shardId] = Math.round(1_000_000 / rate);
  }
  return prices;
};

/** 6 significant figures, so a genuine math change shows but float reassociation doesn't. */
export const fmtCost = (n: number | undefined): string => {
  if (n === undefined) return "<missing>";
  if (!isFinite(n)) return n > 0 ? "Infinity" : "-Infinity";
  return n.toPrecision(6);
};

const fmtRecipe = (recipe: Recipe): string => `${recipe.inputs[0]}+${recipe.inputs[1]} x${recipe.outputQuantity}${recipe.isReptile ? " reptile" : ""}`;

/**
 * One line per shard: `cost <- how it is made`. Sorted by shard id so the snapshot
 * diff points at the shards that actually moved.
 */
export const summarizeMinCosts = (data: Data, minCosts: Map<string, number>, choices: Map<string, { recipe: Recipe | null }>): string[] =>
  Object.keys(data.shards)
    .sort()
    .map((shardId) => {
      const recipe = choices.get(shardId)?.recipe;
      return `${shardId} ${fmtCost(minCosts.get(shardId))} <- ${recipe ? fmtRecipe(recipe) : "direct"}`;
    });

/**
 * Indented tree dump covering every field assignQuantities writes. Handles both tree
 * shapes: the inventory variant adds `method: "inventory"` leaves and array nodes
 * (a node split across several ways of satisfying it).
 */
export const serializeTree = (tree: RecipeTree | InventoryRecipeTree, depth = 0): string[] => {
  const pad = "  ".repeat(depth);

  if (Array.isArray(tree)) {
    return [`${pad}split:`, ...tree.flatMap((branch) => serializeTree(branch, depth + 1))];
  }

  switch (tree.method) {
    case "direct":
      return [`${pad}${tree.shard} direct qty=${tree.quantity}`];

    case "inventory":
      return [`${pad}${tree.shard} inventory qty=${tree.quantity}`];

    case "recipe":
      return [
        `${pad}${tree.shard} recipe qty=${tree.quantity} crafts=${tree.craftsNeeded} [${fmtRecipe(tree.recipe)}]`,
        ...serializeTree(tree.inputs[0], depth + 1),
        ...serializeTree(tree.inputs[1], depth + 1),
      ];

    case "cycle":
      return [
        `${pad}${tree.shard} cycle qty=${tree.quantity} crafts=${tree.craftsNeeded} mult=${fmtCost(tree.multiplier)}`,
        ...tree.steps.map((step) => `${pad}  step ${step.outputShard} = ${fmtRecipe(step.recipe)}`),
        `${pad}  inputRecipe:`,
        ...serializeTree(tree.inputRecipe, depth + 2),
        `${pad}  cycleInputs:`,
        ...tree.cycleInputs.flatMap((input) => serializeTree(input, depth + 2)),
      ];
  }
};

/** Map -> plain object, sorted, so snapshots are stable and readable. */
export const sortedEntries = (map: Map<string, number>): Record<string, number> =>
  Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));

/**
 * `fmtCost` as a number: 6 significant figures, so snapshots read `0.0123457` rather
 * than `"0.0123457"`. Integers (shard counts, crafts, coin totals made of integer
 * prices) and ±Infinity/NaN are kept exactly.
 */
export const roundSig = (n: number): number => (Number.isInteger(n) || !Number.isFinite(n) ? n : Number(n.toPrecision(6)));

/**
 * The calculator form a first-time visitor starts with: a copy of `DEFAULT_FORM` in
 * `context/CalculatorStateContext.tsx` (not exported there), after `CalculatorForm`'s
 * effects have run (`moneyPerHour` empty = Infinity, craft penalty 0.8 s for Ironman).
 */
export const makeForm = (overrides: Partial<CalculationFormData> = {}): CalculationFormData => ({
  shard: "",
  quantity: 1,
  hunterFortune: 0,
  excludeChameleon: false,
  frogBonus: false,
  newtLevel: 0,
  salamanderLevel: 0,
  lizardKingLevel: 0,
  leviathanLevel: 0,
  pythonLevel: 0,
  kingCobraLevel: 0,
  seaSerpentLevel: 0,
  tiamatLevel: 0,
  crocodileLevel: 0,
  kuudraTier: "none",
  moneyPerHour: Infinity,
  customKuudraTime: false,
  kuudraTimeSeconds: null,
  noWoodenBait: false,
  ironManView: true,
  instantBuyPrices: false,
  craftPenalty: 0.8,
  materialsOnly: false,
  selectedShardKeys: [],
  shardQuantities: [],
  ...overrides,
});

/**
 * Minimal in-memory `localStorage` (the vitest environment is `node`, so there isn't
 * one). `install` puts a fresh, empty one on `globalThis` and returns it.
 */
export class FakeStorage {
  private map = new Map<string, string>();
  static install(): FakeStorage {
    const storage = new FakeStorage();
    vi.stubGlobal("localStorage", storage);
    return storage;
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
}

type WorkerScope = { onmessage: ((event: { data: unknown }) => unknown) | null };

/**
 * Makes `new Worker(url)` work in Node by running a worker module in-process, so the
 * code that talks to workers (`workerCalculationService`) is tested as shipped rather
 * than re-implemented in the test.
 *
 * The module is imported once with `self` and `postMessage` stubbed, which is all a
 * dedicated worker uses; every `Worker` created afterwards forwards to its
 * `self.onmessage`. Requests run one at a time to completion (each awaits the
 * handler), so the shared `postMessage` always belongs to the worker being served.
 * Like the real thing, messages are structured-cloned both ways (Maps survive, class
 * instances and functions don't), replies arrive asynchronously, and a terminated
 * worker never delivers again. Undo with `vi.unstubAllGlobals()`.
 */
export const installInProcessWorker = async (loadWorkerModule: () => Promise<unknown>): Promise<{ spawned: string[] }> => {
  // Asserted, not annotated: the module assigns `onmessage` behind TypeScript's back.
  const scope = { onmessage: null } as WorkerScope;
  let deliver: (message: unknown) => void = () => {
    throw new Error("a worker posted a message outside a request");
  };
  vi.stubGlobal("self", scope);
  vi.stubGlobal("postMessage", (message: unknown) => deliver(message));
  await loadWorkerModule();
  const { onmessage } = scope;
  if (!onmessage) throw new Error("the worker module did not set self.onmessage");
  const handler = onmessage;

  const spawned: string[] = [];
  let queue = Promise.resolve();

  class InProcessWorker {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    private terminated = false;

    constructor(url: string | URL) {
      spawned.push(String(url));
    }

    postMessage(request: unknown): void {
      const data = structuredClone(request);
      queue = queue
        .then(async () => {
          if (this.terminated) return;
          deliver = (response) => {
            const cloned = structuredClone(response);
            queueMicrotask(() => {
              if (!this.terminated) this.onmessage?.({ data: cloned } as MessageEvent);
            });
          };
          await handler({ data });
        })
        .catch((error: unknown) => {
          if (!this.terminated) this.onerror?.({ message: String(error), error } as ErrorEvent);
        });
    }

    terminate(): void {
      this.terminated = true;
    }
  }

  vi.stubGlobal("Worker", InProcessWorker);
  return { spawned };
};

/**
 * `installInProcessWorker` for a persistent worker (`workers/engine.worker.ts`): the
 * module is imported once with `self` and `postMessage` stubbed, and `new Worker(url)`
 * returns a handle on it, so `engineClient` runs as shipped.
 *
 * Unlike `installInProcessWorker`, requests are not run one at a time: like a real
 * worker's event loop, each message is dispatched as its own task, and a handler that
 * awaits lets the next message in. That is what cancellation and "latest request wins"
 * rely on. Messages are structured-cloned both ways and replies arrive as separate
 * tasks. There is one module instance, so only one live worker at a time (a new one
 * replaces the old, and keeps the module's caches, which a real worker would not).
 * `posted` records every message sent to the worker, `replies` every message it sent
 * back. Undo with `vi.unstubAllGlobals()`.
 */
export const installInProcessEngineWorker = async (
  loadWorkerModule: () => Promise<unknown>,
): Promise<{ spawned: string[]; posted: unknown[]; replies: unknown[] }> => {
  const scope = { onmessage: null } as WorkerScope;
  let current: InProcessEngineWorker | null = null;
  const replies: unknown[] = [];
  vi.stubGlobal("self", scope);
  vi.stubGlobal("postMessage", (message: unknown) => {
    const target = current;
    const cloned = structuredClone(message);
    replies.push(cloned);
    setTimeout(() => {
      if (target && !target.terminated) target.onmessage?.({ data: cloned } as MessageEvent);
    }, 0);
  });
  await loadWorkerModule();
  const { onmessage } = scope;
  if (!onmessage) throw new Error("the worker module did not set self.onmessage");
  const handler = onmessage;

  const spawned: string[] = [];
  const posted: unknown[] = [];

  class InProcessEngineWorker {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    terminated = false;

    constructor(url: string | URL) {
      spawned.push(String(url));
      // The fake registers itself as the live worker so replies reach it, like a real Worker's onmessage.
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      current = this;
    }

    postMessage(request: unknown): void {
      const data = structuredClone(request);
      posted.push(data);
      setTimeout(() => {
        if (this.terminated) return;
        try {
          handler({ data });
        } catch (error: unknown) {
          this.onerror?.({ message: String(error), error } as ErrorEvent);
        }
      }, 0);
    }

    terminate(): void {
      this.terminated = true;
      if (current === this) current = null;
    }
  }

  vi.stubGlobal("Worker", InProcessEngineWorker);
  return { spawned, posted, replies };
};
