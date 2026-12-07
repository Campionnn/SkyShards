import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_FORM } from "../../context/initialForm";
import type { CalculationFormData } from "../../schemas";
import { loadFusionJson } from "../../test/fixtures";
import type { HypixelProfileMeta } from "../../utilities";
import { HuntingImportError, normalizeResponse } from "./huntingImport";
import {
  importErrorOf,
  initialUsername,
  keepsResponse,
  tickedChangeCount,
  tickedKeys,
  undoSnapshot,
  withTick,
  writeImport,
  type ImportBefore,
  type ImportWriters,
} from "./importSession";
import { buildImportContext } from "./mapping";
import { applyPreview, buildPreview, type AppliedImport } from "./preview";

const ctx = buildImportContext(
  loadFusionJson(),
  JSON.parse(readFileSync(new URL("../../desc.json", import.meta.url), "utf8")) as Record<string, { id?: unknown }>,
);

const RESPONSE = normalizeResponse({
  username: "Ke5o",
  uuid: "u",
  profileId: "p1",
  profiles: [{ profileId: "p1", cuteName: "Banana", gameMode: null, selected: true }],
  stats: { ironman: false, huntingFortune: 67, safariFortune: 24, kuudraTierCompleted: "t5" },
  attributes: { pure_reptile: 9 },
  shards: { SHARD_NEWT: 12 },
  manual: [
    {
      id: "centuryCake",
      label: "Starborn Century Cake",
      group: "temporary",
      input: "select",
      options: [
        { value: 0, label: "Off", add: {} },
        { value: 1, label: "On", add: { huntingFortune: 1 } },
      ],
      default: 1,
    },
  ],
});

const CURRENT = { form: { ...DEFAULT_FORM, hunterFortune: 66 }, inventory: new Map<string, number>(), ownedAttributes: new Map<string, number>() };

describe("ticks", () => {
  const preview = buildPreview(RESPONSE, CURRENT, ctx, null);

  it("follow each row's default until the player touches it", () => {
    expect([...tickedKeys(preview, new Map())]).toEqual(["ironman", "huntingFortune", "safariFortune", "shardLevels", "ownedAttributes", "inventory"]);
    const ticked = tickedKeys(preview, new Map());
    const overrides = withTick(withTick(new Map(), ticked, "kuudraTier"), ticked, "inventory", false);
    expect([...overrides]).toEqual([
      ["kuudraTier", true],
      ["inventory", false],
    ]);
    const next = tickedKeys(preview, overrides);
    expect(next.has("kuudraTier")).toBe(true);
    expect(next.has("inventory")).toBe(false);
    expect(tickedKeys(null, overrides).size).toBe(0);
  });

  it("keep the player's choice across a manual-source change; untouched rows follow the new default", () => {
    // Cake off: Hunting Fortune 67 → 66 = the form's value, so the row changes nothing and isn't ticked by default.
    const cakeOff = buildPreview(RESPONSE, CURRENT, ctx, null, { centuryCake: 0 });
    expect(tickedKeys(cakeOff, new Map()).has("huntingFortune")).toBe(false);
    const overrides = withTick(new Map(), tickedKeys(preview, new Map()), "safariFortune", false);
    const after = tickedKeys(cakeOff, overrides);
    expect(after.has("safariFortune")).toBe(false);
    expect(after.has("huntingFortune")).toBe(false);
    // An override for a row the new preview doesn't have is ignored.
    const odd = buildPreview({ ...RESPONSE, shards: null }, CURRENT, ctx, null);
    expect(tickedKeys(odd, new Map([["inventory", true]])).has("inventory")).toBe(false);
  });

  it("count the ticked rows that change something", () => {
    const ticked = tickedKeys(preview, new Map());
    expect(tickedChangeCount(preview, ticked)).toBe(6);
    expect(tickedChangeCount(preview, new Set(["kuudraTier"]))).toBe(1);
    expect(tickedChangeCount(null, ticked)).toBe(0);
  });
});

describe("username and answers", () => {
  const meta: HypixelProfileMeta = { username: "LastOne", profileName: "Banana", lastImportTime: 1 };

  it("starts from the username asked for, else the last import's", () => {
    expect(initialUsername({ username: " Ke5o " }, meta)).toBe("Ke5o");
    expect(initialUsername({}, meta)).toBe("LastOne");
    expect(initialUsername(null, meta)).toBe("LastOne");
    expect(initialUsername({ username: "  " }, null)).toBe("");
  });

  it("keeps an answer on screen only while the same player loads", () => {
    expect(keepsResponse(RESPONSE, "ke5o ")).toBe(true);
    expect(keepsResponse(RESPONSE, "Someone")).toBe(false);
    expect(keepsResponse(null, "Ke5o")).toBe(false);
  });
});

describe("importErrorOf", () => {
  it("passes the readable message and the wait on, and says nothing for an abort", () => {
    expect(importErrorOf(new HuntingImportError(429, "Too many imports right now. Try again in 42 s.", 42), 1_000)).toEqual({
      message: "Too many imports right now. Try again in 42 s.",
      status: 429,
      retryAfter: 42,
      retryAt: 43_000,
    });
    expect(importErrorOf(new HuntingImportError(404, 'Player "x" not found.'))).toMatchObject({ status: 404, retryAfter: null, retryAt: null });
    expect(importErrorOf(new DOMException("aborted", "AbortError"))).toBeNull();
    expect(importErrorOf(new Error("Failed to load fusion-data.json"))).toMatchObject({ status: -1, message: expect.stringContaining("shard data") });
  });
});

describe("writing an import", () => {
  const before: ImportBefore = {
    form: { ...DEFAULT_FORM, hunterFortune: 66, crocodileLevel: 2, moneyPerHour: 5 },
    inventory: new Map([["C1", 5]]),
    ownedAttributes: new Map([["C35", 3]]),
    meta: { username: "Ke5o", profileName: "Apple", lastImportTime: 1 },
  };

  /** Fake setters over one state, recording the calls in order. */
  const fakeWriters = (form: CalculationFormData) => {
    const state = {
      form,
      inventory: before.inventory as Map<string, number>,
      ownedAttributes: before.ownedAttributes as Map<string, number>,
      meta: before.meta,
    };
    const calls: string[] = [];
    const writers: ImportWriters = {
      setForm: (update) => {
        calls.push("form");
        state.form = typeof update === "function" ? update(state.form) : update;
      },
      setInventory: (inventory) => {
        calls.push("inventory");
        state.inventory = inventory;
      },
      setOwnedAttributes: (attributes) => {
        calls.push("ownedAttributes");
        state.ownedAttributes = attributes;
      },
      setProfileMeta: (meta) => {
        calls.push("meta");
        state.meta = meta;
      },
      rememberChoices: vi.fn(() => void calls.push("choices")),
    };
    return { state, calls, writers };
  };

  const preview = buildPreview(RESPONSE, before, ctx, before.meta, { centuryCake: 0 });
  const applied: AppliedImport = applyPreview(preview, ["huntingFortune", "shardLevels", "inventory"], 2);

  it("snapshots only what the apply changes", () => {
    const snapshot = undoSnapshot(applied, before);
    expect(Object.keys(snapshot.form).sort()).toEqual(Object.keys(applied.formPatch).sort());
    expect(snapshot.form).toMatchObject({ crocodileLevel: 2, newtLevel: 0 });
    expect(snapshot.inventory).toEqual(before.inventory);
    expect(snapshot.inventory).not.toBe(before.inventory);
    expect(snapshot).not.toHaveProperty("ownedAttributes");
    expect(snapshot.meta).toBe(before.meta);
  });

  it("writes everything in one batch over the latest form, and Undo puts it back once", () => {
    const { state, calls, writers } = fakeWriters(before.form);
    const undo = writeImport(applied, { centuryCake: 0 }, before, writers);
    expect(calls).toEqual(["form", "inventory", "meta", "choices"]);
    expect(writers.rememberChoices).toHaveBeenCalledWith({ centuryCake: 0 });
    // Hunting Fortune 67 − the cake = 66 (already the form's), the levels: written over the form, the rest untouched.
    expect(applied.formPatch).toMatchObject({ hunterFortune: 66, crocodileLevel: 4 });
    expect(state.form).toEqual({ ...before.form, ...applied.formPatch });
    expect(state.inventory).toEqual(new Map([["C35", 12]]));
    expect(state.meta).toBe(applied.meta);

    // Something else changes the form before Undo: it survives.
    state.form = { ...state.form, moneyPerHour: 9 };
    calls.length = 0;
    undo();
    undo();
    expect(calls).toEqual(["form", "inventory", "meta"]);
    expect(state.form).toEqual({ ...before.form, moneyPerHour: 9 });
    expect(state.inventory).toEqual(before.inventory);
    expect(state.meta).toBe(before.meta);
  });

  it("doesn't touch the form when no form row was ticked", () => {
    const { calls, writers } = fakeWriters(before.form);
    const undo = writeImport(applyPreview(preview, ["inventory"]), {}, before, writers);
    undo();
    expect(calls).toEqual(["inventory", "meta", "choices", "inventory", "meta"]);
  });
});
