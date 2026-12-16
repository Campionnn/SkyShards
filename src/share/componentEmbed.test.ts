// from SkyShards-Greenhouse src/wiki/componentEmbed.test.ts @ 8b0535c140baa25b0b33c57807426e254008a6a8: the "component embed
// rules" suite (its independent Discord check is `expectDiscordValid` in testUtils.ts). The wiki / route / static-page suites
// test Greenhouse's own cards; the SkyShards cards are tested in embed.test.ts.
import { describe, expect, it } from "vitest";
import {
  EMBED_ACCENT,
  buttons,
  componentEmbedScriptFor,
  container,
  countComponents,
  escapeMarkdown,
  linkButton,
  section,
  serializeComponentEmbed,
  text,
  thumbnail,
  truncatedList,
  utf8Bytes,
  validateComponentEmbed,
} from "./componentEmbed";
import { expectDiscordValid } from "./testUtils";

describe("component embed rules", () => {
  it("rejects what Discord rejects", () => {
    const ok = container([text("## Hi"), buttons([linkButton("Open", "https://example.com/")])]);
    expect(validateComponentEmbed({ component: ok })).toEqual([]);
    expect(countComponents(ok)).toBe(4);
    expectDiscordValid(ok, "ok");

    const nested = { component: { type: 17, components: [{ type: 17, components: [] }] } };
    expect(validateComponentEmbed(nested).join()).toMatch(/not allowed/);
    expect(validateComponentEmbed({ component: ok, extra: 1 })).not.toEqual([]);
    expect(validateComponentEmbed({ component: { type: 10, content: "x" } })).not.toEqual([]);

    const primary = container([buttons([{ ...linkButton("Go", "https://example.com/"), style: 1 } as never])]);
    expect(validateComponentEmbed({ component: primary }).join()).toMatch(/style 5/);
    const customId = container([buttons([{ ...linkButton("Go", "https://example.com/"), custom_id: "x" } as never])]);
    expect(validateComponentEmbed({ component: customId }).join()).toMatch(/custom_id/);

    const tooMany = container(Array.from({ length: 40 }, (_, i) => text(`line ${i}`)));
    expect(validateComponentEmbed({ component: tooMany }).join()).toMatch(/41 components/);

    const huge = container([text("x".repeat(2000)), text("<".repeat(200))]);
    expect(validateComponentEmbed({ component: huge }).join()).toMatch(/bytes/);
    expect(componentEmbedScriptFor(huge)).toBeNull();
  });

  it("checks a section's thumbnail and counts it", () => {
    const withIcon = container([section(["## Tiamat", "-# Legendary"], thumbnail("https://skyshards.com/shardIcons/L6.png"))]);
    expect(validateComponentEmbed({ component: withIcon })).toEqual([]);
    expect(countComponents(withIcon)).toBe(5);
    const badIcon = container([section("## Tiamat", thumbnail("/shardIcons/L6.png"))]);
    expect(validateComponentEmbed({ component: badIcon }).join()).toMatch(/http/);
  });

  it("uses the SkyShards accent", () => {
    expect(EMBED_ACCENT).toBe(0x8b5cf6);
    expect(container([text("x")]).accent_color).toBe(0x8b5cf6);
  });

  it("counts the script escapes at full length", () => {
    const json = serializeComponentEmbed(container([text("a<b>&c")]));
    expect(json).toContain("a\\u003cb\\u003e\\u0026c");
    expect(utf8Bytes(json)).toBe(json.length);
    expect(componentEmbedScriptFor(container([text("a<b>&c")]))).toMatch(/^<script id="discord:component-embed" type="application\/json">\{/);
  });

  it("escapes markdown in names and truncates lists", () => {
    expect(escapeMarkdown("All-in Aloe")).toBe("All-in Aloe");
    expect(escapeMarkdown("*bold* [x](y)")).toBe("\\*bold\\* \\[x\\](y)");
    expect(escapeMarkdown("# big")).toBe("\\# big");
    expect(truncatedList(["a", "b", "c"], 2)).toBe("a, b, c");
    expect(truncatedList(["a", "b", "c", "d"], 2)).toBe("a, b + 2 more");
  });
});
