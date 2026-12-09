import { describe, expect, it } from "vitest";
import { rovingKeyAction, rovingStop, type RovingTree } from "./rovingFocus";

// Tiamat ← (Caiman ← (Alligator, Ghost), Lunar Moth); Caiman open, Lunar Moth closed (its children hidden).
const PARENT: Record<string, string | null> = { tiamat: null, caiman: "tiamat", alligator: "caiman", ghost: "caiman", moth: "tiamat" };
const tree = (expanded: string[]): RovingTree => ({
  ids: ["tiamat", "caiman", "alligator", "ghost", "moth"],
  isExpandable: (id) => id === "tiamat" || id === "caiman" || id === "moth",
  isExpanded: (id) => expanded.includes(id),
  parentOf: (id) => PARENT[id] ?? null,
});
const open = tree(["tiamat", "caiman"]);

describe("rovingKeyAction", () => {
  it("moves up and down without wrapping", () => {
    expect(rovingKeyAction("ArrowDown", open, "tiamat")).toEqual({ kind: "focus", id: "caiman" });
    expect(rovingKeyAction("ArrowUp", open, "caiman")).toEqual({ kind: "focus", id: "tiamat" });
    expect(rovingKeyAction("ArrowDown", open, "moth")).toBeNull();
    expect(rovingKeyAction("ArrowUp", open, "tiamat")).toBeNull();
  });

  it("jumps with Home and End", () => {
    expect(rovingKeyAction("Home", open, "ghost")).toEqual({ kind: "focus", id: "tiamat" });
    expect(rovingKeyAction("End", open, "caiman")).toEqual({ kind: "focus", id: "moth" });
    expect(rovingKeyAction("Home", open, "tiamat")).toBeNull();
  });

  it("→ expands a closed item, then goes to its first child; nothing on a leaf", () => {
    expect(rovingKeyAction("ArrowRight", open, "moth")).toEqual({ kind: "expand", id: "moth" });
    expect(rovingKeyAction("ArrowRight", open, "caiman")).toEqual({ kind: "focus", id: "alligator" });
    expect(rovingKeyAction("ArrowRight", open, "ghost")).toBeNull();
  });

  it("← collapses an open item, else goes to the parent", () => {
    expect(rovingKeyAction("ArrowLeft", open, "caiman")).toEqual({ kind: "collapse", id: "caiman" });
    expect(rovingKeyAction("ArrowLeft", open, "ghost")).toEqual({ kind: "focus", id: "caiman" });
    expect(rovingKeyAction("ArrowLeft", open, "moth")).toEqual({ kind: "focus", id: "tiamat" });
    expect(rovingKeyAction("ArrowLeft", tree([]), "tiamat")).toBeNull();
  });

  it("Enter activates, Space and Escape are reported, other keys are not the list's", () => {
    expect(rovingKeyAction("Enter", open, "ghost")).toEqual({ kind: "activate", id: "ghost" });
    expect(rovingKeyAction(" ", open, "ghost")).toEqual({ kind: "space", id: "ghost" });
    expect(rovingKeyAction("Escape", open, "ghost")).toEqual({ kind: "escape", id: "ghost" });
    expect(rovingKeyAction("a", open, "ghost")).toBeNull();
    expect(rovingKeyAction("ArrowDown", open, "missing")).toBeNull();
  });

  it("works as a flat list (no hierarchy callbacks)", () => {
    const flat: RovingTree = { ids: ["1", "2", "3"] };
    expect(rovingKeyAction("ArrowDown", flat, "1")).toEqual({ kind: "focus", id: "2" });
    expect(rovingKeyAction("ArrowRight", flat, "1")).toBeNull();
    expect(rovingKeyAction("ArrowLeft", flat, "2")).toBeNull();
  });
});

describe("rovingStop", () => {
  it("keeps the active item while it is visible, else the first", () => {
    expect(rovingStop(["a", "b"], "b")).toBe("b");
    expect(rovingStop(["a", "b"], "gone")).toBe("a");
    expect(rovingStop(["a", "b"], null)).toBe("a");
    expect(rovingStop([], "a")).toBeNull();
  });
});
