import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../content/markdown";
import { renderDocBody } from "../content/renderHtml";
import type { ContentDoc, Inline, Block } from "../content/types";
import { pageBodies } from "./pageBodies";
import { DISCORD_PATH, LEGACY_REDIRECTS, SITE_ROUTES } from "./routes";
import { shardPageMetas } from "./shardPages";
import { CLIENT_PRIVACY, CONTENT_PAGES, buildRoutePages, contentPages } from "./staticPages";

const root = resolve(__dirname, "../..");
const readSource = (file: string): string | undefined => (existsSync(resolve(root, file)) ? readFileSync(resolve(root, file), "utf-8") : undefined);
// The real shell, so the swap is checked against index.html's own noscript.
const shell = readFileSync(resolve(root, "index.html"), "utf-8");
const GENERIC_H1 = "<h1>SkyShards - Hypixel SkyBlock Fusion Calculator</h1>";
const noscripts = (html: string) => [...html.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)].map((match) => match[1]);

const SOURCES: Readonly<Record<string, string>> = {
  "src/content/guide.md": "# Guide\n\n## Start {#start}\n\nUse the [calculator](/).\n",
  "src/content/about.md": "# About & <us>\n\n## Contact\n\nMail [us](mailto:a@b.c).\n".replace("<us>", "\\<us>"),
  "src/content/privacy.md": "# Privacy Policy\n<!-- updated: 2026-12-15 -->\n\n## Cookies\n\nAds use cookies.\n",
};
const fake =
  (sources: Readonly<Record<string, string>>) =>
  (file: string): string | undefined =>
    sources[file];

describe("contentPages", () => {
  const all = contentPages(fake(SOURCES), "https://example.com");

  it("maps every content route to its Markdown file", () => {
    expect(CONTENT_PAGES.map((page) => page.path)).toEqual(["/guide", "/about", "/privacy-policy"]);
    for (const page of CONTENT_PAGES) expect(SITE_ROUTES.some((route) => route.path === page.path)).toBe(true);
    expect(SITE_ROUTES.some((route) => route.path === CLIENT_PRIVACY.path && !route.indexed)).toBe(true);
  });

  it("gives each existing page its rendered doc as the noscript body", () => {
    expect([...all.bodies.keys()]).toEqual(["/guide", "/about", "/privacy-policy"]);
    for (const page of CONTENT_PAGES) expect(all.bodies.get(page.path)).toBe(renderDocBody(parseMarkdown(SOURCES[page.source], page.source)));
  });

  it("skips the pages whose Markdown does not exist yet, and writes no standalone page without privacy.md", () => {
    const some = contentPages(fake({ "src/content/about.md": SOURCES["src/content/about.md"] }));
    expect([...some.bodies.keys()]).toEqual(["/about"]);
    expect(some.files).toEqual([]);
    expect(contentPages(fake({}))).toEqual({ bodies: new Map(), files: [] });
  });

  it("writes client-privacy-policy.html from privacy.md: standalone, noindex + nofollow, no app", () => {
    expect(all.files.map((page) => [page.file, page.url])).toEqual([["client-privacy-policy.html", "https://example.com/client-privacy-policy"]]);
    const { html } = all.files[0];
    expect(html).toContain("<title>Privacy Policy | SkyShards</title>");
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain(all.bodies.get("/privacy-policy"));
    expect(html).toContain("<p>Updated 15 Dec 2026</p>");
    expect(html).not.toMatch(/<script|<noscript|id="root"|rel="canonical"/);
  });

  it("names the file and line of a Markdown error", () => {
    expect(() => contentPages(fake({ ...SOURCES, "src/content/guide.md": "# Guide\n\n## A\n\nText with **bold\n" }))).toThrow(
      "src/content/guide.md:5: unclosed **: escape a literal * as \\*",
    );
  });
});

describe("route pages with the content bodies", () => {
  const { bodies } = contentPages(fake(SOURCES), "https://example.com");
  const pages = buildRoutePages(shell, "https://example.com", new Map([...bodies]));
  const page = (file: string) => pages.find((p) => p.file === file)!;

  it.each([
    ["guide.html", "<h1>Guide</h1>"],
    ["about.html", "<h1>About &amp; &lt;us&gt;</h1>"],
    ["privacy-policy.html", "<h1>Privacy Policy</h1>"],
  ])("%s has one noscript with the page's own h1 and ids", (file, h1) => {
    const found = noscripts(page(file).html);
    expect(found).toHaveLength(1);
    expect(found[0].match(/<h1>/g)).toHaveLength(1);
    expect(found[0]).toContain(h1);
    expect(found[0]).toMatch(/<h2 id="[a-z0-9-]+">/);
    expect(page(file).html).not.toContain(GENERIC_H1);
  });

  it("leaves the other routes with index.html's noscript", () => {
    for (const file of ["fusion-lines.html", "profits.html"]) expect(noscripts(page(file).html)).toEqual([expect.stringContaining(GENERIC_H1)]);
  });

  it("merges with the data pages' bodies", () => {
    const read = (file: string) => JSON.parse(readFileSync(resolve(root, file), "utf-8"));
    const data = { fusion: read("public/fusion-data.json"), rates: read("public/rates.json"), descriptions: read("src/desc.json") };
    const merged = new Map([...pageBodies(data), ...bodies]);
    const withData = buildRoutePages(shell, "https://example.com", merged);
    expect(noscripts(withData.find((p) => p.file === "recipes.html")!.html)[0]).toContain("<h1>Recipes</h1>");
    expect(noscripts(withData.find((p) => p.file === "guide.html")!.html)[0]).toContain("<h1>Guide</h1>");
  });
});

describe("the real content files", () => {
  const existing = CONTENT_PAGES.filter((page) => readSource(page.source) !== undefined);
  const docs = new Map<string, ContentDoc>(existing.map((page) => [page.path, parseMarkdown(readSource(page.source)!, page.source)]));
  const content = contentPages(readSource);

  it("build: a body per existing file, the standalone privacy page once privacy.md exists", () => {
    expect([...content.bodies.keys()]).toEqual(existing.map((page) => page.path));
    expect(content.files.map((page) => page.file)).toEqual(docs.has("/privacy-policy") ? [CLIENT_PRIVACY.file] : []);
  });

  // Links inside the pages: internal paths are real pages (or the short links / old URLs the host redirects), and an
  // anchor on a content page names one of its headings.
  const read = (file: string) => JSON.parse(readFileSync(resolve(root, file), "utf-8"));
  const shardPaths = new Set(shardPageMetas(read("public/fusion-data.json"), read("public/rates.json"), read("src/desc.json")).map((meta) => meta.path));
  const knownPaths = new Set([...SITE_ROUTES.map((route) => route.path), DISCORD_PATH, ...LEGACY_REDIRECTS.map(([from]) => from)]);
  const hrefsOf = (inlines: readonly Inline[]): string[] =>
    inlines.flatMap((node) => (node.t === "link" ? [node.href, ...hrefsOf(node.c)] : "c" in node ? hrefsOf(node.c) : []));
  const blockHrefs = (block: Block): string[] => {
    if (block.t === "note") return block.c.flatMap(blockHrefs);
    if (block.t === "ul" || block.t === "ol") return block.items.flatMap((item) => [...hrefsOf(item.c), ...(item.sub ? blockHrefs(item.sub) : [])]);
    return hrefsOf(block.c);
  };

  it.each(existing.map((page) => page.path))("%s links only to pages and headings that exist", (path) => {
    const doc = docs.get(path)!;
    for (const href of doc.blocks.flatMap(blockHrefs).filter((h) => h.startsWith("/") || h.startsWith("#"))) {
      const [target, anchor] = href.startsWith("#") ? [path, href.slice(1)] : [href.split(/[?#]/)[0], href.includes("#") ? href.split("#")[1] : undefined];
      expect(knownPaths.has(target) || shardPaths.has(target), `${path}: ${href}`).toBe(true);
      const targetDoc = docs.get(target);
      if (anchor !== undefined && targetDoc)
        expect(
          targetDoc.toc.map((entry) => entry.id),
          `${path}: ${href}`,
        ).toContain(anchor);
    }
  });
});
