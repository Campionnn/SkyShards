import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeHypixelImport,
  getHypixelImportRequest,
  getLastUndo,
  IMPORT_TOAST_ID,
  openHypixelImport,
  setLastUndo,
  subscribeHypixelImport,
} from "./importHost";

describe("the app-wide import dialog", () => {
  afterEach(() => closeHypixelImport());

  it("opens with the options asked for, and closes once", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeHypixelImport(listener);
    expect(getHypixelImportRequest()).toBeNull();
    openHypixelImport({ username: " Ke5o ", profileId: "p-banana", autoStart: true });
    expect(getHypixelImportRequest()).toMatchObject({ username: "Ke5o", profileId: "p-banana", autoStart: true });
    closeHypixelImport();
    closeHypixelImport();
    expect(getHypixelImportRequest()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("leaves out options not given (an empty username is none)", () => {
    openHypixelImport();
    expect(Object.keys(getHypixelImportRequest()!)).toEqual(["id"]);
    openHypixelImport({ username: "  ", autoStart: false });
    expect(Object.keys(getHypixelImportRequest()!)).toEqual(["id"]);
  });

  it("keeps the last apply's Undo: it runs once from either place, and the next apply replaces it", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeHypixelImport(listener);
    const first = vi.fn();
    const undoFirst = setLastUndo(first)!;
    expect(getLastUndo()).toBe(undoFirst);
    // The next apply: the first Undo can't run any more (not from its old toast either).
    const second = vi.fn();
    const undoSecond = setLastUndo(second)!;
    expect(getLastUndo()).toBe(undoSecond);
    undoFirst();
    expect(first).not.toHaveBeenCalled();
    expect(getLastUndo()).toBe(undoSecond);
    // The toast's Undo and "Undo import" are the same function: it runs once and clears itself.
    undoSecond();
    undoSecond();
    expect(second).toHaveBeenCalledTimes(1);
    expect(getLastUndo()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
    // Forgetting it.
    setLastUndo(vi.fn());
    expect(setLastUndo(null)).toBeNull();
    expect(getLastUndo()).toBeNull();
    expect(IMPORT_TOAST_ID).toBe("hypixel-import");
    unsubscribe();
  });

  it("starts over when asked again, even for the same thing (a new id)", () => {
    openHypixelImport({ username: "Ke5o" });
    const first = getHypixelImportRequest()!;
    openHypixelImport({ username: "Ke5o" });
    const second = getHypixelImportRequest()!;
    expect(second).not.toBe(first);
    expect(second.id).toBeGreaterThan(first.id);
  });
});
