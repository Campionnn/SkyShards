import { afterEach, describe, expect, it, vi } from "vitest";
import { closeHypixelImport, getHypixelImportRequest, openHypixelImport, subscribeHypixelImport } from "./importHost";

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

  it("starts over when asked again, even for the same thing (a new id)", () => {
    openHypixelImport({ username: "Ke5o" });
    const first = getHypixelImportRequest()!;
    openHypixelImport({ username: "Ke5o" });
    const second = getHypixelImportRequest()!;
    expect(second).not.toBe(first);
    expect(second.id).toBeGreaterThan(first.id);
  });
});
