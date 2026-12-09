import { describe, expect, it } from "vitest";
import { toolLayoutModeOf } from "./toolLayoutMode";

describe("toolLayoutModeOf", () => {
  it("stacks below 48 rem, two columns below 69 rem, three from there", () => {
    expect(toolLayoutModeOf(366)).toBe("stack");
    expect(toolLayoutModeOf(767)).toBe("stack");
    expect(toolLayoutModeOf(768)).toBe("two");
    expect(toolLayoutModeOf(816)).toBe("two"); // 1280 with ads
    expect(toolLayoutModeOf(976)).toBe("two"); // 1440 with ads
    expect(toolLayoutModeOf(1103)).toBe("two");
    expect(toolLayoutModeOf(1104)).toBe("three");
    expect(toolLayoutModeOf(1456)).toBe("three"); // 1920 with ads
  });

  it("scales with the root font size", () => {
    expect(toolLayoutModeOf(900, 20)).toBe("stack");
    expect(toolLayoutModeOf(1104, 20)).toBe("two");
  });
});
