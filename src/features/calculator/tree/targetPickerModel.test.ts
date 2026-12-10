import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calculateStandard, type CalculationOutcome, type RunCallbacks } from "../../../pages/calculator/calculations";
import { DataService } from "../../../services/dataService";
import { FakeStorage, coinValueRates, installInProcessEngineWorker, loadFusionJson, makeForm } from "../../../test/fixtures";
import { ownResults, outcomeTargetsOf } from "../outcome";
import { flattenTree } from "./rows";
import {
  directGroupLabel,
  isDirectTree,
  matchesTarget,
  orderedEntries,
  PICKER_MIN_TARGETS,
  positionText,
  searchTargets,
  sortEntries,
  sortLabel,
  stepTab,
  targetEntries,
  targetListOf,
  type TargetEntry,
} from "./targetPickerModel";

// The target picker's model: synthetic entries for the orders and steps, then a real many-target outcome (the page's own
// run on the engine worker in-process) for the farmed-directly group.

const entry = (shard: string, name: string, cost: number, rarity: TargetEntry["rarity"], extra: Partial<TargetEntry> = {}): TargetEntry => ({
  shard,
  name,
  family: "",
  type: "",
  rarity,
  quantity: 1,
  cost,
  crafts: 1,
  direct: false,
  tree: null,
  produced: 1,
  ...extra,
});

const ENTRIES = [
  entry("E13", "Bitbug", 2, "epic"),
  entry("L6", "Tiamat", 5, "legendary"),
  entry("C4", "Mist", 5, "common", { family: "Shulker" }),
  entry("U8", "Sparrow", 21, "uncommon", { direct: true, crafts: 0, type: "Avian" }),
  entry("R2", "Seagull", 20, "rare", { direct: true, crafts: 0, type: "Avian" }),
  entry("C2", "Grove", Infinity, "common"),
  entry("L23", "Alpha", 1, "legendary"),
];
const ids = (entries: readonly TargetEntry[]) => entries.map((e) => e.shard);

describe("the picker's orders", () => {
  it("sorts longest first by default, ties by name, a missing price last-but-largest", () => {
    expect(ids(sortEntries(ENTRIES, "longest"))).toEqual(["C2", "U8", "R2", "C4", "L6", "E13", "L23"]);
    expect(ids(sortEntries(ENTRIES, "shortest"))).toEqual(["L23", "E13", "C4", "L6", "R2", "U8", "C2"]);
    expect(ids(sortEntries(ENTRIES, "name"))).toEqual(["L23", "E13", "C2", "C4", "R2", "U8", "L6"]);
  });

  it("sorts by real rarity: legendary first, the game's shard order inside a rarity", () => {
    expect(ids(sortEntries(ENTRIES, "rarity"))).toEqual(["L6", "L23", "E13", "R2", "U8", "C2", "C4"]);
  });

  it("groups the farmed-directly targets, sorted the same way, placed by their total in the time sorts", () => {
    const list = targetListOf(ENTRIES, "longest");
    expect(ids(list.fused)).toEqual(["C2", "C4", "L6", "E13", "L23"]);
    expect(ids(list.direct)).toEqual(["U8", "R2"]);
    expect(list.directCost).toBe(41);
    // 41 sits after the missing price (Infinity) and before Mist's 5: the biggest time is never last.
    expect(list.groupAt).toBe(1);
    expect(list.order).toEqual(["C2", "U8", "R2", "C4", "L6", "E13", "L23"]);
    expect(ids(orderedEntries(list))).toEqual(list.order);
    expect(list.count).toBe(7);
    expect(list.byShard.get("U8")?.name).toBe("Sparrow");
    // Shortest first: before the first fused target that takes longer.
    const shortest = targetListOf(ENTRIES, "shortest");
    expect(shortest.order).toEqual(["L23", "E13", "C4", "L6", "R2", "U8", "C2"]);
    // Alphabetically and Rarity keep the group last.
    expect(targetListOf(ENTRIES, "name").order.slice(-2)).toEqual(["R2", "U8"]);
    expect(targetListOf(ENTRIES, "rarity").order.slice(-2)).toEqual(["R2", "U8"]);
    // Without farmed targets nothing moves.
    const fusedOnly = targetListOf(
      ENTRIES.filter((e) => !e.direct),
      "longest",
    );
    expect(fusedOnly.groupAt).toBe(fusedOnly.fused.length);
  });

  it("steps through the sorted list and stops at the ends", () => {
    const list = targetListOf(ENTRIES, "name");
    expect(list.groupAt).toBe(list.fused.length);
    expect(stepTab(list, "L23", -1)).toBeNull();
    expect(stepTab(list, "L23", 1)).toBe("E13");
    // From the last fused target into the farmed-directly group.
    expect(stepTab(list, "L6", 1)).toBe("R2");
    expect(stepTab(list, "U8", 1)).toBeNull();
    expect(stepTab(list, "nope", 1)).toBeNull();
    expect(positionText(list, "L23")).toBe("1 of 7");
    expect(positionText(list, "U8")).toBe("7 of 7");
    expect(positionText(list, null)).toBe("7 targets");
  });

  it("searches names, families and types", () => {
    const list = targetListOf(ENTRIES, "longest");
    expect(matchesTarget(ENTRIES[0], "  ")).toBe(true);
    expect(ids(searchTargets(list, "bit").fused)).toEqual(["E13"]);
    expect(ids(searchTargets(list, "SHULK").fused)).toEqual(["C4"]);
    const avian = searchTargets(list, "avian");
    expect(avian.fused).toEqual([]);
    expect(ids(avian.direct)).toEqual(["U8", "R2"]);
    // The group keeps its place among the matches: after Grove (Infinity), before Mist.
    const g = searchTargets(list, "g");
    expect(ids(g.fused)).toEqual(["C2", "E13"]);
    expect(g.groupAt).toBe(1);
    expect(ids(g.direct)).toEqual(["R2"]);
    const placed = searchTargets(list, "");
    expect(placed.groupAt).toBe(list.groupAt);
    expect(ids(searchTargets(list, "mist").fused)).toEqual(["C4"]);
    expect(searchTargets(list, "mist").groupAt).toBe(0);
  });

  it("names the sorts and the group in the profile's unit", () => {
    expect(["longest", "shortest", "name", "rarity"].map((s) => sortLabel(s as never, true))).toEqual([
      "Longest Time",
      "Shortest Time",
      "Alphabetically",
      "Rarity",
    ]);
    expect(sortLabel("longest", false)).toBe("Highest Cost");
    expect(sortLabel("shortest", false)).toBe("Lowest Cost");
    expect(directGroupLabel(17, true)).toBe("Farmed directly (17)");
    expect(directGroupLabel(1, false)).toBe("Bought directly (1)");
    expect(PICKER_MIN_TARGETS).toBe(5);
  });
});

describe("a real many-target outcome", () => {
  const fusionJson = loadFusionJson();
  const runCallbacks = (): RunCallbacks => ({ signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });
  // A mix of deep trees and shards that are simply farmed (commons), the way "Add all unfinished" fills the list.
  const TARGETS = ["L6", "E13", "L23", "R6", "C1", "C2", "C3", "C5", "C7", "U5"];
  const form = makeForm({
    hunterFortune: 153,
    materialsOnly: true,
    selectedShardKeys: TARGETS,
    shardQuantities: TARGETS.map((id, index) => ({ shard: { id }, quantity: 5 + index })),
  });
  let outcome: CalculationOutcome;

  beforeAll(async () => {
    FakeStorage.install();
    await installInProcessEngineWorker(() => import("../../../workers/engine.worker"));
    const bazaar = coinValueRates();
    vi.spyOn(DataService.getInstance(), "loadShardCosts").mockImplementation(async () => bazaar);
    outcome = (await calculateStandard(form, {}, [], runCallbacks()))!;
  });

  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("reads each target's own numbers and groups the one-row trees", () => {
    const targets = outcomeTargetsOf(outcome, form);
    const own = ownResults(outcome, targets);
    const entries = targetEntries(own, targets, (id) => fusionJson.shards[id]);
    expect(ids(entries)).toEqual(TARGETS);
    for (const e of entries) {
      const result = own.get(e.shard)!;
      expect(e.cost).toBe(result.totalTime);
      expect(e.crafts).toBe(result.craftsNeeded);
      expect(e.name).toBe(fusionJson.shards[e.shard].name);
      // Grouped exactly when its tree is one farmed row (no fusion).
      const rows = flattenTree(result.tree!, e.produced, outcome.data);
      expect(e.direct, e.shard).toBe(rows.length === 1 && rows[0].kind === "direct");
      if (e.direct) expect(e.crafts).toBe(0);
    }
    const list = targetListOf(entries, "longest");
    expect(list.fused.length).toBeGreaterThan(0);
    expect(list.direct.length).toBeGreaterThan(0);
    expect(list.fused.every((e, i) => i === 0 || list.fused[i - 1].cost >= e.cost)).toBe(true);
    expect(list.directCost).toBeCloseTo(
      list.direct.reduce((sum, e) => sum + e.cost, 0),
      9,
    );
    expect(isDirectTree(null)).toBe(false);
  });
});
