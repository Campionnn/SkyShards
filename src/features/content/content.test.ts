import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../../content/markdown";
import type { Shard } from "../../types/types";
import { CONTACT_HREFS } from "./contact";
import { listHrefs, splitFirstList, splitSection } from "./docText";
import { pageSuggestion, shardCandidate, shardSuggestion, shownPath } from "./suggest";

// The content pages' pure parts: About's doc ↔ contact rows contract, the doc splitting, the Not found suggestions.

const about = parseMarkdown(readFileSync(resolve(__dirname, "../../content/about.md"), "utf8"), "src/content/about.md");

describe("About: the doc and the contact rows", () => {
  const section = splitSection(about.blocks, "contact");

  it('has a "## Contact {#contact}" section with a list of channels', () => {
    expect(section).not.toBeNull();
    expect(splitFirstList(section!.body).list).not.toBeNull();
  });

  it("every link in the Contact list is a channel the rows show (the rows replace the list in the app)", () => {
    const list = splitFirstList(section!.body).list!;
    expect(listHrefs(list.items).filter((href) => !CONTACT_HREFS.includes(href))).toEqual([]);
  });

  it("the Contact list names both Discord tags and the email (the static HTML keeps the list)", () => {
    const text = JSON.stringify(splitFirstList(section!.body).list);
    for (const value of ["campionn", "xkapy", "skyshardsdev@gmail.com"]) expect(text).toContain(value);
  });
});

describe("splitSection / splitFirstList", () => {
  const doc = parseMarkdown("# T\n\nIntro.\n\n## A {#a}\n\nLead.\n\n- one\n- two\n\nTail.\n\n## B\n\nAfter.\n");

  it("splits around an h2: before, heading, body to the next h2, after", () => {
    const s = splitSection(doc.blocks, "a")!;
    expect(s.before).toHaveLength(1);
    expect(s.heading.id).toBe("a");
    expect(s.body.map((b) => b.t)).toEqual(["p", "ul", "p"]);
    expect(s.after[0]).toMatchObject({ t: "h", id: "b" });
    expect(splitSection(doc.blocks, "missing")).toBeNull();
  });

  it("splits a body around its first list", () => {
    const { lead, list, tail } = splitFirstList(splitSection(doc.blocks, "a")!.body);
    expect([lead.length, list?.items.length, tail.length]).toEqual([1, 2, 1]);
  });
});

describe("Not found suggestions", () => {
  const ghost = { id: "E33", name: "Ghost", internal_id: "SHARD_GHOST", rarity: "epic" } as unknown as Shard;

  it("a mistyped page → that page, by its nav name", () => {
    expect(pageSuggestion("/recipe")).toEqual({ kind: "page", to: "/recipes", name: "Recipes" });
    expect(pageSuggestion("/Guides/")).toMatchObject({ to: "/guide", name: "Guide" });
    expect(pageSuggestion("/privacy-polcy")).toMatchObject({ to: "/privacy-policy" });
  });

  it("nothing close → no suggestion (never a random page)", () => {
    expect(pageSuggestion("/some/bad/link")).toBeNull();
    expect(pageSuggestion("/x")).toBeNull();
  });

  it("a shard name could be the only segment or follow a mistyped /shards; a mistyped page never loads the shards", () => {
    expect(shardCandidate("/ghost")).toBe("ghost");
    expect(shardCandidate("/shard/ghost")).toBe("ghost");
    expect(shardCandidate("/recipe")).toBeNull();
    expect(shardCandidate("/some/bad/link")).toBeNull();
  });

  it("the shard a candidate names (any spelling the link readers accept) → its page", () => {
    expect(shardSuggestion("ghost", [ghost])).toMatchObject({ kind: "shard", to: "/shards/ghost", name: "Ghost" });
    expect(shardSuggestion("E33", [ghost])).toMatchObject({ to: "/shards/ghost" });
    expect(shardSuggestion("nope", [ghost])).toBeNull();
  });

  it("shows the path decoded and short", () => {
    expect(shownPath("/a%20b")).toBe("/a b");
    expect(shownPath(`/${"x".repeat(100)}`)).toHaveLength(80);
  });
});
