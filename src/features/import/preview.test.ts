import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_FORM } from "../../context/initialForm";
import type { CalculationFormData } from "../../schemas";
import { loadFusionJson } from "../../test/fixtures";
import type { HypixelProfileMeta } from "../../utilities";
import type { ImportRowKey } from "./fields";
import { normalizeResponse } from "./huntingImport";
import { buildImportContext } from "./mapping";
import { applyPreview, buildPreview, provenance, type CountsPreviewRow, type FormPreviewRow, type ImportCurrent, type ImportPreview } from "./preview";

const ctx = buildImportContext(
  loadFusionJson(),
  JSON.parse(readFileSync(new URL("../../desc.json", import.meta.url), "utf8")) as Record<string, { id?: unknown }>,
);

/** The answer for E2E_Player's Banana profile (the shape of the e2e mock, research/e2e/lib.mjs HUNTING_FIXTURES). */
const RESPONSE = normalizeResponse({
  username: "E2E_Player",
  uuid: "00000000000000000000000000000e2e",
  profileId: "p-banana",
  profiles: [
    { profileId: "p-apple", cuteName: "Apple", gameMode: "ironman", selected: false, members: 1 },
    { profileId: "p-banana", cuteName: "Banana", gameMode: "ironman", selected: true, members: 2 },
  ],
  stats: { ironman: true, huntingFortune: 152, safariFortune: 24, huntingLevel: 42, kuudraTierCompleted: "t5" },
  attributes: {
    decent_karma: 34,
    good_karma: 64,
    pure_reptile: 9,
    hunters_pressure: 4,
    nature_elemental: 96,
    rabbit_youth: 2,
    hunters_grasp: 232,
    mystery_key: 5,
  },
  shards: {
    SHARD_GROVE: 64,
    SHARD_NEWT: 12,
    SHARD_BAMBULEAF: 20,
    SHARD_PYTHON: 3,
    SHARD_CHOCOBUN: 4,
    SHARD_FLORA: 2,
    SHARD_PACKRAT_SKULL: 7,
    SHARD_FUTURE_THING: 1,
  },
  breakdown: {
    huntingFortune: {
      "Hunting Level 42": 42,
      "Hunter's Luck 50 (HotF)": 50,
      "David's Cloak": 23,
      "Safari Belt (Haunted VIII)": 20,
      "Majestic Safari Belt (Mythic)": 4,
      "Megalith X (+30% Echo)": 12,
      "Starborn Century Cake": 1,
    },
    safariFortune: { "Safari Belt (Haunted VIII)": 20, "Majestic Safari Belt (Mythic)": 4 },
  },
  missing: ["Kuudra Core: no Kuudra Core in the accessory bag"],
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
    {
      id: "huntingHotspot",
      label: "Hunting Hotspot",
      group: "temporary",
      input: "select",
      options: [
        { value: 0, label: "Off", add: {} },
        { value: 1, label: "On", add: { safariFortune: 25 } },
      ],
      default: 0,
    },
  ],
});

const IMPORTED_LEVELS = {
  newtLevel: 6,
  salamanderLevel: 10,
  lizardKingLevel: 0,
  leviathanLevel: 0,
  pythonLevel: 2,
  kingCobraLevel: 10,
  seaSerpentLevel: 0,
  tiamatLevel: 0,
  crocodileLevel: 4,
};

const current = (form: Partial<CalculationFormData> = {}, rest: Partial<Omit<ImportCurrent, "form">> = {}): ImportCurrent => ({
  form: { ...DEFAULT_FORM, ...form },
  inventory: new Map([
    ["C1", 5],
    ["C35", 12],
    ["R39", 100],
  ]),
  ownedAttributes: new Map([
    ["C35", 34],
    ["R54", 232],
  ]),
  ...rest,
});

const row = (preview: ImportPreview, key: ImportRowKey) => preview.rows.find((r) => r.key === key);
const formRow = (preview: ImportPreview, key: ImportRowKey) => row(preview, key) as FormPreviewRow;
const countsRow = (preview: ImportPreview, key: ImportRowKey) => row(preview, key) as CountsPreviewRow;
const defaultTicks = (preview: ImportPreview) => preview.rows.filter((r) => r.defaultTicked).map((r) => r.key);

const META: HypixelProfileMeta = { username: "e2e_player", profileName: "Banana", lastImportTime: 1, profileId: "p-banana", gameMode: "ironman" };

describe("buildPreview", () => {
  const preview = buildPreview(RESPONSE, current(), ctx, null);

  it("has one row per field the answer has, in registry order", () => {
    expect(preview.rows.map((r) => r.key)).toEqual(["ironman", "huntingFortune", "safariFortune", "shardLevels", "kuudraTier", "ownedAttributes", "inventory"]);
    expect(preview).toMatchObject({ username: "E2E_Player", profileId: "p-banana", profileName: "Banana", gameMode: "ironman", previousFields: {} });
    expect(preview.missing).toEqual(["Kuudra Core: no Kuudra Core in the accessory bag"]);
  });

  it("ticks changed rows, leaves unchanged ones and the Kuudra suggestion unticked", () => {
    expect(formRow(preview, "ironman")).toMatchObject({ from: "Ironman", to: "Ironman", changed: false, defaultTicked: false, reason: null });
    expect(formRow(preview, "huntingFortune")).toMatchObject({
      from: "0",
      to: "152",
      changed: true,
      defaultTicked: true,
      reason: null,
      patch: { hunterFortune: 152 },
    });
    expect(formRow(preview, "safariFortune")).toMatchObject({ from: "0", to: "24", changed: true, defaultTicked: true });
    expect(formRow(preview, "kuudraTier")).toMatchObject({ from: "No Kuudra", to: "T5", changed: true, defaultTicked: false, reason: "suggestion" });
    expect(defaultTicks(preview)).toEqual(["huntingFortune", "safariFortune", "shardLevels", "ownedAttributes", "inventory"]);
  });

  it("shows the shard levels as one row with a line per shard", () => {
    const levels = formRow(preview, "shardLevels");
    expect(levels.patch).toEqual(IMPORTED_LEVELS);
    expect(levels.detail).toHaveLength(9);
    expect(levels.detail.find((d) => d.id === "crocodileLevel")).toEqual({ id: "crocodileLevel", label: "Crocodile", from: 0, to: 4, changed: true });
    expect(levels.detail.filter((d) => d.changed).map((d) => d.label)).toEqual(["Newt", "Salamander", "Python", "King Cobra", "Crocodile"]);
    expect(levels.from).toBe("Newt 0, Salamander 0 (+3 more)");
    expect(levels.to).toBe("Newt 6, Salamander 10 (+3 more)");
  });

  it("summarises the inventory replacement with its biggest changes", () => {
    const inventory = countsRow(preview, "inventory");
    expect(inventory.diff).toEqual({ typesBefore: 3, typesAfter: 7, addedTypes: 5, removedTypes: 1, changedTypes: 1, totalBefore: 117, totalAfter: 112 });
    expect(inventory.from).toBe("3 types · 117 shards");
    expect(inventory.to).toBe("7 types · 112 shards");
    expect(inventory.detail.map((d) => [d.id, d.from, d.to])).toEqual([
      ["R39", 100, 0],
      ["C1", 5, 64],
      ["U25", 0, 20],
      ["U73", 0, 7],
      ["C48", 0, 4],
      ["R9", 0, 3],
      ["L52", 0, 2],
    ]);
    expect(Object.fromEntries(inventory.counts)).toEqual({ C1: 64, C35: 12, U25: 20, R9: 3, C48: 4, L52: 2, U73: 7 });
  });

  it("caps attributes above their rarity's max and flags them (A7)", () => {
    const attributes = countsRow(preview, "ownedAttributes");
    expect(attributes.capped).toEqual([{ id: "R54", count: 232, cap: 48, label: "King Cobra" }]);
    expect(attributes.counts.get("R54")).toBe(48);
    expect(attributes.from).toBe("2 attributes");
    expect(attributes.to).toBe("7 attributes");
    expect(attributes.diff).toMatchObject({ addedTypes: 5, removedTypes: 0, changedTypes: 1 });
  });

  it("lists ids the site doesn't know yet", () => {
    expect(preview.unknown).toEqual({ shards: ["SHARD_FUTURE_THING"], attributes: ["mystery_key"] });
  });

  it("marks rows that change nothing as unchanged", () => {
    const same = buildPreview(
      RESPONSE,
      current(
        { hunterFortune: 152, safariFortune: 24, ...IMPORTED_LEVELS },
        { inventory: countsRow(preview, "inventory").counts, ownedAttributes: countsRow(preview, "ownedAttributes").counts },
      ),
      ctx,
      null,
    );
    expect(same.rows.filter((r) => r.changed).map((r) => r.key)).toEqual(["kuudraTier"]);
    expect(defaultTicks(same)).toEqual([]);
    expect(formRow(same, "shardLevels")).toMatchObject({ from: "No changes", to: "No changes" });
  });

  it("reads safariFortune missing from an old form as 0", () => {
    const old = { ...DEFAULT_FORM } as Partial<CalculationFormData>;
    delete old.safariFortune;
    const p = buildPreview(RESPONSE, { ...current(), form: old as CalculationFormData }, ctx, null);
    expect(formRow(p, "safariFortune")).toMatchObject({ from: "0", to: "24", changed: true });
  });

  it("applies the manual settings to the stats and the sources", () => {
    const p = buildPreview(RESPONSE, current(), ctx, null, { centuryCake: 0, huntingHotspot: 1 });
    expect(formRow(p, "huntingFortune").patch).toEqual({ hunterFortune: 151 });
    expect(formRow(p, "safariFortune").patch).toEqual({ safariFortune: 49 });
    expect(p.breakdown.huntingFortune).not.toHaveProperty("Starborn Century Cake");
    expect(p.breakdown.safariFortune).toMatchObject({ "Hunting Hotspot": 25 });
    // The answer itself is untouched.
    expect(RESPONSE.stats.huntingFortune).toBe(152);
  });

  it("leaves out rows the server couldn't read", () => {
    const off = buildPreview({ ...RESPONSE, shards: null, attributes: null, stats: { ironman: false } }, current(), ctx, null);
    expect(off.rows.map((r) => r.key)).toEqual(["ironman"]);
    expect(formRow(off, "ironman")).toMatchObject({ from: "Ironman", to: "Normal", defaultTicked: true });
    expect(off.unknown).toEqual({ shards: [], attributes: [] });
    const odd = buildPreview({ ...RESPONSE, stats: { huntingFortune: "lots", kuudraTierCompleted: "t9" } }, current(), ctx, null);
    expect(odd.rows.map((r) => r.key)).toEqual(["shardLevels", "ownedAttributes", "inventory"]);
  });
});

describe("edited fields (IMP-06)", () => {
  const fields = { hunterFortune: 140, safariFortune: 24, ...IMPORTED_LEVELS, crocodileLevel: 4, pythonLevel: 1 };

  it("starts a field edited since the last import of the same player and profile unticked", () => {
    const p = buildPreview(RESPONSE, current({ hunterFortune: 145, safariFortune: 24, ...IMPORTED_LEVELS, pythonLevel: 1 }), ctx, { ...META, fields });
    expect(formRow(p, "huntingFortune")).toMatchObject({ from: "145", to: "152", changed: true, defaultTicked: false, reason: "edited" });
    // Python was imported as 1 and is still 1: Hypixel moved on, the player didn't edit it.
    expect(formRow(p, "shardLevels")).toMatchObject({ changed: true, defaultTicked: true, reason: null });
    expect(p.previousFields).toEqual(fields);
  });

  it("flags the edited level and leaves the whole levels row unticked", () => {
    const p = buildPreview(RESPONSE, current({ ...IMPORTED_LEVELS, crocodileLevel: 7 }), ctx, { ...META, fields });
    const levels = formRow(p, "shardLevels");
    expect(levels).toMatchObject({ changed: true, defaultTicked: false, reason: "edited" });
    expect(levels.detail.filter((d) => d.edited).map((d) => d.id)).toEqual(["crocodileLevel"]);
    expect(levels.detail.find((d) => d.id === "pythonLevel")).not.toHaveProperty("edited");
  });

  it("doesn't call anything edited for another profile, another player or an old record", () => {
    const form = current({ hunterFortune: 145 });
    for (const meta of [
      { ...META, fields, profileId: "p-apple" },
      { ...META, fields, username: "SomeoneElse" },
      { username: META.username, profileName: "Banana", lastImportTime: 1, fields },
    ]) {
      const p = buildPreview(RESPONSE, form, ctx, meta);
      expect(formRow(p, "huntingFortune"), JSON.stringify(meta)).toMatchObject({ defaultTicked: true, reason: null });
      expect(p.previousFields).toEqual({});
    }
  });
});

describe("applyPreview", () => {
  it("writes the ticked rows once and records what agrees with Hypixel", () => {
    const preview = buildPreview(RESPONSE, current(), ctx, null);
    const applied = applyPreview(preview, defaultTicks(preview), 1_796_600_000_000);
    expect(applied.formPatch).toEqual({ hunterFortune: 152, safariFortune: 24, ...IMPORTED_LEVELS });
    expect(applied.inventory).toEqual(countsRow(preview, "inventory").counts);
    expect(applied.inventory).not.toBe(countsRow(preview, "inventory").counts);
    expect(applied.ownedAttributes?.get("R54")).toBe(48);
    expect(applied.meta).toEqual({
      username: "E2E_Player",
      profileName: "Banana",
      lastImportTime: 1_796_600_000_000,
      profileId: "p-banana",
      gameMode: "ironman",
      // Profile type changed nothing (already Ironman): it agrees, so it's recorded. Kuudra wasn't ticked: not recorded.
      fields: { ironManView: true, hunterFortune: 152, safariFortune: 24, ...IMPORTED_LEVELS },
      breakdown: preview.breakdown,
    });
  });

  it("writes nothing for unticked rows", () => {
    const preview = buildPreview(RESPONSE, current(), ctx, null);
    const applied = applyPreview(preview, ["kuudraTier"]);
    expect(applied.formPatch).toEqual({ kuudraTier: "t5" });
    expect(applied).not.toHaveProperty("inventory");
    expect(applied).not.toHaveProperty("ownedAttributes");
    expect(applied.meta.fields).toEqual({ ironManView: true, kuudraTier: "t5" });
  });

  it("merges with the last import's values for the same player and profile; another profile starts fresh", () => {
    const previous = { hunterFortune: 140, kuudraTier: "t4" as const, crocodileLevel: 2 };
    const form = current({ hunterFortune: 145, kuudraTier: "t4", crocodileLevel: 2 });
    const same = buildPreview(RESPONSE, form, ctx, { ...META, fields: previous });
    // Hunting Fortune was edited (unticked), Kuudra is only a suggestion: both keep the last import's value.
    expect(defaultTicks(same)).toEqual(["safariFortune", "shardLevels", "ownedAttributes", "inventory"]);
    expect(applyPreview(same, defaultTicks(same)).meta.fields).toEqual({
      hunterFortune: 140,
      kuudraTier: "t4",
      ironManView: true,
      safariFortune: 24,
      ...IMPORTED_LEVELS,
    });

    const other = buildPreview(RESPONSE, form, ctx, { ...META, fields: previous, profileId: "p-apple" });
    expect(applyPreview(other, ["safariFortune"]).meta.fields).toEqual({ ironManView: true, safariFortune: 24 });
  });

  it("re-importing right after an apply changes nothing but the suggestion", () => {
    const first = buildPreview(RESPONSE, current(), ctx, null);
    const applied = applyPreview(first, defaultTicks(first));
    const after = current({ ...applied.formPatch }, { inventory: applied.inventory, ownedAttributes: applied.ownedAttributes });
    const again = buildPreview(RESPONSE, after, ctx, applied.meta);
    expect(again.rows.filter((r) => r.changed).map((r) => r.key)).toEqual(["kuudraTier"]);
    expect(provenance(after.form, applied.meta)).toMatchObject({ hunterFortune: "hypixel", crocodileLevel: "hypixel", kuudraTier: null });
  });
});

describe("provenance", () => {
  it("is hypixel when the form still has the imported value, edited when not, null when not imported", () => {
    const meta = { ...META, fields: { hunterFortune: 152, crocodileLevel: 4, ironManView: true, safariFortune: 0 } };
    const badges = provenance({ ...DEFAULT_FORM, hunterFortune: 152, crocodileLevel: 6 }, meta);
    expect(badges).toMatchObject({
      hunterFortune: "hypixel",
      crocodileLevel: "edited",
      ironManView: "hypixel",
      safariFortune: "hypixel",
      newtLevel: null,
      kuudraTier: null,
    });
    expect(Object.keys(badges)).toHaveLength(13);
    expect(Object.values(provenance(DEFAULT_FORM, null)).every((badge) => badge === null)).toBe(true);
    expect(Object.values(provenance(DEFAULT_FORM, { username: "a", profileName: "b", lastImportTime: 1 })).every((badge) => badge === null)).toBe(true);
  });
});
