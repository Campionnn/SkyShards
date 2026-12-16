import { useId, type ReactNode } from "react";
import { cn } from "./cn";
import type { TocEntry } from "../../content/types";
import { ContentsBar, ContentsRail } from "./Contents";
import { PageHeader } from "./PageHeader";

// The content page frame (patterns.md §5): PageHeader, then one readable column (Prose: max 36 rem ≈ 80 characters a line),
// left aligned with every other page's h1 and the header's wordmark. With contents: from a 48 rem content column (1024 px and
// up with the ad rails; 768 px tablets are below it) a sticky "On this page" rail sits right after the prose (14 rem, 3 rem
// gap; the prose track 34–36 rem); below it the 44 px sticky bar at the top. Either way the contents come FIRST in the DOM
// (Tab reaches the page's map right after the title, before the article's links); the grid puts the rail on the right.
// Container queries on .pn-content (named "content"), never the window. `--prose-scroll` is the headings' scroll margin:
// clear of the sticky bar when there is one.

export interface ContentLayoutProps {
  title: ReactNode;
  /** Data only ("Updated 15 Dec 2026"). */
  meta?: ReactNode;
  actions?: ReactNode;
  /** The contents list; omitted (or empty) for short pages. */
  contents?: {
    toc: readonly TocEntry[];
    active: string | null;
    hrefFor?: (id: string) => string;
    onJump: (id: string) => void;
    /** The phone bar open on first render (the mockup's #toc=open). */
    defaultOpen?: boolean;
  };
  children: ReactNode;
  className?: string;
}

const SCROLL_MARGIN = {
  bar: "[--prose-scroll:4rem] @3xl/content:[--prose-scroll:1rem]",
  none: "[--prose-scroll:1rem]",
} as const;

export const ContentLayout = ({ title, meta, actions, contents, children, className }: ContentLayoutProps) => {
  const titleId = useId();
  const withContents = contents !== undefined && contents.toc.length > 0;
  return (
    <article aria-labelledby={titleId} className={cn("min-w-0 pt-1 pb-16", withContents ? SCROLL_MARGIN.bar : SCROLL_MARGIN.none, className)}>
      <PageHeader title={title} meta={meta} actions={actions} headingId={titleId} />
      {withContents && <ContentsBar {...contents} className="mt-4 @3xl/content:hidden" />}
      <div
        className={cn(
          "mt-6",
          withContents && "@3xl/content:mt-8 @3xl/content:grid @3xl/content:grid-cols-[minmax(0,36rem)_14rem] @3xl/content:items-start @3xl/content:gap-x-12",
        )}
      >
        {withContents && (
          <div className="hidden self-stretch @3xl/content:col-start-2 @3xl/content:row-start-1 @3xl/content:block">
            <ContentsRail toc={contents.toc} active={contents.active} hrefFor={contents.hrefFor} onJump={contents.onJump} />
          </div>
        )}
        <div className="min-w-0 @3xl/content:col-start-1 @3xl/content:row-start-1">{children}</div>
      </div>
    </article>
  );
};
