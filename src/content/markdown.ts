// The content pages' Markdown (S7, PLAN P7b): src/content/{guide,about,privacy}.md → ContentDoc (types.ts). A small parser
// for a fixed subset, so the pages need no Markdown library at runtime and every construct has one defined rendering in
// the app, in the noscript bodies and in the standalone privacy page. Anything outside the subset throws an Error naming
// the file and line: the build (and the dev server's overlay) stops instead of shipping text that renders differently
// from what the author previewed.
//
// The subset:
//   - `# Title` as the first line (comments aside): the page's one h1;
//   - `<!-- updated: YYYY-MM-DD -->` anywhere → doc.updated; any other `<!-- … -->` is an authoring note and is dropped;
//   - `## Text {#id}` and `### Text {#id}` (the id defaults to the slug of the text; ids are unique);
//   - paragraphs (lines joined with one space), `-`/`*` and `1.` lists with one nested level (2–4 spaces), `>` notes
//     holding paragraphs and lists;
//   - inline `**strong**`, `*em*`, `_em_` (not inside words), `` `code` ``, `<kbd>…</kbd>`, `[text](href)` with href
//     "/…", "#…", "https://…", "http://…" or "mailto:…", and the escapes \* \_ \` \[ \] \\ \<.
//
// Pure (no DOM, no fs): vite.config.ts runs it in dev and at build (contentMarkdownPlugin, staticPages.ts).

import type { Block, ContentDoc, Inline, ListItem, TocEntry } from "./types";

interface Line {
  /** Tabs expanded to 4 spaces, trailing whitespace removed. */
  text: string;
  /** 1-based line number in the file. */
  no: number;
}

interface Marker {
  indent: number;
  kind: "ul" | "ol";
  /** The number of an ordered item (0 for a bullet). */
  num: number;
  content: string;
}

interface ItemDraft {
  parts: Line[];
  sub?: { kind: "ul" | "ol"; items: ItemDraft[] };
}

interface State {
  file: string;
  /** Heading id → the line that defined it. */
  ids: Map<string, number>;
  toc: TocEntry[];
  sawH2: boolean;
}

type ListBlock = Extract<Block, { t: "ul" | "ol" }>;
type Closer = "**" | "*" | "_" | "]";

const problem = (file: string, line: number, message: string): Error => new Error(`${file}:${line}: ${message}`);

const BLANK = /^\s*$/;
const NOTE = /^ {0,3}>/;
const HEADING = /^ {0,3}(#+)(.*)$/;
const MARKER = /^( *)([-*]|(\d{1,9})\.)(?: +(.*))?$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** "/…" and "#…" (internal), "https://…", "http://…" (the privacy policy's opt-out pages, kept word for word), "mailto:…". */
const HREF = /^(?:\/(?!\/)[^\s()]*|#[^\s()]+|https?:\/\/[^\s()]+|mailto:[^\s()]+)$/;
const ESCAPABLE = new Set(["*", "_", "`", "[", "]", "\\", "<"]);
/** Anything that looks like an HTML tag; only <kbd> is allowed. */
const TAG = /^<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/;
const UPDATED = /^\s*updated(?:\s*:|\s+(?=\d))\s*([\s\S]*?)\s*$/i;

const indentOf = (text: string): number => text.length - text.trimStart().length;

/** Plain text of inlines (heading text in the contents list, slugs, titles). */
export function plainText(inlines: readonly Inline[]): string {
  return inlines.map((node) => ("v" in node ? node.v : plainText(node.c))).join("");
}

/** A heading's default id: lowercase [a-z0-9] runs joined by single hyphens ("Value of spare shards" → "value-of-spare-shards"). */
export function slugify(text: string): string {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-");
}

/** Parses one content page. `file` only names the source in error messages ("src/content/guide.md:12: unclosed **"). */
export function parseMarkdown(source: string, file = "markdown"): ContentDoc {
  const { lines, updated } = prepare(source, file);
  let i = 0;
  while (i < lines.length && BLANK.test(lines[i].text)) i++;
  if (i === lines.length) throw problem(file, 1, "empty page: start it with a # Title line");
  const heading = headingOf(lines[i], file);
  if (!heading || heading.level !== 1) throw problem(file, lines[i].no, "the page must start with its # Title line");
  if (/\{#[^}]*\}$/.test(heading.content)) throw problem(file, lines[i].no, "the # Title takes no {#id}");
  const titleLine = lines[i].no;
  const title = plainText(parseInline(heading.content, file, () => titleLine)).trim();
  if (!title) throw problem(file, titleLine, "empty # Title");
  const state: State = { file, ids: new Map(), toc: [], sawH2: false };
  const blocks = parseBlocks(lines.slice(i + 1), state, false);
  return { title, ...(updated === undefined ? {} : { updated }), blocks, toc: state.toc };
}

/** Line endings normalised, comments removed (their newlines kept, so line numbers stay right), `updated` read. */
function prepare(source: string, file: string): { lines: Line[]; updated?: string } {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lineOf = (offset: number) => text.slice(0, offset).split("\n").length;
  let out = "";
  let updated: string | undefined;
  let pos = 0;
  for (let start = commentStart(text, 0); start >= 0; start = commentStart(text, pos)) {
    const end = text.indexOf("-->", start + 4);
    if (end < 0) throw problem(file, lineOf(start), "unclosed <!-- comment");
    const body = text.slice(start + 4, end);
    const match = UPDATED.exec(body);
    if (match) {
      if (updated !== undefined) throw problem(file, lineOf(start), "a second <!-- updated: --> comment");
      if (!isIsoDate(match[1])) throw problem(file, lineOf(start), `<!-- updated: --> needs a date written YYYY-MM-DD, not "${match[1]}"`);
      updated = match[1];
    }
    out += text.slice(pos, start) + body.replace(/[^\n]/g, "");
    pos = end + 3;
  }
  out += text.slice(pos);
  const lines = out.split("\n").map((raw, index) => ({ text: raw.replace(/\t/g, "    ").trimEnd(), no: index + 1 }));
  return { lines, updated };
}

/** The next `<!--` that is not escaped (`\<!--` is text). */
function commentStart(text: string, from: number): number {
  for (let i = text.indexOf("<!--", from); i >= 0; i = text.indexOf("<!--", i + 1)) {
    let slashes = 0;
    for (let j = i - 1; j >= 0 && text[j] === "\\"; j--) slashes++;
    if (slashes % 2 === 0) return i;
  }
  return -1;
}

function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Constructs outside the subset, caught on the line they start. */
function checkUnsupported(line: Line, file: string): void {
  const { text, no } = line;
  if (/^ {0,3}(?:```|~~~)/.test(text)) throw problem(file, no, "fenced code blocks are not supported (use `inline code`)");
  if (/^ {0,3}([-*_])(?: *\1){2,}$/.test(text)) throw problem(file, no, "horizontal rules are not supported");
  if (/^ {0,3}(?:=+|-{2,})$/.test(text)) throw problem(file, no, "setext headings (text underlined with = or -) are not supported: use ## Heading");
  if (/^ {0,3}\|/.test(text) || /^ {0,3}:?-+:? *\|/.test(text)) throw problem(file, no, "tables are not supported");
  if (/^ {0,3}\+(?: |$)/.test(text)) throw problem(file, no, "bullet lists use - or *, not +");
}

function headingOf(line: Line, file: string): { level: number; content: string } | undefined {
  const match = HEADING.exec(line.text);
  if (!match) return undefined;
  const [, hashes, rest] = match;
  if (rest !== "" && !rest.startsWith(" ")) throw problem(file, line.no, "put a space after the # of a heading");
  if (hashes.length > 3) throw problem(file, line.no, `only #, ## and ### headings are supported, not ${hashes}`);
  const content = rest.trim();
  if (!content) throw problem(file, line.no, "empty heading");
  return { level: hashes.length, content };
}

function markerOf(line: Line): Marker | undefined {
  const match = MARKER.exec(line.text);
  if (!match) return undefined;
  const ordered = match[3] !== undefined;
  return { indent: match[1].length, kind: ordered ? "ol" : "ul", num: ordered ? Number(match[3]) : 0, content: (match[4] ?? "").trim() };
}

/** A line that ends a paragraph: a heading, a note or a list item (an item indented 4+ spaces is paragraph text). */
function startsBlock(line: Line, file: string): boolean {
  const marker = markerOf(line);
  return headingOf(line, file) !== undefined || NOTE.test(line.text) || (marker !== undefined && marker.indent <= 3);
}

function parseBlocks(lines: readonly Line[], state: State, inNote: boolean): Block[] {
  const { file } = state;
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (BLANK.test(line.text)) {
      i++;
      continue;
    }
    checkUnsupported(line, file);
    if (indentOf(line.text) >= 4) throw problem(file, line.no, "indented code blocks are not supported (remove the indentation)");
    const heading = headingOf(line, file);
    if (heading) {
      if (inNote) throw problem(file, line.no, "headings are not allowed inside a > note");
      blocks.push(headingBlock(heading, line, state));
      i++;
      continue;
    }
    if (NOTE.test(line.text)) {
      if (inNote) throw problem(file, line.no, "notes cannot be nested (>>)");
      const inner: Line[] = [];
      for (; i < lines.length && NOTE.test(lines[i].text); i++) inner.push({ no: lines[i].no, text: lines[i].text.replace(/^ {0,3}> ?/, "") });
      const after = lines[i];
      if (after && !BLANK.test(after.text) && !startsBlock(after, file)) {
        throw problem(file, after.no, "every line of a note starts with > (or leave a blank line after the note)");
      }
      const c = parseBlocks(inner, state, true);
      if (!c.length) throw problem(file, line.no, "empty note");
      blocks.push({ t: "note", c });
      continue;
    }
    const marker = markerOf(line);
    if (marker) {
      if (marker.indent > 1) throw problem(file, line.no, "this list item is indented but there is no list above it");
      const list = parseList(lines, i, state);
      blocks.push(list.block);
      i = list.next;
      continue;
    }
    const parts: Line[] = [line];
    for (i++; i < lines.length && !BLANK.test(lines[i].text); i++) {
      checkUnsupported(lines[i], file);
      if (startsBlock(lines[i], file)) break;
      parts.push(lines[i]);
    }
    blocks.push({ t: "p", c: inlineOf(parts, file) });
  }
  return blocks;
}

function headingBlock(heading: { level: number; content: string }, line: Line, state: State): Block {
  const { file, ids } = state;
  if (heading.level === 1) throw problem(file, line.no, "only one # Title per page: use ## for sections");
  const explicit = /\s*\{#([^}]*)\}$/.exec(heading.content);
  const c = parseInline(explicit ? heading.content.slice(0, explicit.index) : heading.content, file, () => line.no);
  if (!c.length) throw problem(file, line.no, "empty heading");
  const text = plainText(c);
  let id: string;
  if (explicit) {
    id = explicit[1];
    if (!ID.test(id)) throw problem(file, line.no, `heading id {#${id}} must be lowercase letters and digits joined by single hyphens`);
  } else {
    id = slugify(text);
    if (!id) throw problem(file, line.no, `heading "${text}" has no letters or digits to make an id from: add {#id}`);
  }
  const first = ids.get(id);
  if (first !== undefined) throw problem(file, line.no, `duplicate heading id "${id}" (first used on line ${first}): add a different {#id}`);
  ids.set(id, line.no);
  const level = heading.level === 2 ? 2 : 3;
  if (level === 3 && !state.sawH2) throw problem(file, line.no, "a ### heading needs a ## heading above it");
  if (level === 2) state.sawH2 = true;
  state.toc.push({ id, level, text });
  return { t: "h", level, id, c };
}

function parseList(lines: readonly Line[], start: number, state: State): { block: ListBlock; next: number } {
  const { file } = state;
  const { kind } = markerOf(lines[start])!;
  const items: ItemDraft[] = [];
  /** The item continuation lines join: the last item or nested item. */
  let target: ItemDraft | undefined;
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (BLANK.test(line.text)) {
      let j = i + 1;
      while (j < lines.length && BLANK.test(lines[j].text)) j++;
      const next = lines[j];
      if (!next) break;
      const marker = markerOf(next);
      // Another item after blank lines continues the list (a nested one is checked by the next pass).
      if (marker && (marker.indent >= 2 || marker.kind === kind)) {
        i = j;
        continue;
      }
      if (!marker && indentOf(next.text) >= 2) throw problem(file, next.no, "a list item holds one paragraph: remove the blank line above, or the indentation");
      break;
    }
    checkUnsupported(line, file);
    const marker = markerOf(line);
    if (marker && marker.indent <= 1) {
      if (marker.kind !== kind) break;
      if (!marker.content) throw problem(file, line.no, "empty list item");
      if (!items.length && kind === "ol" && marker.num !== 1) throw problem(file, line.no, "a numbered list starts at 1 (the numbers are not kept)");
      target = { parts: [{ no: line.no, text: marker.content }] };
      items.push(target);
      i++;
      continue;
    }
    if (marker && marker.indent <= 4) {
      const parent = items[items.length - 1];
      if (!marker.content) throw problem(file, line.no, "empty list item");
      if (!parent.sub) {
        if (marker.kind === "ol" && marker.num !== 1) throw problem(file, line.no, "a numbered list starts at 1 (the numbers are not kept)");
        parent.sub = { kind: marker.kind, items: [] };
      } else if (parent.sub.kind !== marker.kind) {
        throw problem(file, line.no, "a list item holds one nested list: don't mix - and 1. items under it");
      }
      target = { parts: [{ no: line.no, text: marker.content }] };
      parent.sub.items.push(target);
      i++;
      continue;
    }
    if (marker) throw problem(file, line.no, "lists nest one level deep: indent a nested item by 2 to 4 spaces");
    const indent = indentOf(line.text);
    const trimmed = line.text.trimStart();
    if (/^#{1,6}(?:\s|$)/.test(trimmed) || trimmed.startsWith(">")) {
      if (indent >= 2) throw problem(file, line.no, "headings and notes cannot sit inside a list item");
      break;
    }
    // A continuation line (any indentation) joins the last item's text.
    target!.parts.push(line);
    i++;
  }
  const toItems = (drafts: readonly ItemDraft[]): ListItem[] =>
    drafts.map((draft) => {
      const item: ListItem = { c: inlineOf(draft.parts, file) };
      if (draft.sub) item.sub = { t: draft.sub.kind, items: toItems(draft.sub.items) };
      return item;
    });
  return { block: { t: kind, items: toItems(items) }, next: i };
}

/** A paragraph's or item's lines, trimmed and joined with one space; errors point at the line the problem is on. */
function inlineOf(parts: readonly Line[], file: string): Inline[] {
  let text = "";
  const starts: Array<[offset: number, no: number]> = [];
  for (const part of parts) {
    if (text) text += " ";
    starts.push([text.length, part.no]);
    text += part.text.trim();
  }
  return parseInline(text, file, (offset) => starts.reduce((no, [start, line]) => (start <= offset ? line : no), starts[0][1]));
}

function merge(nodes: readonly Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (node.t === "text" && last?.t === "text") out[out.length - 1] = { t: "text", v: last.v + node.v };
    else out.push(node);
  }
  return out;
}

const unclosed = (closer: Closer): string =>
  closer === "]" ? "unclosed [: write [text](href), or escape a literal [ as \\[" : `unclosed ${closer}: escape a literal ${closer[0]} as \\${closer[0]}`;

/** One line's (or a joined paragraph's) inline markup. `lineAt` maps an offset in `src` to its line for errors. */
export function parseInline(src: string, file = "markdown", lineAt: (offset: number) => number = () => 1): Inline[] {
  let pos = 0;
  const err = (offset: number, message: string) => problem(file, lineAt(offset), message);
  const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);
  const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
  const runOf = (ch: string) => {
    let n = 0;
    while (src[pos + n] === ch) n++;
    return n;
  };

  const codeSpan = (): Inline => {
    const open = pos;
    const n = runOf("`");
    for (let from = pos + n; ;) {
      const at = src.indexOf("`", from);
      if (at < 0) throw err(open, "unclosed `: escape a literal ` as \\`");
      let m = 0;
      while (src[at + m] === "`") m++;
      if (m === n) {
        let v = src.slice(pos + n, at);
        if (v.length >= 2 && v.startsWith(" ") && v.endsWith(" ") && v.trim()) v = v.slice(1, -1);
        if (!v.trim()) throw err(open, "empty `code`");
        pos = at + m;
        return { t: "code", v };
      }
      from = at + m;
    }
  };

  const kbd = (): Inline => {
    const open = pos;
    const end = src.indexOf("</kbd>", pos + 5);
    if (end < 0) throw err(open, "unclosed <kbd>: close it with </kbd>");
    const raw = src.slice(pos + 5, end);
    let v = "";
    for (let k = 0; k < raw.length; k++) {
      if (raw[k] === "\\" && ESCAPABLE.has(raw[k + 1])) v += raw[++k];
      else if (raw[k] === "<") throw err(open, "<kbd> holds plain text only");
      else v += raw[k];
    }
    v = v.trim();
    if (!v) throw err(open, "empty <kbd>");
    pos = end + 6;
    return { t: "kbd", v };
  };

  const link = (): Inline => {
    const open = pos++;
    const c = seq("]", open, true);
    if (!c.length) throw err(open, "empty link text");
    if (src[pos] !== "(") throw err(open, "[ starts a link: write [text](href), or escape a literal [ as \\[");
    const close = src.indexOf(")", pos);
    if (close < 0) throw err(open, "unclosed link: [text](href) needs its )");
    const href = src.slice(pos + 1, close);
    if (!HREF.test(href)) throw err(open, `link "${href}" must start with "/", "#", "https://", "http://" or "mailto:" (no spaces or brackets)`);
    pos = close + 1;
    return { t: "link", href, c };
  };

  /** Inlines up to `closer` (consumed), or to the end of `src` at the top level. */
  const seq = (closer: Closer | undefined, openAt: number, inLink: boolean): Inline[] => {
    const nodes: Inline[] = [];
    let buf = "";
    const flush = () => {
      if (buf) nodes.push({ t: "text", v: buf });
      buf = "";
    };
    while (pos < src.length) {
      const ch = src[pos];
      if (ch === "]" && inLink) {
        if (closer !== "]") throw err(openAt, unclosed(closer ?? "]"));
        pos++;
        flush();
        return merge(nodes);
      }
      if (ch === "\\" && ESCAPABLE.has(src[pos + 1])) {
        buf += src[pos + 1];
        pos += 2;
      } else if (ch === "`") {
        flush();
        nodes.push(codeSpan());
      } else if (ch === "<" && src.startsWith("<kbd>", pos)) {
        flush();
        nodes.push(kbd());
      } else if (ch === "<" && TAG.test(src.slice(pos))) {
        throw err(pos, "HTML tags other than <kbd> are not supported (escape a literal < as \\<)");
      } else if (ch === "!" && src[pos + 1] === "[") {
        throw err(pos, "images are not supported");
      } else if (ch === "[") {
        if (inLink) throw err(pos, "a link cannot hold another link (escape a literal [ as \\[)");
        flush();
        nodes.push(link());
      } else if (ch === "*" || ch === "_") {
        const n = runOf(ch);
        const right = !isSpace(src[pos - 1]);
        const left = !isSpace(src[pos + n]);
        if (ch === "*") {
          if (closer === "**" && n >= 2 && right) {
            pos += 2;
            flush();
            return merge(nodes);
          }
          if (closer === "*" && right && !(n === 2 && left)) {
            pos += 1;
            flush();
            return merge(nodes);
          }
        } else if (closer === "_" && n === 1 && right && !isWord(src[pos + 1])) {
          pos += 1;
          flush();
          return merge(nodes);
        }
        // "_" opens only at a word boundary, so snake_case stays text.
        const opens = left && (ch === "*" || !isWord(src[pos - 1]));
        if (!opens) {
          buf += ch.repeat(n);
          pos += n;
          continue;
        }
        if (ch === "_" && n > 1) throw err(pos, "__ is not supported: use **bold**");
        const strong = ch === "*" && n >= 2;
        const inner: Closer = strong ? "**" : ch === "*" ? "*" : "_";
        const open = pos;
        pos += inner.length;
        const c = seq(inner, open, inLink);
        if (!c.length) throw err(open, `empty ${inner}…${inner}`);
        flush();
        nodes.push(strong ? { t: "strong", c } : { t: "em", c });
      } else {
        buf += ch;
        pos++;
      }
    }
    if (closer) throw err(openAt, unclosed(closer));
    flush();
    return merge(nodes);
  };

  return seq(undefined, 0, false);
}
