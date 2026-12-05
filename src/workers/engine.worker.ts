import { loadEngineData } from "../engine/data/engineData";
import { Engine } from "../engine/engine";
import type { EngineChannel, EngineRequest, EngineResponse, WorkerProgress } from "./workerProtocol";

/**
 * The persistent engine worker: spawned once by `engineClient`, it loads and parses the
 * data files once and keeps solved contexts between requests (see engine/engine.ts).
 *
 * Cancellation is by request id, never by terminating the worker: a request is
 * cancelled by a "cancel" message or by a newer request on its channel. A synchronous
 * job can't be interrupted, so it finishes and reports "cancelled" instead of its
 * result; the optimizer yields as it goes and stops at its next yield.
 */

const post = (message: EngineResponse) => (postMessage as (m: EngineResponse) => void)(message);

/** Progress of one phase is posted at most this often; phase changes and completion always go through. */
const PROGRESS_THROTTLE_MS = 100;

let engine: Promise<Engine> | null = null;
let engineReady = false;

const getEngine = (): Promise<Engine> =>
  (engine ??= loadEngineData().then(
    (engineData) => {
      engineReady = true;
      return new Engine(engineData);
    },
    (error: unknown) => {
      // Let the next request retry the load instead of failing forever.
      engine = null;
      throw error;
    },
  ));

const running = new Map<number, AbortController>();
const latestOnChannel = new Map<EngineChannel, number>();

self.onmessage = (event: MessageEvent<EngineRequest>) => {
  const request = event.data;
  if (request?.type === "cancel") {
    running.get(request.id)?.abort();
  } else if (request?.type === "run") {
    const previous = latestOnChannel.get(request.channel);
    if (previous !== undefined) running.get(previous)?.abort();
    latestOnChannel.set(request.channel, request.id);
    void serve(request);
  }
};

async function serve({ id, job }: Extract<EngineRequest, { type: "run" }>): Promise<void> {
  const controller = new AbortController();
  const { signal } = controller;
  running.set(id, controller);

  let lastPhase: WorkerProgress["phase"] | null = null;
  let lastPostedAt = 0;
  const onProgress = (progress: WorkerProgress) => {
    if (signal.aborted) return;
    const now = performance.now();
    if (progress.phase === lastPhase && progress.progress < 1 && now - lastPostedAt < PROGRESS_THROTTLE_MS) return;
    lastPhase = progress.phase;
    lastPostedAt = now;
    post({ type: "progress", id, progress });
  };

  try {
    if (!engineReady) onProgress({ phase: "parsing", progress: 0, message: "Loading shard data..." });
    const loaded = await getEngine();
    if (signal.aborted) {
      post({ type: "cancelled", id });
      return;
    }
    const { result, stats } = await loaded.run(job, { signal, onProgress });
    post(signal.aborted ? { type: "cancelled", id } : { type: "result", id, result, stats });
  } catch (error: unknown) {
    post(signal.aborted ? { type: "cancelled", id } : { type: "error", id, message: error instanceof Error ? error.message : "Calculation failed" });
  } finally {
    running.delete(id);
  }
}
