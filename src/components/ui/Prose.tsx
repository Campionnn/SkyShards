import { Fragment, type MouseEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "./cn";
import { Kbd } from "./kit";
import type { Block, Inline, ListItem } from "../../content/types";
import { copyText } from "../../utilities/clipboard";
import { useCopied } from "./copied";
import { PROSE_CODE, PROSE_EXTERNAL, PROSE_LINK, PROSE_MAX_W, PROSE_SECTION } from "./proseStyles";
import { isPlainClick } from "./headingSpy";
import { externalHref, inlineText, keepUnits, linkKind, type DocHeading, type DocList } from "./proseText";

// Prose (components.md "Content pages"; patterns.md §5): renders a ContentDoc's blocks (src/content/types.ts) on the kit.
// Running text in the `text-prose` role (15 / 28, fg-body) in a 36 rem column (≈ 80 characters a line); h2 `text-heading`
// (18, with a hairline section break), h3 `text-title` (15), both `fg`, `strong` medium (500, below an h3's 600). Headings
// have an anchor id, a scroll margin (`--prose-scroll`, set by the page layout: taller under the phone's sticky contents bar),
// the landed mark (`landed`) and a quiet "#" that appears on hover / focus, jumps there and copies the section's link. Links
// in `go-fg`, underlined; internal ones are router links, "#…" jumps in the page, external ones open a new tab (↗, "(opens in
// a new tab)" for screen readers). Lists keep real markers with a hanging indent; asides are a left-bordered note. No cards,
// no icons in headings.

export interface ProseProps {
  blocks: readonly Block[];
  /** The href of an in-page anchor (default `#id`; the mockup keeps its own hash state). */
  hrefFor?: (id: string) => string;
  /** Jumps to a heading (contents, "#…" links, the heading anchors); without it, anchors are plain links. */
  onJump?: (id: string) => void;
  /** The full address a heading's "#" copies (default: this page + `#id`). */
  linkUrl?: (id: string) => string;
  /** The blocks continue other content (a React block above): the first one gets its gap (an h2 its section break). */
  continues?: boolean;
  /** The heading a jump landed on (useHeadingSpy): marked with a static `select` bar until the reader scrolls it away. */
  landed?: string | null;
  className?: string;
}

interface ProseEnv {
  hrefFor: (id: string) => string;
  onJump?: (id: string) => void;
  linkUrl: (id: string) => string;
  landed?: string | null;
}

const defaultHref = (id: string) => `#${id}`;
const defaultUrl = (id: string) => `${window.location.origin}${window.location.pathname}#${id}`;

const LINK = PROSE_LINK;

/** The landed heading's mark: a static 2 px `select` bar in the gutter beside its text (no animation; it goes when scrolled away). */
const LANDED =
  "relative data-landed:before:absolute data-landed:before:inset-y-0 data-landed:before:-left-2.5 data-landed:before:w-0.5 data-landed:before:rounded-full data-landed:before:bg-select";

/** A heading is never smaller than the running text (15 px): h2 18 / 26, h3 15 / 20, both semibold fg. */
const HEADING: Record<2 | 3, string> = {
  2: "text-heading text-fg",
  3: "text-title text-fg",
};

/** Space above a block: none first; an h2 gets a section break; a heading's first block sits close to it; otherwise one rhythm. */
const GAP = {
  h2: PROSE_SECTION,
  h3: "mt-8",
  afterH2: "mt-3",
  afterH3: "mt-2",
  flow: "mt-4",
} as const;

/** `continues`: the first block follows other content (a React block before this Prose), so it gets its gap too. */
const gapFor = (prev: Block | undefined, block: Block, continues = false): string => {
  if (!prev && !continues) return "";
  if (block.t === "h") return block.level === 2 ? GAP.h2 : GAP.h3;
  if (prev?.t === "h") return prev.level === 2 ? GAP.afterH2 : GAP.afterH3;
  return GAP.flow;
};

const LIST: Record<DocList["t"], string> = {
  ul: "list-disc pl-6 marker:text-fg-meta",
  ol: "list-decimal pl-6 marker:text-fg-meta",
};
const SUBLIST: Record<DocList["t"], string> = {
  ul: "mt-1.5 list-[circle] pl-6 marker:text-fg-meta",
  ol: "mt-1.5 list-[lower-alpha] pl-6 marker:text-fg-meta",
};

const jumpHandler = (env: ProseEnv, id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
  if (!env.onJump || !isPlainClick(event)) return;
  event.preventDefault();
  env.onJump(id);
};

const ProseLink = ({ href, env, children }: { href: string; env: ProseEnv; children: ReactNode }) => {
  const kind = linkKind(href);
  if (kind === "route")
    return (
      <Link to={href} className={LINK}>
        {children}
      </Link>
    );
  if (kind === "anchor")
    return (
      <a href={env.hrefFor(href.slice(1))} onClick={jumpHandler(env, href.slice(1))} className={LINK}>
        {children}
      </a>
    );
  if (kind === "mail")
    return (
      <a href={href} className={LINK}>
        {children}
      </a>
    );
  return (
    <a href={externalHref(href)} target="_blank" rel="noopener noreferrer" className={cn(LINK, PROSE_EXTERNAL)}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
};

const renderInline = (content: readonly Inline[], env: ProseEnv): ReactNode[] =>
  content.map((node, i) => {
    switch (node.t) {
      case "text":
        return keepUnits(node.v);
      case "strong":
        // Medium, not semibold: a UI name in running text must not look like an h3 (600).
        return (
          <strong key={i} className="font-medium text-fg">
            {renderInline(node.c, env)}
          </strong>
        );
      case "em":
        return <em key={i}>{renderInline(node.c, env)}</em>;
      case "code":
        return (
          <code key={i} className={PROSE_CODE}>
            {node.v}
          </code>
        );
      case "kbd":
        return (
          <Kbd key={i} className="align-[1px] text-secondary">
            {node.v}
          </Kbd>
        );
      case "link":
        return (
          <ProseLink key={i} href={node.href} env={env}>
            {renderInline(node.c, env)}
          </ProseLink>
        );
    }
  });

/** The "#" after a heading: hover / focus shows it; a press jumps there and copies the section's address ("Link copied"). */
const HeadingAnchor = ({ id, title, env }: { id: string; title: string; env: ProseEnv }) => {
  const [copied, markCopied] = useCopied();
  return (
    <>
      <a
        href={env.hrefFor(id)}
        aria-label={`Copy link to “${title}”`}
        title="Copy link to this section"
        data-copied={copied || undefined}
        onClick={(event) => {
          if (!isPlainClick(event)) return;
          event.preventDefault();
          env.onJump?.(id);
          copyText(env.linkUrl(id)).then(markCopied, () => undefined);
        }}
        className="hit-area focus-ring ml-1.5 inline-flex items-baseline gap-1 rounded-inner px-1 font-normal text-fg-meta opacity-0 transition-[opacity,color] duration-(--duration-hover) group-hover/heading:opacity-100 hover:text-go-fg focus-visible:opacity-100 focus-visible:transition-none data-copied:opacity-100 pointer-coarse:hidden"
      >
        {copied ? (
          <>
            <Check aria-hidden className="size-3.5 self-center" />
            <span className="text-meta">Link copied</span>
          </>
        ) : (
          "#"
        )}
      </a>
      <span role="status" className="sr-only">
        {copied ? "Link copied" : ""}
      </span>
    </>
  );
};

export interface ProseHeadingProps {
  block: DocHeading;
  hrefFor?: (id: string) => string;
  onJump?: (id: string) => void;
  linkUrl?: (id: string) => string;
  /** It follows other content: an h2 gets the section break above it. */
  continues?: boolean;
  landed?: string | null;
  className?: string;
}

/** One h2 / h3 of a doc (Prose uses it; the About contact block renders its own section's heading with it). */
export const ProseHeading = ({ block, hrefFor = defaultHref, onJump, linkUrl = defaultUrl, continues = false, landed, className }: ProseHeadingProps) => (
  <HeadingView block={block} env={{ hrefFor, onJump, linkUrl, landed }} className={cn(continues && gapFor(undefined, block, true), className)} />
);

const HeadingView = ({ block, env, className }: { block: DocHeading; env: ProseEnv; className?: string }) => {
  const Tag = block.level === 2 ? "h2" : "h3";
  const textId = `${block.id}--text`;
  return (
    // The name is the text only (not the "#" link's label); tabIndex -1: a jump focuses the heading (no ring for that).
    <Tag
      id={block.id}
      tabIndex={-1}
      aria-labelledby={textId}
      className={cn("group/heading scroll-mt-[var(--prose-scroll,1rem)] text-balance break-words outline-none", HEADING[block.level], className)}
    >
      <span id={textId} data-landed={env.landed === block.id || undefined} className={LANDED}>
        {renderInline(block.c, env)}
      </span>
      <HeadingAnchor id={block.id} title={inlineText(block.c)} env={env} />
    </Tag>
  );
};

const renderList = (list: DocList, env: ProseEnv, className: string, nested: boolean): ReactNode => {
  const Tag = list.t;
  return (
    <Tag className={cn(nested ? SUBLIST[list.t] : LIST[list.t], className)}>
      {list.items.map((item: ListItem, i) => (
        <li key={i} className={cn("pl-1", i > 0 && "mt-1.5")}>
          {renderInline(item.c, env)}
          {item.sub && renderList(item.sub, env, "", true)}
        </li>
      ))}
    </Tag>
  );
};

const renderBlocks = (blocks: readonly Block[], env: ProseEnv, continues = false): ReactNode[] =>
  blocks.map((block, i) => {
    const gap = gapFor(blocks[i - 1], block, continues);
    switch (block.t) {
      case "h":
        return <HeadingView key={i} block={block} env={env} className={gap} />;
      case "p":
        return (
          <p key={i} className={gap}>
            {renderInline(block.c, env)}
          </p>
        );
      case "ul":
      case "ol":
        return <Fragment key={i}>{renderList(block, env, gap, false)}</Fragment>;
      case "note":
        return (
          <div key={i} role="note" className={cn("border-l-2 border-line-strong pl-4", gap)}>
            {renderBlocks(block.c, env)}
          </div>
        );
    }
  });

export const Prose = ({ blocks, hrefFor = defaultHref, onJump, linkUrl = defaultUrl, continues = false, landed, className }: ProseProps) => (
  <div className={cn(PROSE_MAX_W, "min-w-0 text-prose text-pretty break-words text-fg-body", className)}>
    {renderBlocks(blocks, { hrefFor, onJump, linkUrl, landed }, continues)}
  </div>
);
