import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { maxQuantityForRarity } from "../constants";
import { installInProcessEngineWorker, makeParams } from "../test/fixtures";
import type { EngineRequest, EngineResponse } from "../workers/workerProtocol";
import { CalculationService } from "./calculationService";
import { EngineClient, isAbortError, type EngineJob } from "./engineClient";
import { computeMinCosts } from "./minCostSolver";
import { calculatePath } from "./recipeTree";

/**
 * engineClient against the real engine worker module, run in-process
 * (installInProcessEngineWorker): the protocol, latest-request-wins and cancellation as
 * shipped. The engine's numbers are checked against today's services in
 * engine/engine.test.ts and, through the calculator page's own functions, by
 * characterization.test.ts.
 */

const PARAMS = makeParams({ craftPenalty: 0.8 });
type Job<K extends EngineJob["kind"]> = Extract<EngineJob, { kind: K }>;

const single = (target: string, quantity: number, params = PARAMS): Job<"single"> => ({ kind: "single", params, overrides: [], target, quantity });

let worker: Awaited<ReturnType<typeof installInProcessEngineWorker>>;

beforeAll(async () => {
  worker = await installInProcessEngineWorker(() => import("../workers/engine.worker"));
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const runsPosted = (since: number) =>
  (worker.posted.slice(since) as EngineRequest[]).map((message) => (message.type === "run" ? `run ${message.id}` : `cancel ${message.id}`));

const expectAborted = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(isAbortError(error), String(error)).toBe(true);
};

/** A long optimizer job: a third of the attributes unfinished, half the shards owned. */
const optimizeJob = (minSavingsShare: number, ids: string[], caps: Map<string, number>): Job<"optimize"> => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ownedAttributes = new Map(ids.map((id) => [id, random() < 0.33 ? Math.floor(random() * caps.get(id)!) : caps.get(id)!]));
  const inventory = new Map(ids.filter(() => random() < 0.5).map((id) => [id, 1 + Math.floor(random() * 150)]));
  return {
    kind: "optimize",
    params: makeParams({ hunterFortune: 200, craftPenalty: 0.8 }),
    overrides: [],
    inventory,
    ownedAttributes,
    keepValueShare: 0.25,
    rarityOrder: ["common", "uncommon", "rare", "epic", "legendary"],
    minSavingsShare,
  };
};

describe("engineClient", () => {
  it("runs a calculation in one persistent worker and hands back the shard table as Data", async () => {
    const client = new EngineClient();
    const spawnedBefore = worker.spawned.length;

    const outcome = await client.request(single("R13", 35));
    const data = await CalculationService.getInstance().parseData(PARAMS);
    const { choices } = computeMinCosts(data, PARAMS, []);
    expect(outcome.result).toEqual(calculatePath(data, "R13", 35, choices, [], PARAMS));
    expect(outcome.data.shards).toEqual(data.shards);

    // A target change reuses the solved context; a settings change solves a new one.
    const again = await client.request(single("L6", 24));
    expect(outcome.stats.contextCreated).toBe(true);
    expect(again.stats.contextCreated).toBe(false);
    expect((await client.request(single("L6", 24, { ...PARAMS, hunterFortune: 30 }))).stats.contextCreated).toBe(true);
    expect(worker.spawned.length - spawnedBefore).toBe(1);

    // Same settings, same Data object.
    expect(again.data).toBe(outcome.data);
    // The recipe graph is not part of the outcome (so it is never cloned), but reads work.
    expect(Object.keys(outcome.data)).toEqual(["shards"]);
    expect("recipes" in structuredClone(outcome.data)).toBe(false);
    expect(outcome.data.recipes.C1).toEqual(data.recipes.C1);
    client.dispose();
  });

  it("latest request wins: superseded requests reject, and only the newest waiting one is sent", async () => {
    const client = new EngineClient();
    await client.request(single("C4", 1)); // warm: data loaded, context solved
    const since = worker.posted.length;

    const first = client.request(single("R13", 35));
    const second = client.request(single("L6", 24));
    const third = client.request(single("R8", 48));

    await expectAborted(first);
    await expectAborted(second);
    const outcome = await third;
    expect(outcome.result.tree?.shard).toBe("R8");
    expect(outcome.result.tree?.quantity).toBe(48);

    const sent = runsPosted(since);
    const [firstRun, thirdRun] = sent.filter((line) => line.startsWith("run"));
    expect(sent).toEqual([firstRun, `cancel ${firstRun.split(" ")[1]}`, thirdRun]);
    client.dispose();
  });

  it("an aborted signal rejects that request only", async () => {
    const client = new EngineClient();
    const controller = new AbortController();
    const aborted = client.request(single("R13", 35), { signal: controller.signal });
    controller.abort();
    await expectAborted(aborted);
    await expectAborted(client.request(single("R13", 35), { signal: controller.signal }));
    expect((await client.request(single("R13", 35))).result.tree?.shard).toBe("R13");
    client.dispose();
  });

  it("channels don't supersede each other", async () => {
    const client = new EngineClient();
    const calculation = client.request(single("R13", 35));
    const alternatives = client.request({ kind: "alternatives", params: PARAMS, overrides: [], shardId: "R13", context: { currentRecipe: null } });
    const [calculated, options] = await Promise.all([calculation, alternatives]);
    expect(calculated.result.tree?.shard).toBe("R13");
    expect(options.alternatives.direct?.recipe).toBeNull();
    client.dispose();
  });

  it("the Recipes page's shardUses has its own channel: a sheet peek or the inspector opened meanwhile never cancels it", async () => {
    const client = new EngineClient();
    const uses = client.request({ kind: "shardUses", params: PARAMS, overrides: [], shardId: "C1", ownedAttributes: new Map(), keepValueShare: 0.25 });
    const peek = client.request({ kind: "shardSheet", params: PARAMS, overrides: [], shardId: "R13" });
    const inspector = client.request({ kind: "recipeOptions", params: PARAMS, overrides: [], shardId: "L6", currentRecipe: null });
    const [outcome, sheet, options] = await Promise.all([uses, peek, inspector]);
    expect(outcome.uses.length).toBeGreaterThan(0);
    expect(outcome.results.size).toBeGreaterThan(0);
    // Maps survive the trip; the shard table comes back as Data like every outcome.
    expect(outcome.results).toBeInstanceOf(Map);
    expect(outcome.data.shards.C1.name).toBe("Grove");
    expect(sheet.options.length).toBeGreaterThan(0);
    expect(options.options.length).toBeGreaterThan(0);

    // A newer shardUses supersedes the older one (latest wins on its channel).
    const stale = client.request({ kind: "shardUses", params: PARAMS, overrides: [], shardId: "L6", ownedAttributes: new Map(), keepValueShare: 0.25 });
    const fresh = client.request({ kind: "shardUses", params: PARAMS, overrides: [], shardId: "L24", ownedAttributes: new Map(), keepValueShare: 0.25 });
    await expectAborted(stale);
    expect((await fresh).uses.every((use) => use.recipe.inputs.includes("L24"))).toBe(true);
    client.dispose();
  });

  it("a request can name its channel: the Recipes page's shardSheet ranking and a sheet peek never supersede each other", async () => {
    const client = new EngineClient();
    const page = client.request({ kind: "shardSheet", params: PARAMS, overrides: [], shardId: "L6" }, { channel: "recipes" });
    const peek = client.request({ kind: "shardSheet", params: PARAMS, overrides: [], shardId: "R13" });
    const [ranked, sheet] = await Promise.all([page, peek]);
    expect(ranked.options.length).toBeGreaterThan(0);
    expect(sheet.options.length).toBeGreaterThan(0);
    // On the named channel, latest still wins.
    const stale = client.request({ kind: "shardSheet", params: PARAMS, overrides: [], shardId: "L6" }, { channel: "recipes" });
    const fresh = client.request({ kind: "shardSheet", params: PARAMS, overrides: [], shardId: "L24" }, { channel: "recipes" });
    await expectAborted(stale);
    expect((await fresh).options.length).toBeGreaterThan(0);
    client.dispose();
  });

  it("stops a running optimizer when a newer plan is requested", async () => {
    const client = new EngineClient();
    const data = await CalculationService.getInstance().parseData(PARAMS);
    const ids = Object.keys(data.shards).sort();
    const caps = new Map(ids.map((id) => [id, maxQuantityForRarity(data.shards[id].rarity)]));

    let started: () => void = () => {};
    const planning = new Promise<void>((resolve) => (started = resolve));
    const repliesBefore = worker.replies.length;
    const stale = client.request(optimizeJob(0.25, ids, caps), {
      onProgress: (progress) => progress.message === "Planning attributes..." && started(),
    });
    await planning;
    const fresh = client.request(optimizeJob(0.6, ids, caps));

    await expectAborted(stale);
    const { plan } = await fresh;
    expect(plan.completions.length).toBeGreaterThan(0);
    const replies = (worker.replies.slice(repliesBefore) as EngineResponse[]).map((reply) => reply.type);
    expect(replies).toContain("cancelled");
    expect(replies.filter((type) => type === "result")).toHaveLength(1);
    client.dispose();
  }, 30_000);

  it("a failed worker rejects what is pending, and the next request starts a new one", async () => {
    const workers: FailingWorker[] = [];
    class FailingWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminated = false;
      constructor() {
        workers.push(this);
      }
      postMessage() {
        setTimeout(() => this.onerror?.({ message: "boom" } as ErrorEvent), 0);
      }
      terminate() {
        this.terminated = true;
      }
    }
    const client = new EngineClient(() => new FailingWorker() as unknown as Worker);
    await expect(client.request(single("R13", 35))).rejects.toThrow("boom");
    expect(workers[0].terminated).toBe(true);
    await expect(client.request(single("R13", 35))).rejects.toThrow("boom");
    expect(workers).toHaveLength(2);
  });
});
