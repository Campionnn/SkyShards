import { describe, expect, it } from "vitest";
import { encodeShare, SHARE_MAX_CODE_LENGTH } from "./codec";
import { isShareCode, isShareId } from "./paths";

describe("share path shapes", () => {
  it("tells codes and ids by their shape", () => {
    const code = encodeShare({
      v: 1,
      kind: "calc",
      targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
      profile: "ironman",
      instantBuyPrices: false,
      settings: {},
      pins: [],
      dataVersion: "40a6d1",
      sharedAt: 29_000_000,
    });
    expect(isShareCode(code)).toBe(true);
    expect(isShareCode(`1${"A".repeat(SHARE_MAX_CODE_LENGTH - 1)}`)).toBe(true);
    for (const junk of ["", "1a=b", "1a b", "1a/b", `1${"A".repeat(SHARE_MAX_CODE_LENGTH)}`, 42, null]) expect(isShareCode(junk), String(junk)).toBe(false);
    expect(isShareId("k3Xq9TfA2b")).toBe(true);
    for (const junk of ["k3Xq9TfA2", "k3Xq9TfA2bb", "k3Xq9-fA2b", "../../x.js", 1234567890]) expect(isShareId(junk), String(junk)).toBe(false);
  });
});
