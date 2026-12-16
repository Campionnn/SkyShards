import { describe, expect, it } from "vitest";
import {
  adoptedToast,
  noDiscordCardText,
  plural,
  SHARE_OPTION_TEXT,
  SHARE_TEXT,
  SHARED_NOTES,
  sharedInventoryMeta,
  sharedMetaText,
  sharedReasonDetail,
  takeCustomText,
} from "./shareText";

// The words of research/share/mockup/NOTES.md "The full list" (typographic apostrophes, as the mockup renders them).

describe("share words", () => {
  it("counts like the site", () => {
    expect(plural(1, "type")).toBe("1 type");
    expect(plural(240, "type")).toBe("240 types");
    expect(plural(1_234, "pinned recipe")).toBe("1,234 pinned recipes");
  });

  it("names the popover's options with their counts", () => {
    expect(SHARE_OPTION_TEXT.customRates.label(12)).toBe("Include my custom rates (12)");
    expect(SHARE_OPTION_TEXT.customPrices.label(3)).toBe("Include my custom prices (3)");
    // No inventory option: links never carry one (owner, 2026-12-16); the popover says so instead.
    expect(SHARE_OPTION_TEXT).not.toHaveProperty("inventory");
    expect(SHARE_TEXT.inventoryNote).toBe("Links never include your inventory: it opens without it.");
    expect(noDiscordCardText(1928)).toBe("Discord won’t show a card for this link: it is 1,928 characters long and a short one couldn’t be made.");
  });

  it("writes the banner's line, notes and tick", () => {
    expect(sharedMetaText("1x Tiamat", "ironman", "shared 16 Dec 2026")).toBe("1x Tiamat · Ironman · shared 16 Dec 2026");
    expect(sharedMetaText("1x Leviathan", "normal", "shared 16 Dec 2026")).toBe("1x Leviathan · Normal · shared 16 Dec 2026");
    expect(SHARED_NOTES.droppedNamed("64x Python")).toBe("64x Python no longer exists and was left out.");
    expect(SHARED_NOTES.droppedCount(1)).toBe("1 shard in this link no longer exists and was left out.");
    expect(SHARED_NOTES.droppedCount(3)).toBe("3 shards in this link no longer exist and were left out.");
    expect(SHARED_NOTES.droppedNewer(1)).toBe("1 shard in this link is newer than this version of SkyShards: reload to see it.");
    expect(SHARED_NOTES.droppedNewer(2)).toBe("2 shards in this link are newer than this version of SkyShards: reload to see them.");
    expect(SHARED_NOTES.droppedPins(1)).toBe("1 pinned recipe no longer works and was left out.");
    expect(SHARED_NOTES.droppedPins(2)).toBe("2 pinned recipes no longer work and were left out.");
    expect(SHARED_NOTES.customRates(12)).toBe("Uses their custom rates (12).");
    expect(SHARED_NOTES.customPrices(3)).toBe("Uses their custom prices (3).");
    expect(SHARED_NOTES.inventory(240)).toBe("Uses their inventory (240 types) for this view only: it never replaces yours.");
    expect(takeCustomText("rates", 12, 4)).toBe("Also take their 12 custom rates (replaces your 4)");
    expect(takeCustomText("prices", 3, 0)).toBe("Also take their 3 custom prices");
    expect(sharedInventoryMeta(240, 120)).toBe("Theirs · 240 types · 120 attributes");
    expect(sharedInventoryMeta(1, 0)).toBe("Theirs · 1 type");
  });

  it("writes the toast after Use in my calculator", () => {
    expect(adoptedToast(2, null)).toEqual({
      title: "Now using the shared calculation",
      description: "It replaced your targets, settings and 2 pinned recipes.",
    });
    expect(adoptedToast(1, null).description).toBe("It replaced your targets, settings and 1 pinned recipe.");
    expect(adoptedToast(0, null).description).toBe("It replaced your targets and settings.");
    expect(adoptedToast(0, { kind: "rates", replaced: 0 }).description).toBe("It replaced your targets and settings.");
    expect(adoptedToast(2, { kind: "rates", replaced: 4 }).description).toBe("It replaced your targets, settings, 2 pinned recipes and 4 custom rates.");
    expect(adoptedToast(0, { kind: "prices", replaced: 1 }).description).toBe("It replaced your targets, settings and 1 custom price.");
  });

  it("says the decoder's reason in words", () => {
    expect(sharedReasonDetail("malformed")).toBe("Share link: incomplete");
    expect(sharedReasonDetail("too-long")).toBe("Share link: too long");
    expect(sharedReasonDetail("bounds")).toBe("Share link: out of range");
    expect(sharedReasonDetail("empty")).toBe("Share link: empty");
    expect(sharedReasonDetail("newer")).toBe("Share link: newer version");
    expect(sharedReasonDetail("not-found")).toBe("Share link: not found");
  });
});
