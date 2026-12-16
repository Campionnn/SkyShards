import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calculateInventory, calculateStandard, type RunCallbacks } from "../../pages/calculator/calculations";
import { DataService } from "../../services/dataService";
import { FakeStorage, coinValueRates, installInProcessEngineWorker, makeForm } from "../../test/fixtures";
import { saveCustomPrices } from "../../utilities";

// A shared link's view runs the calculator's own runs with the LINK's custom prices (S8, docs/revamp/share-links.md §4.1):
// the optional `customPrices` input. Left out, a run reads the player's saved prices, as it always has (the goldens in
// services/characterization.test.ts pin that path).

const bazaar = coinValueRates();
const [shard] = Object.keys(bazaar);
const SAVED = 7;
const LINKED = 123_456;

const run = (): RunCallbacks => ({ signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });
const normal = makeForm({ ironManView: false, craftPenalty: 1000, shard: "Tiamat", quantity: 1 });
const multi = makeForm({ ironManView: false, craftPenalty: 1000, materialsOnly: true, selectedShardKeys: ["L6", "R8"] });
const noInventory = { inventory: new Map<string, number>(), disabledShards: new Set<string>(), ownedAttributes: new Map<string, number>() };

beforeAll(async () => {
  FakeStorage.install();
  await installInProcessEngineWorker(() => import("../../workers/engine.worker"));
  vi.spyOn(DataService.getInstance(), "loadShardCosts").mockImplementation(async () => bazaar);
  // The viewer's own saved price for the Buy Order source.
  saveCustomPrices(false, new Map([[shard, SAVED]]));
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("calculator runs: custom prices", () => {
  it("default to the player's saved prices (their own calculator, unchanged)", async () => {
    expect((await calculateStandard(normal, {}, [], run()))!.params.customRates[shard]).toBe(SAVED);
    expect((await calculateStandard(multi, {}, [], run()))!.params.customRates[shard]).toBe(SAVED);
    expect((await calculateInventory(normal, {}, [], noInventory, run()))!.params.customRates[shard]).toBe(SAVED);
  });

  it("take the given prices instead (a shared link's), never the saved ones", async () => {
    const linked = new Map([[shard, LINKED]]);
    expect((await calculateStandard(normal, {}, [], run(), undefined, linked))!.params.customRates[shard]).toBe(LINKED);
    expect((await calculateStandard(multi, {}, [], run(), undefined, linked))!.params.customRates[shard]).toBe(LINKED);
    expect((await calculateInventory(normal, {}, [], noInventory, run(), linked))!.params.customRates[shard]).toBe(LINKED);
  });

  it("a link without prices gets the Bazaar's, not the viewer's", async () => {
    const none = new Map<string, number>();
    expect((await calculateStandard(normal, {}, [], run(), undefined, none))!.params.customRates[shard]).toBe(bazaar[shard]);
    expect((await calculateInventory(normal, {}, [], noInventory, run(), none))!.params.customRates[shard]).toBe(bazaar[shard]);
  });
});
