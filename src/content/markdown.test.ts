import { readFileSync, existsSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, plainText, slugify } from "./markdown";
import type { Block, ContentDoc, Inline } from "./types";

const doc = (body: string): ContentDoc => parseMarkdown(`# Page\n\n${body}`, "test.md");
const blocks = (body: string): Block[] => doc(body).blocks;
const inline = (src: string): Inline[] => parseInline(src, "test.md");
/** The error a source throws: "test.md:<line>: <message>". */
const errorOf = (source: string): string => {
  try {
    parseMarkdown(source, "test.md");
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected a parse error");
};
const text = (v: string): Inline => ({ t: "text", v });

describe("title and comments", () => {
  it("reads the # Title, the updated date and drops other comments", () => {
    const parsed = parseMarkdown("\n<!-- writer: check the intro -->\n# The *Guide*\n<!-- updated: 2026-12-15 -->\n\nHello.\n", "test.md");
    expect(parsed).toEqual({ title: "The Guide", updated: "2026-12-15", blocks: [{ t: "p", c: [text("Hello.")] }], toc: [] });
  });

  it("omits updated when there is no comment, and keeps CRLF files and a BOM working", () => {
    expect(parseMarkdown("\uFEFF# Page\r\n\r\nA\r\nB\r\n")).toEqual({ title: "Page", blocks: [{ t: "p", c: [text("A B")] }], toc: [] });
  });

  it("ignores multi-line comments, keeping later line numbers right", () => {
    expect(blocks("<!--\nnote\nnote\n-->\nText")).toEqual([{ t: "p", c: [text("Text")] }]);
    expect(errorOf("# Page\n<!--\na\nb\n-->\n\nA `b")).toBe("test.md:7: unclosed `: escape a literal ` as \\`");
  });

  it("drops a comment inside a line, but not an escaped one", () => {
    expect(blocks("A <!-- x --> B")).toEqual([{ t: "p", c: [text("A  B")] }]);
    expect(blocks("A \\<!-- x --> B")).toEqual([{ t: "p", c: [text("A <!-- x --> B")] }]);
  });

  it.each([
    ["# Page\n<!-- updated: 2026-13-01 -->", 'test.md:2: <!-- updated: --> needs a date written YYYY-MM-DD, not "2026-13-01"'],
    ["# Page\n<!-- updated: 2026-02-30 -->", 'test.md:2: <!-- updated: --> needs a date written YYYY-MM-DD, not "2026-02-30"'],
    ["# Page\n<!-- updated: 15 Dec 2026 -->", 'test.md:2: <!-- updated: --> needs a date written YYYY-MM-DD, not "15 Dec 2026"'],
    ["# Page\n<!-- updated 2026-12-1 -->", 'test.md:2: <!-- updated: --> needs a date written YYYY-MM-DD, not "2026-12-1"'],
    ["# Page\n<!-- updated: 2026-12-15 -->\n\n<!-- updated: 2026-12-16 -->", "test.md:4: a second <!-- updated: --> comment"],
    ["# Page\n\nText\n<!-- never closed", "test.md:4: unclosed <!-- comment"],
    ["", "test.md:1: empty page: start it with a # Title line"],
    ["<!-- only a note -->\n\n", "test.md:1: empty page: start it with a # Title line"],
    ["Intro\n# Page", "test.md:1: the page must start with its # Title line"],
    ["## Section", "test.md:1: the page must start with its # Title line"],
    ["# Page\n\n## A\n\n# Again", "test.md:5: only one # Title per page: use ## for sections"],
    ["# Page {#page}", "test.md:1: the # Title takes no {#id}"],
    ["#Page", "test.md:1: put a space after the # of a heading"],
  ])("rejects %j", (source, message) => {
    expect(errorOf(source)).toBe(message);
  });

  it("keeps an authoring note that merely starts with the word updated", () => {
    expect(parseMarkdown("# Page\n<!-- Updated the intro, check later -->").updated).toBeUndefined();
  });
});

describe("headings", () => {
  it("takes explicit ids, slugs the rest and lists every h2/h3 in the toc", () => {
    const parsed = doc("## Value of *spare* shards\n\n### Use `inv` & <kbd>Ctrl</kbd> {#inv-keys}\n\n## Ünïcode: 2 targets!\n");
    expect(parsed.blocks).toEqual([
      { t: "h", level: 2, id: "value-of-spare-shards", c: [text("Value of "), { t: "em", c: [text("spare")] }, text(" shards")] },
      { t: "h", level: 3, id: "inv-keys", c: [text("Use "), { t: "code", v: "inv" }, text(" & "), { t: "kbd", v: "Ctrl" }] },
      { t: "h", level: 2, id: "n-code-2-targets", c: [text("Ünïcode: 2 targets!")] },
    ]);
    expect(parsed.toc).toEqual([
      { id: "value-of-spare-shards", level: 2, text: "Value of spare shards" },
      { id: "inv-keys", level: 3, text: "Use inv & Ctrl" },
      { id: "n-code-2-targets", level: 2, text: "Ünïcode: 2 targets!" },
    ]);
  });

  it("slugify joins [a-z0-9] runs with single hyphens", () => {
    expect(slugify("  Fusion -- Tree (beta)  ")).toBe("fusion-tree-beta");
    expect(slugify("Kuudra T5")).toBe("kuudra-t5");
    expect(slugify("!!!")).toBe("");
  });

  it("ends a paragraph at a heading", () => {
    expect(blocks("Text\n## Next")).toEqual([
      { t: "p", c: [text("Text")] },
      { t: "h", level: 2, id: "next", c: [text("Next")] },
    ]);
  });

  it.each([
    ["## A\n\n## A", 'test.md:5: duplicate heading id "a" (first used on line 3): add a different {#id}'],
    ["## A {#x}\n\n### B {#x}", 'test.md:5: duplicate heading id "x" (first used on line 3): add a different {#id}'],
    ["## Some thing\n\n## Some-thing", 'test.md:5: duplicate heading id "some-thing" (first used on line 3): add a different {#id}'],
    ["#### Deep", "test.md:3: only #, ## and ### headings are supported, not ####"],
    ["##Tight", "test.md:3: put a space after the # of a heading"],
    ["##", "test.md:3: empty heading"],
    ["## {#only-id}", "test.md:3: empty heading"],
    ["## Bad {#Bad_Id}", "test.md:3: heading id {#Bad_Id} must be lowercase letters and digits joined by single hyphens"],
    ["## !!!", 'test.md:3: heading "!!!" has no letters or digits to make an id from: add {#id}'],
    ["### Orphan", "test.md:3: a ### heading needs a ## heading above it"],
  ])("rejects %j", (body, message) => {
    expect(errorOf(`# Page\n\n${body}`)).toBe(message);
  });
});

describe("paragraphs", () => {
  it("joins consecutive lines with one space and splits on blank lines", () => {
    expect(blocks("One\n  two  \nthree\n\n\nFour")).toEqual([
      { t: "p", c: [text("One two three")] },
      { t: "p", c: [text("Four")] },
    ]);
  });

  it("keeps a line indented 4+ spaces inside a paragraph as text", () => {
    expect(blocks("One\n    - two")).toEqual([{ t: "p", c: [text("One - two")] }]);
  });
});

describe("lists", () => {
  it("parses - and * bullets and numbered lists", () => {
    expect(blocks("- a\n* b\n\n1. one\n2. two\n3. three")).toEqual([
      { t: "ul", items: [{ c: [text("a")] }, { c: [text("b")] }] },
      { t: "ol", items: [{ c: [text("one")] }, { c: [text("two")] }, { c: [text("three")] }] },
    ]);
  });

  it("nests one level by 2–4 spaces of indentation", () => {
    expect(blocks("- a\n  - a1\n    - a2\n- b\n   1. b1\n   2. b2\n- c")).toEqual([
      {
        t: "ul",
        items: [
          { c: [text("a")], sub: { t: "ul", items: [{ c: [text("a1")] }, { c: [text("a2")] }] } },
          { c: [text("b")], sub: { t: "ol", items: [{ c: [text("b1")] }, { c: [text("b2")] }] } },
          { c: [text("c")] },
        ],
      },
    ]);
  });

  it("joins indented (and lazy) continuation lines to the last item", () => {
    expect(blocks("- first\n  line two\n- second\n  - nested\n    more nested\nlazy line")).toEqual([
      {
        t: "ul",
        items: [{ c: [text("first line two")] }, { c: [text("second")], sub: { t: "ul", items: [{ c: [text("nested more nested lazy line")] }] } }],
      },
    ]);
  });

  it("continues a list across blank lines between items", () => {
    expect(blocks("- a\n\n- b\n\n  - b1\n\n\n- c")).toEqual([
      { t: "ul", items: [{ c: [text("a")] }, { c: [text("b")], sub: { t: "ul", items: [{ c: [text("b1")] }] } }, { c: [text("c")] }] },
    ]);
  });

  it("ends a list at a paragraph, a heading, a note or the other kind of list", () => {
    expect(blocks("- a\n\nText\n\n- b\n## H\n- c\n> note\n- d\n1. e").map((block) => block.t)).toEqual(["ul", "p", "ul", "h", "ul", "note", "ul", "ol"]);
  });

  it("lets a list interrupt a paragraph", () => {
    expect(blocks("Intro:\n- a\n- b")).toEqual([
      { t: "p", c: [text("Intro:")] },
      { t: "ul", items: [{ c: [text("a")] }, { c: [text("b")] }] },
    ]);
  });

  it("parses inline markup in items", () => {
    expect(blocks("- **Bold** and [a link](/guide#start)")).toEqual([
      { t: "ul", items: [{ c: [{ t: "strong", c: [text("Bold")] }, text(" and "), { t: "link", href: "/guide#start", c: [text("a link")] }] }] },
    ]);
  });

  it.each([
    ["- a\n      - too deep", "test.md:4: lists nest one level deep: indent a nested item by 2 to 4 spaces"],
    ["- a\n  - x\n  1. y", "test.md:5: a list item holds one nested list: don't mix - and 1. items under it"],
    ["- a\n\n  second paragraph", "test.md:5: a list item holds one paragraph: remove the blank line above, or the indentation"],
    ["-", "test.md:3: empty list item"],
    ["- a\n  *", "test.md:4: empty list item"],
    ["2. two", "test.md:3: a numbered list starts at 1 (the numbers are not kept)"],
    ["- a\n  3. three", "test.md:4: a numbered list starts at 1 (the numbers are not kept)"],
    ["  - stray", "test.md:3: this list item is indented but there is no list above it"],
    ["+ plus", "test.md:3: bullet lists use - or *, not +"],
    ["- a\n  ## H", "test.md:4: headings and notes cannot sit inside a list item"],
    ["- a\n  > note", "test.md:4: headings and notes cannot sit inside a list item"],
  ])("rejects %j", (body, message) => {
    expect(errorOf(`# Page\n\n${body}`)).toBe(message);
  });
});

describe("notes", () => {
  it("parses > lines into a note holding paragraphs and lists", () => {
    expect(blocks("> **Tip:** read\n> this.\n>\n> - one\n>   - nested\n>- two\n\nAfter")).toEqual([
      {
        t: "note",
        c: [
          { t: "p", c: [{ t: "strong", c: [text("Tip:")] }, text(" read this.")] },
          { t: "ul", items: [{ c: [text("one")], sub: { t: "ul", items: [{ c: [text("nested")] }] } }, { c: [text("two")] }] },
        ],
      },
      { t: "p", c: [text("After")] },
    ]);
  });

  it("splits notes on a blank line and ends a paragraph at a note", () => {
    expect(blocks("Text\n> a\n\n> b").map((block) => block.t)).toEqual(["p", "note", "note"]);
  });

  it.each([
    ["> ## Heading", "test.md:3: headings are not allowed inside a > note"],
    ["> > nested", "test.md:3: notes cannot be nested (>>)"],
    [">\n>", "test.md:3: empty note"],
    ["> a\nlazy", "test.md:4: every line of a note starts with > (or leave a blank line after the note)"],
    ["> a\n>\n> `open", "test.md:5: unclosed `: escape a literal ` as \\`"],
  ])("rejects %j", (body, message) => {
    expect(errorOf(`# Page\n\n${body}`)).toBe(message);
  });
});

describe("inline", () => {
  it("parses strong, em, code, kbd and links", () => {
    expect(inline("**a** *b* _c_ `d` <kbd>Ctrl</kbd> [e](/x)")).toEqual([
      { t: "strong", c: [text("a")] },
      text(" "),
      { t: "em", c: [text("b")] },
      text(" "),
      { t: "em", c: [text("c")] },
      text(" "),
      { t: "code", v: "d" },
      text(" "),
      { t: "kbd", v: "Ctrl" },
      text(" "),
      { t: "link", href: "/x", c: [text("e")] },
    ]);
  });

  it("nests emphasis", () => {
    expect(inline("**bold *and em* bold**")).toEqual([{ t: "strong", c: [text("bold "), { t: "em", c: [text("and em")] }, text(" bold")] }]);
    expect(inline("*em **and bold***")).toEqual([{ t: "em", c: [text("em "), { t: "strong", c: [text("and bold")] }] }]);
    expect(inline("***both***")).toEqual([{ t: "strong", c: [{ t: "em", c: [text("both")] }] }]);
    expect(inline("_em **bold**_")).toEqual([{ t: "em", c: [text("em "), { t: "strong", c: [text("bold")] }] }]);
  });

  it("keeps _ inside words as text", () => {
    expect(inline("snake_case and fusion_data_v2 stay")).toEqual([text("snake_case and fusion_data_v2 stay")]);
    expect(inline("_snake_case_")).toEqual([{ t: "em", c: [text("snake_case")] }]);
  });

  it("keeps a * or _ surrounded by spaces as text", () => {
    expect(inline("2 * 3 = 6 and a _ b")).toEqual([text("2 * 3 = 6 and a _ b")]);
  });

  it("lets link text hold strong, em and code", () => {
    expect(inline("[**Bold** *em* `code`](https://example.com/a?b=1&c=2)")).toEqual([
      {
        t: "link",
        href: "https://example.com/a?b=1&c=2",
        c: [{ t: "strong", c: [text("Bold")] }, text(" "), { t: "em", c: [text("em")] }, text(" "), { t: "code", v: "code" }],
      },
    ]);
  });

  it.each([
    "/",
    "/guide",
    "/guide#inventory",
    "#start",
    "https://discord.gg/x",
    "http://optout.aboutads.info/#/",
    "http://optout.networkadvertising.org/#",
    "mailto:a@b.c",
  ])("accepts the href %s", (href) => {
    expect(inline(`[x](${href})`)).toEqual([{ t: "link", href, c: [text("x")] }]);
  });

  it("takes backslash escapes literally", () => {
    expect(inline("\\*not em\\* \\_x\\_ \\`y\\` \\[z\\] \\\\ \\<kbd>")).toEqual([text("*not em* _x_ `y` [z] \\ <kbd>")]);
    expect(inline("C:\\Users\\me \\n")).toEqual([text("C:\\Users\\me \\n")]);
  });

  it("keeps &, < and > that are not tags as text", () => {
    expect(inline("A & B < C > D, 1 <2, a -> b")).toEqual([text("A & B < C > D, 1 <2, a -> b")]);
  });

  it("keeps code spans literal and trims one padding space", () => {
    expect(inline("`**not bold** \\*` and `` a ` b `` and ` x `")).toEqual([
      { t: "code", v: "**not bold** \\*" },
      text(" and "),
      { t: "code", v: "a ` b" },
      text(" and "),
      { t: "code", v: "x" },
    ]);
  });

  it("merges adjacent text runs", () => {
    expect(inline("a \\* b * c")).toEqual([text("a * b * c")]);
    expect(inline("x**")).toEqual([text("x**")]);
  });

  it("plainText flattens every inline", () => {
    expect(plainText(inline("**a** *b* `c` <kbd>D</kbd> [e **f**](/g)"))).toBe("a b c D e f");
  });

  it.each([
    ["<b>bold</b>", "test.md:1: HTML tags other than <kbd> are not supported (escape a literal < as \\<)"],
    ['<a href="/x">x</a>', "test.md:1: HTML tags other than <kbd> are not supported (escape a literal < as \\<)"],
    ["a<br/>b", "test.md:1: HTML tags other than <kbd> are not supported (escape a literal < as \\<)"],
    ["![alt](/a.png)", "test.md:1: images are not supported"],
    ["**open", "test.md:1: unclosed **: escape a literal * as \\*"],
    ["*open", "test.md:1: unclosed *: escape a literal * as \\*"],
    ["5*3", "test.md:1: unclosed *: escape a literal * as \\*"],
    ["_open", "test.md:1: unclosed _: escape a literal _ as \\_"],
    ["__bold__", "test.md:1: __ is not supported: use **bold**"],
    ["****b", "test.md:1: empty **…**"],
    ["`open", "test.md:1: unclosed `: escape a literal ` as \\`"],
    ["`  `", "test.md:1: empty `code`"],
    ["<kbd>Ctrl", "test.md:1: unclosed <kbd>: close it with </kbd>"],
    ["<kbd> </kbd>", "test.md:1: empty <kbd>"],
    ["<kbd><b>x</b></kbd>", "test.md:1: <kbd> holds plain text only"],
    ["[text]", "test.md:1: [ starts a link: write [text](href), or escape a literal [ as \\["],
    ["[text", "test.md:1: unclosed [: write [text](href), or escape a literal [ as \\["],
    ["[](/x)", "test.md:1: empty link text"],
    ["[a [b](/c)](/d)", "test.md:1: a link cannot hold another link (escape a literal [ as \\[)"],
    ["[**a](/x)**", "test.md:1: unclosed **: escape a literal * as \\*"],
    ["[a](/x", "test.md:1: unclosed link: [text](href) needs its )"],
    ["[a](guide)", 'test.md:1: link "guide" must start with "/", "#", "https://", "http://" or "mailto:" (no spaces or brackets)'],
    ["[a](//evil.com)", 'test.md:1: link "//evil.com" must start with "/", "#", "https://", "http://" or "mailto:" (no spaces or brackets)'],
    ["[a](javascript:alert(1))", 'test.md:1: link "javascript:alert(1" must start with "/", "#", "https://", "http://" or "mailto:" (no spaces or brackets)'],
    ["[a](#)", 'test.md:1: link "#" must start with "/", "#", "https://", "http://" or "mailto:" (no spaces or brackets)'],
    ["[a](/x y)", 'test.md:1: link "/x y" must start with "/", "#", "https://", "http://" or "mailto:" (no spaces or brackets)'],
  ])("rejects %j", (src, message) => {
    expect(() => inline(src)).toThrow(new Error(message));
  });

  it("names the line of an inline error inside a multi-line paragraph", () => {
    expect(errorOf("# Page\n\nFirst line\nsecond **line\nthird line")).toBe("test.md:4: unclosed **: escape a literal * as \\*");
    expect(errorOf("# Page\n\n- item\n  more <b>x</b>")).toBe("test.md:4: HTML tags other than <kbd> are not supported (escape a literal < as \\<)");
  });
});

describe("unsupported blocks", () => {
  it.each([
    ["```\ncode\n```", "test.md:3: fenced code blocks are not supported (use `inline code`)"],
    ["~~~", "test.md:3: fenced code blocks are not supported (use `inline code`)"],
    ["    indented code", "test.md:3: indented code blocks are not supported (remove the indentation)"],
    ["---", "test.md:3: horizontal rules are not supported"],
    ["* * *", "test.md:3: horizontal rules are not supported"],
    ["___", "test.md:3: horizontal rules are not supported"],
    ["Title\n===", "test.md:4: setext headings (text underlined with = or -) are not supported: use ## Heading"],
    ["Title\n--", "test.md:4: setext headings (text underlined with = or -) are not supported: use ## Heading"],
    ["| a | b |\n| - | - |", "test.md:3: tables are not supported"],
    ["a | b\n--- | ---", "test.md:4: tables are not supported"],
    ["- a\n---", "test.md:4: horizontal rules are not supported"],
    ["<div>html</div>", "test.md:3: HTML tags other than <kbd> are not supported (escape a literal < as \\<)"],
  ])("rejects %j", (body, message) => {
    expect(errorOf(`# Page\n\n${body}`)).toBe(message);
  });

  it("names the file in every error", () => {
    expect(() => parseMarkdown("# A\n\n## B\n\n## B", "src/content/guide.md")).toThrow(/^src\/content\/guide\.md:5: /);
  });
});

describe("the content files", () => {
  // The pages being written in S7; each must parse with the subset above.
  const files = ["guide.md", "about.md", "privacy.md"].filter((file) => existsSync(resolve(__dirname, file)));

  it.each(files)("%s parses, with unique ids and a toc entry per heading", (file) => {
    const parsed = parseMarkdown(readFileSync(resolve(__dirname, file), "utf-8"), `src/content/${file}`);
    expect(parsed.title).not.toBe("");
    const headings = parsed.blocks.filter((block) => block.t === "h");
    expect(parsed.toc.map((entry) => entry.id)).toEqual(headings.map((heading) => heading.id));
    expect(new Set(parsed.toc.map((entry) => entry.id)).size).toBe(parsed.toc.length);
  });
});
