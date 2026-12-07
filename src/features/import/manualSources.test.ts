import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyManual,
  applyManualToBreakdown,
  cleanManual,
  describeAdd,
  manualAddAt,
  manualTotal,
  manualValue,
  rememberChoices,
  rememberedChoices,
  validChoices,
} from "./manualSources";

/** A hand-made list in the server's shape (contract §3; the API builds the real one). */
const MANUAL = [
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
  {
    id: "huntingHotspot",
    label: "Hunting Hotspot",
    group: "temporary",
    condition: "Standing in a Hotspot",
    input: "select",
    options: [
      { value: 0, label: "Off", add: {} },
      { value: 1, label: "On", add: { safariFortune: 25 } },
    ],
    default: 0,
  },
  { id: "eaglePets", label: "Eagle pets", group: "temporary", input: "number", number: { min: 0, max: 4, step: 1, rate: { safariFortune: 2.5 } }, default: 0 },
  {
    id: "desertTemple",
    label: "Desert Temple",
    group: "permanent",
    input: "number",
    number: { min: 0, max: 10, step: 1, unit: "tier", rate: { huntingFortune: 1.5 }, floor: true },
    default: 10,
  },
];

const sources = cleanManual(MANUAL);
// Server stats at the defaults: HF 100 + cake 1 + temple floor(15) = 116; Safari 24 (no Hotspot, no Eagles).
const STATS = { huntingFortune: 116, safariFortune: 24, huntingLevel: 42 };

describe("cleanManual", () => {
  it("keeps well-formed sources and drops malformed ones", () => {
    const cleaned = cleanManual([
      ...MANUAL,
      { id: "noOptions", label: "x", group: "temporary", input: "select", options: [], default: 0 },
      { id: "badDefault", label: "x", group: "temporary", input: "select", options: [{ value: 1, label: "a", add: {} }], default: 5 },
      { id: "badNumber", label: "x", group: "temporary", input: "number", number: { min: 5, max: 1, rate: {} }, default: 1 },
      { id: "noGroup", label: "x", input: "select", options: [{ value: 1, label: "a", add: {} }], default: 1 },
      { id: "centuryCake", label: "duplicate", group: "temporary", input: "select", options: [{ value: 1, label: "a", add: {} }], default: 1 },
      { id: "weirdInput", label: "x", group: "temporary", input: "slider", default: 1 },
      { label: "no id" },
      null,
      "junk",
    ]);
    expect(cleaned.map((s) => s.id)).toEqual(["centuryCake", "huntingHotspot", "eaglePets", "desertTemple"]);
    expect(cleanManual("nope")).toEqual([]);
  });

  it("keeps only the hunting stats in an add, finite and ≥ 0", () => {
    const [source] = cleanManual([
      {
        id: "x",
        label: "X",
        group: "permanent",
        input: "select",
        options: [{ value: 1, label: "a", add: { huntingFortune: 3, safariFortune: -1, farmingFortune: 9, junk: "1" } }],
        default: 1,
      },
    ]);
    expect(source.input === "select" && source.options[0].add).toEqual({ huntingFortune: 3 });
  });

  it("clamps a number default into its range", () => {
    const [source] = cleanManual([
      { id: "n", label: "N", group: "permanent", input: "number", number: { min: 0, max: 4, rate: { safariFortune: 2.5 } }, default: 9 },
    ]);
    expect(source.default).toBe(4);
    expect(source.input === "number" && source.number.step).toBe(1);
  });
});

describe("manual math", () => {
  it("reads values and adds", () => {
    expect(manualValue(sources[0], {})).toBe(1);
    expect(manualValue(sources[0], { centuryCake: 0 })).toBe(0);
    expect(manualValue(sources[0], { centuryCake: 7 })).toBe(1);
    expect(manualValue(sources[2], { eaglePets: 9 })).toBe(4);
    expect(manualAddAt(sources[2], 3)).toEqual({ safariFortune: 7.5 });
    expect(manualAddAt(sources[3], 7)).toEqual({ huntingFortune: 10 });
    expect(manualTotal(sources)).toEqual({ huntingFortune: 16, safariFortune: 0 });
  });

  it("is the identity at the defaults or without choices", () => {
    expect(applyManual(STATS, sources)).toBe(STATS);
    expect(applyManual(STATS, sources, {})).toBe(STATS);
    expect(applyManual(STATS, sources, { centuryCake: 1, desertTemple: 10 })).toBe(STATS);
    expect(applyManual(STATS, [], { centuryCake: 0 })).toBe(STATS);
  });

  it("swaps in the player's settings: stats + total(choices) − total(defaults)", () => {
    expect(applyManual(STATS, sources, { centuryCake: 0 })).toEqual({ ...STATS, huntingFortune: 115 });
    expect(applyManual(STATS, sources, { huntingHotspot: 1, eaglePets: 2 })).toEqual({ ...STATS, safariFortune: 54 });
    // floor(4 × 1.5) = 6 instead of 15.
    expect(applyManual(STATS, sources, { desertTemple: 4, centuryCake: 0 })).toEqual({ ...STATS, huntingFortune: 106 });
  });

  it("never goes below 0, and leaves a stat the server didn't send alone", () => {
    expect(applyManual({ huntingFortune: 5 }, sources, { desertTemple: 0 })).toEqual({ huntingFortune: 0 });
    expect(applyManual({ huntingLevel: 3 }, sources, { centuryCake: 0, huntingHotspot: 1 })).toEqual({ huntingLevel: 3 });
  });

  it("ignores invalid or stale choices", () => {
    expect(applyManual(STATS, sources, { centuryCake: 5, huntingHotspot: "on", unknownSource: 3 })).toBe(STATS);
    expect(validChoices(sources, { centuryCake: 0, huntingHotspot: "on", eaglePets: 9, desertTemple: 7, stale: 1 })).toEqual({
      centuryCake: 0,
      desertTemple: 7,
    });
  });

  it("keeps the breakdown summing to the adjusted stat", () => {
    const breakdown = { huntingFortune: { "Hunting Level 42": 42, "Starborn Century Cake": 1, "Desert Temple": 15 }, safariFortune: { "Safari Belt": 24 } };
    expect(applyManualToBreakdown(breakdown, sources)).toEqual(breakdown);
    expect(applyManualToBreakdown(breakdown, sources, { centuryCake: 0, desertTemple: 4, huntingHotspot: 1, eaglePets: 2 })).toEqual({
      huntingFortune: { "Hunting Level 42": 42, "Desert Temple": 6 },
      safariFortune: { "Safari Belt": 24, "Hunting Hotspot": 25, "Eagle pets": 5 },
    });
    // The input is not changed.
    expect(breakdown.huntingFortune["Starborn Century Cake"]).toBe(1);
  });

  it("describes an add", () => {
    expect(describeAdd({ huntingFortune: 1 })).toBe("+1 Hunting Fortune");
    expect(describeAdd({ safariFortune: 7.5, huntingFortune: 2 })).toBe("+2 Hunting Fortune, +7.5 Safari Hunting Fortune");
    expect(describeAdd({})).toBe("0");
  });
});

describe("remembered choices (hunting_manual_sources)", () => {
  let items: Map<string, string>;
  beforeEach(() => {
    items = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("merges over the stored settings and reads back the ones that fit", () => {
    items.set("hunting_manual_sources", JSON.stringify({ bestiary: 3, centuryCake: 1 }));
    rememberChoices({ centuryCake: 0, eaglePets: 2 });
    expect(JSON.parse(items.get("hunting_manual_sources")!)).toEqual({ bestiary: 3, centuryCake: 0, eaglePets: 2 });
    expect(rememberedChoices(sources)).toEqual({ centuryCake: 0, eaglePets: 2 });
  });

  it("survives junk in storage", () => {
    items.set("hunting_manual_sources", "not json");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(rememberedChoices(sources)).toEqual({});
    items.set("hunting_manual_sources", JSON.stringify({ centuryCake: { on: true }, eaglePets: 9 }));
    expect(rememberedChoices(sources)).toEqual({});
  });
});
