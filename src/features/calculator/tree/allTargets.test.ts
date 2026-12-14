import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calculateStandard, type CalculationOutcome, type RunCallbacks } from "../../../pages/calculator/calculations";
import { DataService } from "../../../services/dataService";
import { FakeStorage, coinValueRates, installInProcessEngineWorker, loadFusionJson, makeForm } from "../../../test/fixtures";
import { ownResults, outcomeTargetsOf } from "../outcome";
import {
  ALL_ROOTS_LIMIT,
  ALL_TARGETS,
  DIRECT_GROUP_ROW,
  allCollapsed,
  allFlippedTo,
  allPricingRows,
  allTargetRows,
  hiddenRoots,
  isTargetRoot,
  limitRoots,
  pickerOrder,
  rootsOpenFor,
  stepPicker,
} from "./allTargets";
import { flattenTree, pricedShards, usageOf, visibleRows } from "./rows";
import { orderedEntries, targetEntries, targetListOf, type TargetEntry, type TargetList } from "./targetPickerModel";

// "All targets" on a real many-target outcome (the page's own multi run on the engine worker in-process): every target's
// rows under prefixed ids, the farmed-directly heading (open), the roots (closed from 5 targets, open with 2–4), the first
// 10 targets, the picker's ‹ › order.

const NONE = new Set<string>();

const fusionJson = loadFusionJson();
const runCallbacks = (): RunCallbacks => ({ signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });
// Deep trees and commons that are simply farmed, like "Add all unfinished" (more than 10 fused targets).
const TARGETS = ["L6", "E13", "L23", "R6", "E6", "E33", "R42", "L1", "L2", "L3", "E1", "E2", "E3", "R1", "R2", "C1", "C2", "C3", "C5", "C7"];
const form = makeForm({
  hunterFortune: 153,
  materialsOnly: true,
  selectedShardKeys: TARGETS,
  shardQuantities: TARGETS.map((id, index) => ({ shard: { id }, quantity: 3 + index })),
});

let outcome: CalculationOutcome;
let list: TargetList;
let entries: TargetEntry[];

beforeAll(async () => {
  FakeStorage.install();
  await installInProcessEngineWorker(() => import("../../../workers/engine.worker"));
  const bazaar = coinValueRates();
  vi.spyOn(DataService.getInstance(), "loadShardCosts").mockImplementation(async () => bazaar);
  outcome = (await calculateStandard(form, {}, [], runCallbacks()))!;
  const targets = outcomeTargetsOf(outcome, form);
  entries = targetEntries(ownResults(outcome, targets), targets, (id) => fusionJson.shards[id]);
  list = targetListOf(entries, "longest");
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("All targets", () => {
  it("lists every target's own rows under prefixed ids, farmed ones under the heading", () => {
    expect(list.fused.length).toBeGreaterThan(ALL_ROOTS_LIMIT);
    expect(list.direct.length).toBeGreaterThan(0);
    const rows = allTargetRows(list, outcome.data);
    const ids = new Set(rows.map((r) => r.id));
    expect(ids.size, "unique ids").toBe(rows.length);
    rows.forEach((row, index) => {
      // Ancestors come first and are real rows.
      for (const id of row.ancestors)
        expect(
          rows.findIndex((r) => r.id === id),
          `${row.id} after ${id}`,
        ).toBeLessThan(index);
      if (row.kind !== "group") expect(row.id.startsWith(`${row.target}:`)).toBe(true);
    });
    // Each target's rows are its own tree's, in the list's order.
    const order = orderedEntries(list);
    expect(rows.filter(isTargetRoot).map((r) => r.target)).toEqual(order.map((e) => e.shard));
    for (const entry of order) {
      const own = flattenTree(entry.tree!, entry.produced, outcome.data);
      const mine = rows.filter((r) => r.target === entry.shard);
      expect(mine.map((r) => r.id)).toEqual(own.map((r) => `${entry.shard}:${r.id}`));
      expect(mine.map((r) => [r.shard, r.quantity, r.kind])).toEqual(own.map((r) => [r.shard, r.quantity, r.kind]));
    }
    // The heading: at the group's place, holding exactly the farmed targets (one row each, one level down).
    const group = rows.find((r) => r.id === DIRECT_GROUP_ROW)!;
    expect(group).toMatchObject({ kind: "group", quantity: list.direct.length, depth: 0, hasChildren: true });
    const under = rows.filter((r) => r.ancestors[0] === DIRECT_GROUP_ROW);
    expect(under.map((r) => r.target)).toEqual(list.direct.map((e) => e.shard));
    expect(under.every((r) => r.depth === 1 && r.kind === "direct")).toBe(true);
    // The whole plan's use of a shard and the priced shards read the same rows (the heading is neither).
    const inputs = rows.find((r) => r.kind === "direct")!.shard;
    const each = order.reduce((sum, e) => sum + usageOf(flattenTree(e.tree!, e.produced, outcome.data), inputs).quantity, 0);
    expect(usageOf(rows, inputs).quantity).toBe(each);
    expect(pricedShards(rows).some((p) => p.shard === "")).toBe(false);
  });

  it("from 5 targets starts with every root closed, the farmed-directly heading open, and opens one target at a time", () => {
    expect(rootsOpenFor(TARGETS.length)).toBe(false);
    const rows = allTargetRows(list, outcome.data);
    const start = visibleRows(rows, allCollapsed(rows, NONE, NONE, false));
    // Closed roots: one row per fused target (a split root may add its second way); the heading open: its farmed targets.
    expect(start.filter((r) => r.depth === 0 && r.id !== DIRECT_GROUP_ROW).every((r) => r.target && !r.ancestors.length)).toBe(true);
    expect(start.filter((r) => isTargetRoot(r) && r.depth === 0).length).toBe(list.fused.length);
    expect(start.filter((r) => r.depth === 1).map((r) => r.target)).toEqual(list.direct.map((e) => e.shard));
    expect(start.every((r) => r.depth <= 1)).toBe(true);
    const heading = start.findIndex((r) => r.id === DIRECT_GROUP_ROW);
    expect(start.slice(0, heading).filter(isTargetRoot).length).toBe(list.groupAt);
    // The heading still folds.
    const folded = visibleRows(rows, allCollapsed(rows, new Set([DIRECT_GROUP_ROW]), NONE, false));
    expect(folded.some((r) => r.ancestors[0] === DIRECT_GROUP_ROW)).toBe(false);
    // Opening a root shows its tree (with what was folded inside it still folded).
    const first = list.fused[0].shard;
    const opened = visibleRows(rows, allCollapsed(rows, new Set([`${first}:r`]), NONE, false));
    expect(opened.filter((r) => r.target === first).length).toBe(rows.filter((r) => r.target === first).length);
    const child = rows.find((r) => r.target === first && r.depth === 1 && r.hasChildren);
    if (child) {
      const inside = visibleRows(rows, allCollapsed(rows, new Set([`${first}:r`]), new Set([child.id]), false));
      expect(inside.some((r) => r.ancestors.includes(child.id))).toBe(false);
    }
    // Expand All opens every top row; Collapse All closes every one (the heading too).
    expect(visibleRows(rows, allCollapsed(rows, allFlippedTo(rows, true, false), NONE, false)).length).toBe(rows.length);
    expect(visibleRows(rows, allCollapsed(rows, allFlippedTo(rows, false, false), NONE, false)).every((r) => r.depth === 0)).toBe(true);
  });

  it("with 2–4 targets starts with every root open (a few trees read best open)", () => {
    expect([1, 2, 3, 4].map(rootsOpenFor)).toEqual([true, true, true, true]);
    const rows = allTargetRows(list, outcome.data);
    expect(visibleRows(rows, allCollapsed(rows, NONE, NONE, true)).length).toBe(rows.length);
    // Flipping a root closes it; Collapse All closes every top row, Expand All opens them again.
    const first = `${list.fused[0].shard}:r`;
    expect(visibleRows(rows, allCollapsed(rows, new Set([first]), NONE, true)).some((r) => r.ancestors.includes(first))).toBe(false);
    expect(visibleRows(rows, allCollapsed(rows, allFlippedTo(rows, false, true), NONE, true)).every((r) => r.depth === 0)).toBe(true);
    expect(visibleRows(rows, allCollapsed(rows, allFlippedTo(rows, true, true), NONE, true)).length).toBe(rows.length);
  });

  it("places the farmed-directly heading by its total in the time sorts, last alphabetically", () => {
    const tops = (l: TargetList) => allTargetRows(l, outcome.data).filter((r) => r.id === DIRECT_GROUP_ROW || (isTargetRoot(r) && r.depth === 0));
    const longest = tops(list);
    const at = longest.findIndex((r) => r.id === DIRECT_GROUP_ROW);
    for (const r of longest.slice(0, at)) expect(list.byShard.get(r.target!)!.cost).toBeGreaterThanOrEqual(list.directCost);
    for (const r of longest.slice(at + 1)) expect(list.byShard.get(r.target!)!.cost).toBeLessThan(list.directCost);
    const shortestList = targetListOf(entries, "shortest");
    const shortest = tops(shortestList);
    const atShort = shortest.findIndex((r) => r.id === DIRECT_GROUP_ROW);
    for (const r of shortest.slice(0, atShort)) expect(shortestList.byShard.get(r.target!)!.cost).toBeLessThanOrEqual(shortestList.directCost);
    for (const r of shortest.slice(atShort + 1)) expect(shortestList.byShard.get(r.target!)!.cost).toBeGreaterThan(shortestList.directCost);
    expect(tops(targetListOf(entries, "name")).at(-1)?.id).toBe(DIRECT_GROUP_ROW);
    expect(tops(targetListOf(entries, "rarity")).at(-1)?.id).toBe(DIRECT_GROUP_ROW);
  });

  it("prices what is on screen first, then every other target's own row (never their trees)", () => {
    const rows = allTargetRows(list, outcome.data);
    const visible = limitRoots(visibleRows(rows, allCollapsed(rows, NONE, NONE, false)), list, false);
    const pricing = allPricingRows(visible, rows);
    expect(pricing.slice(0, visible.length)).toEqual(visible);
    const rest = pricing.slice(visible.length);
    expect(rest.every(isTargetRoot)).toBe(true);
    expect(new Set(pricing.filter(isTargetRoot).map((r) => r.target))).toEqual(new Set(orderedEntries(list).map((e) => e.shard)));
  });

  it("shows the first 10 targets until Show all, the heading always", () => {
    const rows = allTargetRows(list, outcome.data);
    const top = visibleRows(rows, allCollapsed(rows, new Set([DIRECT_GROUP_ROW]), NONE, false));
    const limited = limitRoots(top, list, false);
    expect(hiddenRoots(list)).toBe(list.fused.length - ALL_ROOTS_LIMIT);
    expect(limited.filter(isTargetRoot).map((r) => r.target)).toEqual(list.fused.slice(0, ALL_ROOTS_LIMIT).map((e) => e.shard));
    expect(limited.some((r) => r.id === DIRECT_GROUP_ROW)).toBe(true);
    expect(limitRoots(top, list, true)).toEqual(top);
    // The heading's targets stay reachable while the long tail is hidden.
    const all = visibleRows(rows, allCollapsed(rows, NONE, NONE, false));
    expect(limitRoots(all, list, false).filter((r) => r.ancestors[0] === DIRECT_GROUP_ROW).length).toBe(list.direct.length);
  });

  it("puts All targets first in the picker's ‹ › order", () => {
    expect(pickerOrder(list)[0]).toBe(ALL_TARGETS);
    expect(pickerOrder(list).slice(1)).toEqual(list.order);
    expect(stepPicker(list, ALL_TARGETS, -1)).toBeNull();
    expect(stepPicker(list, ALL_TARGETS, 1)).toBe(list.order[0]);
    expect(stepPicker(list, list.order[0], -1)).toBe(ALL_TARGETS);
    expect(stepPicker(list, list.order.at(-1)!, 1)).toBeNull();
    expect(stepPicker(list, null, 1)).toBeNull();
  });
});
