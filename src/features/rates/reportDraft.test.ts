import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearReportDraft,
  consumeReportReopen,
  hasPendingReportReopen,
  loadReportDraft,
  parseReportDraft,
  REPORT_DRAFT_KEY,
  saveReportDraft,
  type ReportDraft,
} from "./reportDraft";

/** In-memory `sessionStorage` (the vitest environment is `node`). */
class FakeStorage {
  items = new Map<string, string>();
  getItem = (key: string): string | null => this.items.get(key) ?? null;
  setItem = (key: string, value: string): void => void this.items.set(key, String(value));
  removeItem = (key: string): void => void this.items.delete(key);
}

const DRAFT: ReportDraft = {
  shard: "SHARD_GHOST",
  method: "black_hole",
  mode: "session",
  shards: 150,
  hours: 0,
  minutes: 10,
  perHour: null,
  stats: { hunterFortune: 170, woodenBait: true },
  tool: "Pocket Black Hole",
  reopen: true,
  returnPath: "/shards/ghost?section=rate",
};

let store: FakeStorage;
beforeEach(() => {
  store = new FakeStorage();
  vi.stubGlobal("sessionStorage", store);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the report draft (sessionStorage)", () => {
  it("round-trips under its key and clears", () => {
    expect(loadReportDraft()).toBeNull();
    saveReportDraft(DRAFT);
    expect(JSON.parse(store.items.get(REPORT_DRAFT_KEY)!)).toEqual(DRAFT);
    expect(loadReportDraft()).toEqual(DRAFT);
    clearReportDraft();
    expect(loadReportDraft()).toBeNull();
  });

  it("reopens once after the login redirect, keeping the fields", () => {
    saveReportDraft(DRAFT);
    expect(hasPendingReportReopen()).toBe(true);
    expect(hasPendingReportReopen()).toBe(true); // asking doesn't clear it
    expect(consumeReportReopen()).toBe(true);
    expect(consumeReportReopen()).toBe(false);
    expect(hasPendingReportReopen()).toBe(false);
    expect(loadReportDraft()).toEqual({ ...DRAFT, reopen: false });
  });

  it("parses tolerantly: bad JSON or no shard / method is no draft; other fields fall back", () => {
    for (const raw of [null, "", "{", "[]", '"x"', JSON.stringify({ ...DRAFT, shard: "" }), JSON.stringify({ ...DRAFT, method: 3 })])
      expect(parseReportDraft(raw)).toBeNull();
    const odd = parseReportDraft(
      JSON.stringify({
        shard: "SHARD_GHOST",
        method: "charm",
        mode: "weekly",
        shards: -1,
        hours: "1",
        minutes: 30,
        perHour: null,
        stats: { hunterFortune: 150, leviathanLevel: "10", woodenBait: "yes", "bad key": 1, tiamatLevel: Infinity },
        tool: "   ",
        reopen: "true",
        returnPath: "//evil.example",
      }),
    );
    expect(odd).toEqual({
      shard: "SHARD_GHOST",
      method: "charm",
      mode: "session",
      shards: null,
      hours: null,
      minutes: 30,
      perHour: null,
      stats: { hunterFortune: 150 },
      tool: null,
      reopen: false,
      returnPath: "/",
    });
    expect(parseReportDraft(JSON.stringify({ shard: "SHARD_COD", method: "trap", mode: "rate", perHour: 420 }))).toMatchObject({
      mode: "rate",
      perHour: 420,
      stats: {},
    });
  });

  it("without sessionStorage, or when it throws, nothing is kept and nothing breaks", () => {
    vi.stubGlobal("sessionStorage", undefined);
    saveReportDraft(DRAFT);
    expect(loadReportDraft()).toBeNull();
    expect(consumeReportReopen()).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    vi.stubGlobal("sessionStorage", throwing);
    expect(() => saveReportDraft(DRAFT)).not.toThrow();
    expect(() => clearReportDraft()).not.toThrow();
    expect(hasPendingReportReopen()).toBe(false);
  });

  it("imports nothing at runtime (the app shell calls it on every load)", () => {
    const source = readFileSync(new URL("./reportDraft.ts", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => /^import\b/.test(line));
    expect(imports.every((line) => line.startsWith("import type "))).toBe(true);
  });
});
