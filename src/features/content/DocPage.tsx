import { ContentLayout } from "../../components/ui/ContentLayout";
import { Prose } from "../../components/ui/Prose";
import { formatDay } from "../../components/ui/proseText";
import type { ContentDoc } from "../../content/types";
import { useDocNavigation } from "./useDocNavigation";

// A Markdown page with its contents (Guide, Privacy; patterns.md §5, approved mockup /mockup/content): PageHeader (the doc's
// title + "Updated <date>" from its `<!-- updated -->`), the contents (a rail beside the prose on wide columns, a sticky bar
// on narrow ones), the prose. The doc is compiled in at build (src/content/*.md through the Vite plugin): no fetch, no parser.

/** "Updated 15 Dec 2026" (data only), or nothing when the doc has no date. */
export const UpdatedLine = ({ iso }: { iso: string | undefined }) => {
  const day = formatDay(iso);
  return day ? (
    <>
      Updated <time dateTime={iso}>{day}</time>
    </>
  ) : null;
};

export const DocPage = ({ doc }: { doc: ContentDoc }) => {
  const { active, landed, onJump, hrefFor, linkUrl } = useDocNavigation(doc);
  return (
    <ContentLayout
      title={doc.title}
      meta={formatDay(doc.updated) ? <UpdatedLine iso={doc.updated} /> : undefined}
      contents={{ toc: doc.toc, active, hrefFor, onJump }}
    >
      <Prose blocks={doc.blocks} hrefFor={hrefFor} onJump={onJump} linkUrl={linkUrl} landed={landed} />
    </ContentLayout>
  );
};
