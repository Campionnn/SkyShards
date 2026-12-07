import { describe, expect, it, vi } from "vitest";
import { loadFusionJson } from "../../test/fixtures";
import { NO_SHARD_SHEET, insideSheet, type ShardSheetApi } from "./sheetContext";
import {
  INITIAL_SHEET_STATE,
  MAX_SHEET_STACK,
  currentEntry,
  entryShardId,
  previousEntry,
  sheetReducer,
  type FocusTarget,
  type SheetAction,
  type SheetState,
} from "./sheetState";

const run = (...actions: SheetAction[]): SheetState => actions.reduce(sheetReducer, INITIAL_SHEET_STATE);
const open = (query: string, shardId: string | null = query, extra: Partial<Extract<SheetAction, { type: "open" }>> = {}): SheetAction => ({
  type: "open",
  query,
  shardId,
  ...extra,
});
const swap = (query: string, shardId: string | null = query, extra: Partial<Extract<SheetAction, { type: "open" }>> = {}) =>
  open(query, shardId, { ...extra, swap: true });
const ids = (state: SheetState) => state.stack.map((entry) => entry.shardId ?? entry.query);
/** A stand-in for the label that opened the sheet (identity is what counts). */
const label = (): FocusTarget => ({ focus: () => {}, isConnected: true });

describe("sheetReducer (Greenhouse semantics: outside starts a stack, inside pushes, Back pops)", () => {
  it("opens on a shard from outside, with the label focus returns to", () => {
    const from = label();
    const state = run(open("E33", "E33", { returnFocus: from, section: "market" }));
    expect(state.isOpen).toBe(true);
    expect(currentEntry(state)).toEqual({ query: "E33", shardId: "E33", section: "market", key: 1 });
    expect(previousEntry(state)).toBeNull();
    expect(state.returnFocus).toBe(from);
  });

  it("swaps from inside: pushes, Back returns, and Back on the first entry does nothing", () => {
    const state = run(open("E33"), swap("L6"), swap("C1"));
    expect(ids(state)).toEqual(["E33", "L6", "C1"]);
    expect(previousEntry(state)?.shardId).toBe("L6");
    const back = sheetReducer(state, { type: "back" });
    expect(ids(back)).toEqual(["E33", "L6"]);
    const first = run(open("E33"));
    expect(sheetReducer(first, { type: "back" })).toBe(first);
  });

  it("opening from outside while open starts a new stack and takes the new label", () => {
    const a = label();
    const b = label();
    const state = run(open("E33", "E33", { returnFocus: a }), swap("L6"), open("C1", "C1", { returnFocus: b }));
    expect(ids(state)).toEqual(["C1"]);
    expect(state.returnFocus).toBe(b);
  });

  it("a swap keeps the label of the open that started the stack", () => {
    const a = label();
    expect(run(open("E33", "E33", { returnFocus: a }), swap("L6", "L6", { returnFocus: label() })).returnFocus).toBe(a);
  });

  it("swapping to the shard shown only moves to the section (new key), or does nothing", () => {
    const state = run(open("E33"));
    expect(sheetReducer(state, swap("E33"))).toBe(state);
    const moved = sheetReducer(state, swap("ghost", "E33", { section: "recipes" }));
    expect(moved.stack).toHaveLength(1);
    expect(currentEntry(moved)).toMatchObject({ query: "E33", section: "recipes" });
    expect(currentEntry(moved)!.key).not.toBe(currentEntry(state)!.key);
  });

  it("compares unresolved entries by their normalised query", () => {
    const state = run(open("Glacite Walker", null), swap("glacite-walker", null));
    expect(state.stack).toHaveLength(1);
    expect(run(open("Glacite Walker", null), swap("ghost", null)).stack).toHaveLength(2);
  });

  it("a swap while closed opens normally", () => {
    const state = run(swap("E33", "E33", { returnFocus: label() }));
    expect(ids(state)).toEqual(["E33"]);
    expect(state.returnFocus).not.toBeNull();
  });

  it("close empties the stack; keys keep counting so a reopened entry is new", () => {
    const opened = run(open("E33"), swap("L6"));
    const closed = sheetReducer(opened, { type: "close" });
    expect(closed).toEqual({ ...INITIAL_SHEET_STATE, nextKey: opened.nextKey });
    expect(currentEntry(closed)).toBeNull();
    expect(sheetReducer(closed, { type: "close" })).toBe(closed);
    expect(sheetReducer(closed, { type: "back" })).toBe(closed);
    const reopened = sheetReducer(closed, open("E33"));
    expect(currentEntry(reopened)!.key).toBeGreaterThan(Math.max(...opened.stack.map((entry) => entry.key)));
  });

  it("ignores a blank query", () => {
    expect(run(open("   ", null))).toBe(INITIAL_SHEET_STATE);
  });

  it(`keeps the last ${MAX_SHEET_STACK} entries`, () => {
    const actions = [open("S0"), ...Array.from({ length: MAX_SHEET_STACK + 10 }, (_, i) => swap(`S${i + 1}`))];
    const state = run(...actions);
    expect(state.stack).toHaveLength(MAX_SHEET_STACK);
    expect(currentEntry(state)!.shardId).toBe(`S${MAX_SHEET_STACK + 10}`);
  });

  it("entryShardId resolves a deep link opened before the data loaded (slug, name, internal id)", () => {
    const fusion = loadFusionJson();
    const shards = Object.entries(fusion.shards).map(([id, shard]) => ({ ...shard, id }));
    const ghost = shards.find((shard) => shard.internal_id === "SHARD_GHOST")!;
    for (const query of ["ghost", "Ghost", "SHARD_GHOST", ghost.id.toLowerCase()]) {
      expect(entryShardId({ query, shardId: null }, shards)).toBe(ghost.id);
    }
    expect(entryShardId({ query: "ghost", shardId: null }, [])).toBeNull();
    expect(entryShardId({ query: "no such shard", shardId: null }, shards)).toBeNull();
    expect(entryShardId({ query: "whatever", shardId: "E33" }, [])).toBe("E33");
  });
});

describe("the context API", () => {
  it("without a provider, every call does nothing", () => {
    expect(NO_SHARD_SHEET.available).toBe(false);
    expect(NO_SHARD_SHEET.isOpen).toBe(false);
    expect(() => {
      NO_SHARD_SHEET.openShard("E33");
      NO_SHARD_SHEET.swapShard("E33");
      NO_SHARD_SHEET.back();
      NO_SHARD_SHEET.close();
    }).not.toThrow();
  });

  it("inside the sheet, openShard swaps", () => {
    const api: ShardSheetApi = { ...NO_SHARD_SHEET, available: true, openShard: vi.fn(), swapShard: vi.fn() };
    insideSheet(api).openShard("L6", { section: "rate" });
    expect(api.swapShard).toHaveBeenCalledWith("L6", { section: "rate" });
    expect(api.openShard).not.toHaveBeenCalled();
  });
});
