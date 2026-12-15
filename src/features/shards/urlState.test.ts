import { describe, expect, it } from "vitest";
import { withSearchParams } from "../links/shardLinks";
import { readUrlFilters, shardParamOf, urlChanges } from "./urlState";

describe("the Shards URL", () => {
  it("reads ?q=&rarity=&type= (any case; junk = all)", () => {
    expect(readUrlFilters("?q=verdant&rarity=Common&type=direct")).toEqual({ q: "verdant", rarity: "common", type: "direct" });
    expect(readUrlFilters("?rarity=mythic&type=x")).toEqual({ q: "", rarity: "all", type: "all" });
    expect(readUrlFilters("")).toEqual({ q: "", rarity: "all", type: "all" });
  });
  it("writes them back normalised; blank and 'all' drop their parameter, others stay", () => {
    expect(withSearchParams("?q=verdant&rarity=Common&type=direct", urlChanges(readUrlFilters("?q=verdant&rarity=Common&type=direct")))).toBe(
      "?q=verdant&rarity=common&type=direct",
    );
    expect(withSearchParams("?shard=L6&q=x", urlChanges({ q: "  ", rarity: "all", type: "fuse" }))).toBe("?shard=L6&type=fuse");
    expect(urlChanges({ q: "health potion", rarity: "epic", type: "all" })).toEqual({ q: "health potion", rarity: "epic", type: null });
  });
  it("?shard= trimmed, null when blank", () => {
    expect(shardParamOf("?shard=%20glacite-walker%20")).toBe("glacite-walker");
    expect(shardParamOf("?shard=")).toBeNull();
    expect(shardParamOf("?q=x")).toBeNull();
  });
});
