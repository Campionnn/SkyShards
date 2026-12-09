import { describe, expect, it } from "vitest";
import { DEFAULT_FORM } from "../../context/initialForm";
import type { Shard } from "../../types/types";
import { addTarget, attributeClickTargets, changeTarget, formWithTargets, replaceTargets, targetsOfForm, type Target } from "./targets";

const shard = (id: string, name: string): Shard => ({ id, name, family: "", type: "", rarity: "legendary", fuse_amount: 2, internal_id: id, rate: 1 }) as Shard;
const BY_ID = new Map([shard("L6", "Tiamat"), shard("E13", "Lunar Moth"), shard("L23", "Shinyfish"), shard("L4", "Chameleon")].map((s) => [s.id, s]));
const idOfName = (name: string) => [...BY_ID.values()].find((s) => s.name === name)?.id;

const T = (shard: string, quantity = 1): Target => ({ shard, quantity });

describe("formWithTargets", () => {
  it("projects one target onto shard + quantity, and keeps the form when nothing changes", () => {
    const form = formWithTargets(DEFAULT_FORM, [T("L6", 24)], BY_ID);
    expect(form).toMatchObject({ shard: "Tiamat", quantity: 24, materialsOnly: false, selectedShardKeys: [], shardQuantities: [] });
    expect(formWithTargets(form, [T("L6", 24)], BY_ID)).toBe(form);
  });

  it("projects 2+ targets onto Multi-Shard's fields (what older builds load)", () => {
    const form = formWithTargets(DEFAULT_FORM, [T("L6", 24), T("E13", 8)], BY_ID);
    expect(form).toMatchObject({
      shard: "",
      materialsOnly: true,
      selectedShardKeys: ["L6", "E13"],
      shardQuantities: [
        { shard: { id: "L6" }, quantity: 24 },
        { shard: { id: "E13" }, quantity: 8 },
      ],
    });
    expect(formWithTargets(form, [T("L6", 24), T("E13", 8)], BY_ID)).toBe(form);
    expect(formWithTargets(form, [T("L6", 24), T("E13", 9)], BY_ID)).not.toBe(form);
  });

  it("clears the target for an empty list and skips shards that aren't loaded", () => {
    const one = formWithTargets(DEFAULT_FORM, [T("L6", 3)], BY_ID);
    expect(formWithTargets(one, [], BY_ID)).toMatchObject({ shard: "", materialsOnly: false });
    expect(formWithTargets(DEFAULT_FORM, [T("ZZ1", 3)], BY_ID)).toBe(DEFAULT_FORM);
  });

  it("round-trips through targetsOfForm", () => {
    for (const list of [[T("L6", 24)], [T("L6", 24), T("E13", 8), T("L23", 5)], []]) {
      expect(targetsOfForm(formWithTargets(DEFAULT_FORM, list, BY_ID), idOfName)).toEqual(list);
    }
  });
});

describe("target list rules (decision 18)", () => {
  it("adds a new shard at the end and updates a listed one in place", () => {
    expect(addTarget([T("L6", 24)], T("E13", 8))).toEqual({ next: [T("L6", 24), T("E13", 8)], replaced: null });
    expect(addTarget([T("L6", 24), T("E13", 8)], T("L6", 3))).toEqual({ next: [T("L6", 3), T("E13", 8)], replaced: null });
  });

  it("keeps Chameleon single-target only", () => {
    expect(addTarget([T("L6"), T("E13")], T("L4", 2))).toEqual({ next: [T("L4", 2)], replaced: [T("L6"), T("E13")] });
    expect(addTarget([T("L4")], T("L6", 5))).toEqual({ next: [T("L6", 5)], replaced: [T("L4")] });
    expect(addTarget([], T("L4"))).toEqual({ next: [T("L4")], replaced: null });
    expect(replaceTargets([], [T("L6"), T("L4")]).next).toEqual([T("L6")]);
    expect(changeTarget([T("L6"), T("E13")], "E13", T("L4"))).toEqual({ next: [T("L4")], replaced: [T("L6"), T("E13")] });
  });

  it("replaces for links, the sheet and optimizer steps, with an Undo only when a different list goes", () => {
    expect(replaceTargets([T("L6"), T("E13")], [T("L23", 5)])).toEqual({ next: [T("L23", 5)], replaced: [T("L6"), T("E13")] });
    expect(replaceTargets([], [T("L23", 5)]).replaced).toBeNull();
    expect(replaceTargets([T("L23", 5)], [T("L23", 5)]).replaced).toBeNull();
    expect(replaceTargets([], [T("L6", 0), T("L6", 9), T("E13", 250000)]).next).toEqual([T("L6", 1), T("E13", 100000)]);
  });

  it("an attribute click replaces a one-row list and adds to a 2+ list (F76)", () => {
    expect(attributeClickTargets([T("L6", 24)], T("E13", 8))).toEqual({ next: [T("E13", 8)], replaced: [T("L6", 24)] });
    expect(attributeClickTargets([], T("E13", 8))).toEqual({ next: [T("E13", 8)], replaced: null });
    expect(attributeClickTargets([T("L6"), T("L23")], T("E13", 8))).toEqual({ next: [T("L6"), T("L23"), T("E13", 8)], replaced: null });
  });

  it("changes a row in place, dropping a duplicate of the new shard", () => {
    expect(changeTarget([T("L6", 24), T("E13", 8)], "L6", T("L23", 5))).toEqual({ next: [T("L23", 5), T("E13", 8)], replaced: null });
    expect(changeTarget([T("L6", 24), T("E13", 8)], "L6", T("E13", 5))).toEqual({ next: [T("E13", 5)], replaced: null });
  });
});
