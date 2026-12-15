import { sharedRecipes } from "../engine/data/engineData";
import type { Data, FusionJson, Shards } from "../types/types";
import {
  CHANNEL_OF_JOB,
  type EngineChannel,
  type EngineJob,
  type EngineRequest,
  type EngineResponse,
  type EngineResult,
  type EngineResultFor,
  type EngineStats,
  type WorkerProgress,
} from "../workers/workerProtocol";
import { DataService } from "./dataService";

export type { WorkerProgress } from "../workers/workerProtocol";
export type { EngineJob, EngineStats } from "../workers/workerProtocol";

/**
 * The only way the UI talks to the calculation engine. One persistent engine worker
 * (workers/engine.worker.ts), spawned on the first request, does all the work off the
 * main thread and keeps solved contexts between requests.
 *
 * Latest request wins, per channel (CHANNEL_OF_JOB: "calculation", "alternatives" for the
 * override modal and the inspector, "optimizer", "sheet" for the ShardSheet, "recipes" for
 * the Recipes page's `shardUses`): a new request rejects the one
 * still pending on its channel with an AbortError and cancels it in the worker. At most
 * one request per channel is in the worker at a time; a newer one waits until the
 * cancelled one has ended, and only the newest waiting request is ever sent. Aborting a
 * request's `signal` does the same for that request alone.
 */

export interface RequestOptions {
  signal?: AbortSignal;
  onProgress?: (progress: WorkerProgress) => void;
  /**
   * Run on this channel instead of the job's own (CHANNEL_OF_JOB): a page that asks the same kind of job as another
   * surface (the Recipes page's `shardSheet` ranking next to the ShardSheet's peek) must not supersede it, nor be
   * superseded by it.
   */
  channel?: EngineChannel;
}

/** A job's result, with the shard table as the `Data` the UI components take. */
export type EngineOutcome<J extends EngineJob> = OutcomeByKind[J["kind"]] & { data: Data; stats: EngineStats };

type OutcomeByKind = { [R in EngineResult as R["kind"]]: Omit<R, "shards"> };

type Settled = { result: EngineResultFor<EngineJob["kind"]>; stats: EngineStats };

interface Request {
  id: number;
  channel: EngineChannel;
  job: EngineJob;
  options: RequestOptions;
  resolve: (value: Settled) => void;
  reject: (reason: unknown) => void;
  /** Resolved or rejected already; a stale request may still be in the worker. */
  settled: boolean;
  detachSignal: () => void;
}

interface ChannelState {
  /** Sent to the worker and not answered yet (possibly already superseded). */
  inFlight: Request | null;
  /** The newest request, waiting for `inFlight` to end. */
  waiting: Request | null;
}

const supersededError = () => new DOMException("Superseded by a newer request", "AbortError");
const abortedError = () => new DOMException("The request was aborted", "AbortError");

/** True for the rejection of a superseded or aborted request: nothing went wrong, nobody wants the answer. */
export const isAbortError = (error: unknown): boolean => error instanceof DOMException && error.name === "AbortError";

const createEngineWorker = () => new Worker(new URL("../workers/engine.worker.ts", import.meta.url), { type: "module" });

/** Main-thread Data objects kept per shard table, so the same settings hand the UI the same object. */
const DATA_TABLES_KEPT = 4;

export class EngineClient {
  private readonly createWorker: () => Worker;
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly channels = new Map<EngineChannel, ChannelState>();
  /** Requests the worker still owes an answer, by id. */
  private readonly inWorker = new Map<number, Request>();
  private readonly dataTables = new Map<string, Data>();

  constructor(createWorker: () => Worker = createEngineWorker) {
    this.createWorker = createWorker;
  }

  /** Runs `job` in the engine worker. Rejects with an AbortError (see isAbortError) when superseded or aborted. */
  async request<J extends EngineJob>(job: J, options: RequestOptions = {}): Promise<EngineOutcome<J>> {
    const [{ result, stats }, fusionJson] = await Promise.all([this.send(job, options), DataService.getInstance().loadFusionJson()]);
    if (options.signal?.aborted) throw abortedError();
    const { shards, ...rest } = result;
    return { ...rest, data: this.dataFor(result.dataKey, shards, fusionJson), stats } as unknown as EngineOutcome<J>;
  }

  /** Stops the worker and rejects everything pending. The next request starts a new worker. */
  dispose(): void {
    const error = new Error("The engine client was disposed");
    this.reset(error);
  }

  private send(job: EngineJob, options: RequestOptions): Promise<Settled> {
    if (options.signal?.aborted) return Promise.reject(abortedError());
    const channel = options.channel ?? CHANNEL_OF_JOB[job.kind];
    const state = this.channelState(channel);

    return new Promise<Settled>((resolve, reject) => {
      const request: Request = { id: this.nextId++, channel, job, options, resolve, reject, settled: false, detachSignal: () => {} };
      if (options.signal) {
        const onAbort = () => this.abort(request);
        options.signal.addEventListener("abort", onAbort, { once: true });
        request.detachSignal = () => options.signal?.removeEventListener("abort", onAbort);
      }

      if (state.waiting) this.settle(state.waiting, { error: supersededError() });
      if (state.inFlight) {
        this.cancelInWorker(state.inFlight, supersededError());
        state.waiting = request;
      } else {
        this.post(request);
      }
    });
  }

  private channelState(channel: EngineChannel): ChannelState {
    let state = this.channels.get(channel);
    if (!state) this.channels.set(channel, (state = { inFlight: null, waiting: null }));
    return state;
  }

  private post(request: Request): void {
    const state = this.channelState(request.channel);
    state.inFlight = request;
    this.inWorker.set(request.id, request);
    this.postToWorker({ type: "run", id: request.id, channel: request.channel, job: request.job });
  }

  private postToWorker(message: EngineRequest): void {
    if (!this.worker) {
      const worker = this.createWorker();
      worker.onmessage = (event: MessageEvent<EngineResponse>) => this.receive(event.data);
      worker.onerror = (event: ErrorEvent) => {
        event.preventDefault?.();
        this.reset(new Error(event.message || "The engine worker failed"));
      };
      this.worker = worker;
    }
    this.worker.postMessage(message);
  }

  /** Rejects `request` now and asks the worker to stop it; its channel stays busy until the worker answers. */
  private cancelInWorker(request: Request, error: unknown): void {
    if (request.settled) return;
    this.settle(request, { error });
    this.postToWorker({ type: "cancel", id: request.id });
  }

  private abort(request: Request): void {
    const state = this.channelState(request.channel);
    if (state.waiting === request) {
      state.waiting = null;
      this.settle(request, { error: abortedError() });
    } else if (state.inFlight === request) {
      this.cancelInWorker(request, abortedError());
    }
  }

  private settle(request: Request, outcome: { value: Settled } | { error: unknown }): void {
    if (request.settled) return;
    request.settled = true;
    request.detachSignal();
    if ("value" in outcome) request.resolve(outcome.value);
    else request.reject(outcome.error);
  }

  private receive(message: EngineResponse): void {
    const request = this.inWorker.get(message?.id);
    if (!request) return;

    if (message.type === "progress") {
      if (!request.settled) request.options.onProgress?.(message.progress);
      return;
    }

    if (message.type === "result") this.settle(request, { value: { result: message.result, stats: message.stats } });
    else if (message.type === "error") this.settle(request, { error: new Error(message.message || "Calculation failed") });
    else this.settle(request, { error: abortedError() });

    // The worker is done with it: free the channel for the newest waiting request.
    this.inWorker.delete(request.id);
    const state = this.channelState(request.channel);
    if (state.inFlight === request) {
      state.inFlight = null;
      const next = state.waiting;
      state.waiting = null;
      if (next) this.post(next);
    }
  }

  /** Fails everything pending and drops the worker (and its caches). */
  private reset(error: Error): void {
    this.worker?.terminate();
    this.worker = null;
    for (const request of this.inWorker.values()) this.settle(request, { error });
    this.inWorker.clear();
    for (const state of this.channels.values()) {
      if (state.waiting) this.settle(state.waiting, { error });
    }
    this.channels.clear();
  }

  /**
   * The `Data` handed to the UI: the worker's shard table, which is all the result
   * components read. The recipe graph stays in the worker; cloning it with every result
   * would cost ~180 ms. Should anything on this thread read `data.recipes`, the shared
   * graph is built here once, on first access. Non-enumerable, so cloning or
   * serialising an outcome never builds or copies it.
   */
  private dataFor(dataKey: string, shards: Shards, fusionJson: FusionJson): Data {
    const cached = this.dataTables.get(dataKey);
    if (cached) {
      this.dataTables.delete(dataKey);
      this.dataTables.set(dataKey, cached);
      return cached;
    }
    const data = { shards } as Data;
    Object.defineProperty(data, "recipes", { get: () => sharedRecipes(fusionJson), enumerable: false });
    this.dataTables.set(dataKey, data);
    if (this.dataTables.size > DATA_TABLES_KEPT) this.dataTables.delete(this.dataTables.keys().next().value!);
    return data;
  }
}

/** The app's engine client. */
export const engineClient = new EngineClient();
