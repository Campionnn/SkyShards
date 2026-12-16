import type { DocHeading, DocList } from "../../components/ui/proseText";
import type { Block, Inline, ListItem } from "../../content/types";

// The About page's doc helpers (its Contact section is React): split the doc around an h2 and a section body around its first
// list. The content-page kit's own helpers are src/components/ui/proseText.ts. No React.

export interface DocSection {
  /** Everything before the section's h2. */
  before: Block[];
  heading: DocHeading;
  /** The blocks under the h2, up to the next h2. */
  body: Block[];
  /** The next h2 and everything after it. */
  after: Block[];
}

/** The doc around one h2 (About: the Contact section). Null when there is no h2 with that id. */
export const splitSection = (blocks: readonly Block[], id: string): DocSection | null => {
  const start = blocks.findIndex((block) => block.t === "h" && block.level === 2 && block.id === id);
  if (start < 0) return null;
  const next = blocks.findIndex((block, index) => index > start && block.t === "h" && block.level === 2);
  const end = next < 0 ? blocks.length : next;
  return { before: blocks.slice(0, start), heading: blocks[start] as DocHeading, body: blocks.slice(start + 1, end), after: blocks.slice(end) };
};

/** A section body around its first list: the lines before it, the list (the static HTML's version of a React block), the rest. */
export const splitFirstList = (blocks: readonly Block[]): { lead: Block[]; list: DocList | null; tail: Block[] } => {
  const at = blocks.findIndex((block) => block.t === "ul" || block.t === "ol");
  if (at < 0) return { lead: [...blocks], list: null, tail: [] };
  return { lead: blocks.slice(0, at), list: blocks[at] as DocList, tail: blocks.slice(at + 1) };
};

/** Every link target in a list (to check that a React block still covers what the doc's list offers). */
export const listHrefs = (items: readonly ListItem[]): string[] => {
  const out: string[] = [];
  const walk = (content: readonly Inline[]) =>
    content.forEach((node) => {
      if (node.t === "link") out.push(node.href);
      if (node.t === "strong" || node.t === "em" || node.t === "link") walk(node.c);
    });
  items.forEach((item) => {
    walk(item.c);
    if (item.sub) out.push(...listHrefs(item.sub.items));
  });
  return out;
};
