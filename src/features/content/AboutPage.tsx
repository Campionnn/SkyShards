import { useMemo } from "react";
import { ContentLayout } from "../../components/ui/ContentLayout";
import { Prose } from "../../components/ui/Prose";
import { formatDay } from "../../components/ui/proseText";
import about from "../../content/about.md";
import { ContactSection } from "./ContactSection";
import { UpdatedLine } from "./DocPage";
import { splitSection } from "./docText";
import { useDocNavigation } from "./useDocNavigation";

/**
 * /about (About + Contact, owner D21; /contact → /about#contact): src/content/about.md through Prose up to its
 * "## Contact {#contact}", the Contact section (copy rows instead of the doc's channel list), the rest of the doc. No contents
 * (a short page); deep links (#contact) land like the Guide's.
 */
export const AboutPage = () => {
  const { landed, onJump, hrefFor, linkUrl } = useDocNavigation(about);
  const section = useMemo(() => splitSection(about.blocks, "contact"), []);
  const prose = { hrefFor, onJump, linkUrl, landed };
  return (
    <ContentLayout title={about.title} meta={formatDay(about.updated) ? <UpdatedLine iso={about.updated} /> : undefined}>
      {section ? (
        <>
          {section.before.length > 0 && <Prose blocks={section.before} {...prose} />}
          <ContactSection heading={section.heading} body={section.body} {...prose} continues={section.before.length > 0} />
          {section.after.length > 0 && <Prose blocks={section.after} {...prose} continues />}
        </>
      ) : (
        <Prose blocks={about.blocks} {...prose} />
      )}
    </ContentLayout>
  );
};
