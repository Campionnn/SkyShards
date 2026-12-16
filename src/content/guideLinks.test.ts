import { existsSync, readFileSync, readdirSync } from "fs";
import { join, relative, resolve } from "path";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";

// Links into the Guide from the app: the kit InfoHint's `guide="<id>"` ("More in the Guide" → /guide#<id>) and "/guide#<id>"
// string literals (router `to=`, hrefs). Each id must be a heading id in src/content/guide.md, so renaming a heading (or
// its {#id}) fails here instead of leaving a link that lands at the top of the page.

const root = resolve(__dirname, "../..");
const src = resolve(root, "src");
const guideFile = resolve(__dirname, "guide.md");
/**
 * Components that only pass a `guide` prop on (their callers' literals are checked where they are written): the kit
 * InfoHint builds the link from it (`/guide#${guide}`), the shard sheet's Section hands it to its InfoHint.
 */
const FORWARDERS = ["src/components/ui/InfoHint.tsx", "src/features/shard/SheetParts.tsx"];

interface Hit {
  /** "src/components/x.tsx:12" */
  at: string;
  /** "<file>@<offset>", to match a raw hit with the literal read at the same place. */
  key: string;
}
type GuideRef = Hit & { id: string };

/** `guide="id"`, `guide={"id"}` (or '…' / `…` without ${}). */
const GUIDE_PROP = /(?<![\w-])guide=(?:"([^"]*)"|\{\s*(["'`])([^"'`$]*)\2\s*\})/g;
/** A whole string literal "/guide#id" (a template with ${…} is not a literal). */
const GUIDE_HREF = /(["'`])\/guide#([^"'`\s$]*)\1/g;
/** What either form starts with, to find links written some other way (guide={variable}, a template). */
const RAW = /(?<![\w-])guide=|\/guide#/g;

/** The Guide links in one file's text. */
function guideLinks(text: string, file: string): { refs: GuideRef[]; raw: Hit[] } {
  const hit = (index: number): Hit => ({ at: `${file}:${text.slice(0, index).split("\n").length}`, key: `${file}@${index}` });
  return {
    refs: [
      ...[...text.matchAll(GUIDE_PROP)].map((match) => ({ ...hit(match.index), id: match[1] ?? match[3] })),
      ...[...text.matchAll(GUIDE_HREF)].map((match) => ({ ...hit(match.index + 1), id: match[2] })),
    ],
    raw: [...text.matchAll(RAW)].map((match) => hit(match.index)),
  };
}

/** Every .tsx under src/, except the local-only src/dev-local (mockups). */
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === join(src, "dev-local") ? [] : sourceFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });

describe("guideLinks (the scan)", () => {
  it("reads guide props and /guide# literals with their lines, and sees links written any other way", () => {
    const text = [
      '<InfoHint title="A" guide="inventory">',
      "<InfoHint guide={'targets'} data-guide=\"x\" />",
      '<Link to="/guide#fusion-tree">tree</Link> <a href={`/guide#start`}>',
      '<InfoHint guide={section} /> <Link to={`/guide#${id}`} /> <Link to="/guide" />',
    ].join("\n");
    const { refs, raw } = guideLinks(text, "x.tsx");
    expect(refs.map(({ at, id }) => [at, id])).toEqual([
      ["x.tsx:1", "inventory"],
      ["x.tsx:2", "targets"],
      ["x.tsx:3", "fusion-tree"],
      ["x.tsx:3", "start"],
    ]);
    const read = new Set(refs.map((ref) => ref.key));
    expect(raw.filter((hit) => !read.has(hit.key)).map((hit) => hit.at)).toEqual(["x.tsx:4", "x.tsx:4"]);
  });
});

describe.skipIf(!existsSync(guideFile))("links into the Guide", () => {
  const ids = new Set(parseMarkdown(readFileSync(guideFile, "utf-8"), "src/content/guide.md").toc.map((entry) => entry.id));
  const found = sourceFiles(src).map((path) => guideLinks(readFileSync(path, "utf-8"), relative(root, path).replace(/\\/g, "/")));
  const refs = found.flatMap((file) => file.refs);
  const raw = found.flatMap((file) => file.raw).filter((hit) => !FORWARDERS.some((file) => hit.key.startsWith(`${file}@`)));

  it("name a heading id of guide.md", () => {
    expect(refs.filter((ref) => !ids.has(ref.id)).map((ref) => `${ref.at}: unknown guide id "${ref.id}"`)).toEqual([]);
  });

  // Skipped while no component links to the Guide yet (nothing to find). Once one does, the scan must find the links,
  // and every `guide=` / "/guide#" in the code must be a literal it reads, or its id would go unchecked.
  it.skipIf(raw.length === 0)("find every link written in the code (each a literal the check reads)", () => {
    const read = new Set(refs.map((ref) => ref.key));
    expect(
      raw.filter((hit) => !read.has(hit.key)).map((hit) => `${hit.at}: write the Guide id as a string literal so guideLinks.test.ts can check it`),
    ).toEqual([]);
    expect(refs.length).toBeGreaterThan(0);
  });
});
