import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";
import { formatUpdated, isExternalHref, renderDocBody, renderStandalonePage } from "./renderHtml";
import type { ContentDoc } from "./types";

const ALLOWED_TAGS = new Set(["h1", "h2", "h3", "p", "ul", "ol", "li", "strong", "em", "code", "kbd", "a", "blockquote"]);
const tagsOf = (html: string): string[] => [...html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)/g)].map((match) => match[1]);
const render = (body: string): string => renderDocBody(parseMarkdown(`# Page\n\n${body}`, "test.md"));

const SAMPLE = `# Fish & \\<Chips> "Guide"
<!-- updated: 2026-03-05 -->

Intro with **bold**, *em*, \`a < b && c\`, <kbd>Ctrl</kbd> + <kbd>K</kbd> and [the calculator](/?shard=C1&x="y").

## Targets & \\<limits> {#targets}

1. First
   - nested **one**
   - nested [two](#targets)
2. Second

### Inventory "spare" shards

> **Note:** a note with a list:
> - [Discord](/discord)
> - [mail](mailto:a@b.c)

See [Hypixel](https://hypixel.net/?a=1&b=<2>).
`;

describe("renderDocBody", () => {
  const doc = parseMarkdown(SAMPLE, "sample.md");
  const html = renderDocBody(doc);

  it("renders every block and inline", () => {
    expect(html).toBe(
      [
        '<h1>Fish &amp; &lt;Chips&gt; "Guide"</h1>',
        "<p>Updated 5 Mar 2026</p>",
        '<p>Intro with <strong>bold</strong>, <em>em</em>, <code>a &lt; b &amp;&amp; c</code>, <kbd>Ctrl</kbd> + <kbd>K</kbd> and <a href="/?shard=C1&amp;x=&quot;y&quot;">the calculator</a>.</p>',
        '<h2 id="targets">Targets &amp; &lt;limits&gt;</h2>',
        '<ol><li>First<ul><li>nested <strong>one</strong></li><li>nested <a href="#targets">two</a></li></ul></li><li>Second</li></ol>',
        '<h3 id="inventory-spare-shards">Inventory "spare" shards</h3>',
        '<blockquote><p><strong>Note:</strong> a note with a list:</p><ul><li><a href="/discord" target="_blank" rel="noopener noreferrer">Discord</a></li><li><a href="mailto:a@b.c">mail</a></li></ul></blockquote>',
        '<p>See <a href="https://hypixel.net/?a=1&amp;b=&lt;2&gt;" target="_blank" rel="noopener noreferrer">Hypixel</a>.</p>',
      ].join("\n"),
    );
  });

  it("uses only the allowed tags", () => {
    expect(new Set(tagsOf(html))).toEqual(ALLOWED_TAGS);
  });

  it("gives every h2 and h3 its id, in toc order", () => {
    expect([...html.matchAll(/<h[23] id="([^"]+)">/g)].map((match) => match[1])).toEqual(doc.toc.map((entry) => entry.id));
  });

  it("never lets text or an href open a tag or break out of an attribute", () => {
    const tricky: ContentDoc = {
      title: "<script>alert(1)</script>",
      blocks: [
        { t: "p", c: [{ t: "link", href: '/x" onclick="alert(1)', c: [{ t: "text", v: "<img src=x>" }] }] },
        { t: "h", level: 2, id: 'a"b', c: [{ t: "code", v: "</code><b>" }] },
      ],
      toc: [],
    };
    const out = renderDocBody(tricky);
    expect(tagsOf(out).every((tag) => ALLOWED_TAGS.has(tag))).toBe(true);
    expect(out).toContain('<a href="/x&quot; onclick=&quot;alert(1)">&lt;img src=x&gt;</a>');
    expect(out).toContain('<h2 id="a&quot;b"><code>&lt;/code&gt;&lt;b&gt;</code></h2>');
    expect(out).not.toMatch(/<script|<img|<b>/);
  });

  it("leaves out the Updated line when the doc has no date", () => {
    expect(render("Text")).toBe("<h1>Page</h1>\n<p>Text</p>");
  });

  it("renders internal links and anchors as written, external ones in a new tab", () => {
    expect(render("[a](/guide#inventory) [b](#top) [c](/) [d](http://optout.aboutads.info/#/)")).toBe(
      '<h1>Page</h1>\n<p><a href="/guide#inventory">a</a> <a href="#top">b</a> <a href="/">c</a> <a href="http://optout.aboutads.info/#/" target="_blank" rel="noopener noreferrer">d</a></p>',
    );
  });

  it("is deterministic", () => {
    expect(renderDocBody(parseMarkdown(SAMPLE, "sample.md"))).toBe(html);
  });
});

describe("renderStandalonePage", () => {
  const doc = parseMarkdown(SAMPLE, "sample.md");
  const page = renderStandalonePage(doc, { title: 'Privacy & "Policy" | SkyShards', description: 'Text with <tags> & "quotes".' });

  it("is a complete document with the page's title, description and noindex, nofollow", () => {
    expect(page.startsWith('<!DOCTYPE html>\n<html lang="en">')).toBe(true);
    expect(page.trimEnd().endsWith("</html>")).toBe(true);
    expect(page).toContain('<title>Privacy &amp; "Policy" | SkyShards</title>');
    expect(page).toContain('<meta name="description" content="Text with &lt;tags&gt; &amp; &quot;quotes&quot;." />');
    expect(page).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(page).toContain('<meta name="viewport" content="width=device-width, initial-scale=1.0" />');
    expect(page).not.toContain('rel="canonical"');
  });

  it("holds the doc body in <main>, with no script", () => {
    expect(page).toContain(`<main>\n${renderDocBody(doc)}\n    </main>`);
    expect(page).not.toMatch(/<script|<link rel="stylesheet"|@import|url\(/);
  });

  it("uses the site's palette and the prose size", () => {
    for (const value of ["#020617", "#cbd5e1", "#f1f5f9", "#d8b4fe", "max-width: 760px", "15px/1.75", "Inter", "text-decoration: underline"])
      expect(page).toContain(value);
  });

  it("adds a canonical link when given one", () => {
    const withCanonical = renderStandalonePage(doc, { title: "T", description: "D", canonical: "https://skyshards.com/privacy-policy?a=1&b=2" });
    expect(withCanonical).toContain('<link rel="canonical" href="https://skyshards.com/privacy-policy?a=1&amp;b=2" />');
  });

  it("is deterministic", () => {
    expect(renderStandalonePage(doc, { title: 'Privacy & "Policy" | SkyShards', description: 'Text with <tags> & "quotes".' })).toBe(page);
  });
});

describe("helpers", () => {
  it.each([
    ["2026-12-15", "15 Dec 2026"],
    ["2027-01-01", "1 Jan 2027"],
    ["2026-09-30", "30 Sep 2026"],
  ])("formatUpdated(%s) = %s", (date, text) => {
    expect(formatUpdated(date)).toBe(text);
  });

  it.each([
    ["https://discord.gg/x", true],
    ["http://optout.aboutads.info/#/", true],
    ["mailto:a@b.c", true],
    ["/discord", true],
    ["/discord-bot", false],
    ["/guide", false],
    ["#start", false],
    ["/", false],
  ])("isExternalHref(%s) = %s", (href, external) => {
    expect(isExternalHref(href)).toBe(external);
  });
});
