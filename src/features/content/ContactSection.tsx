import { useEffect, type ReactNode } from "react";
import { cn } from "../../components/ui/cn";
import { CopyField } from "../../components/ui/CopyField";
import { Prose, ProseHeading } from "../../components/ui/Prose";
import { PROSE_EXTERNAL, PROSE_LINK, PROSE_MAX_W } from "../../components/ui/proseStyles";
import { externalHref, type DocHeading } from "../../components/ui/proseText";
import type { Block } from "../../content/types";
import { DISCORD_PATH } from "../../seo/routes";
import { CONTACT_EMAIL, CONTACT_HREFS, DISCORD_TAGS, GITHUB_ISSUES_URL } from "./contact";
import { listHrefs, splitFirstList } from "./docText";

// About's Contact section (owner D21: About + Contact merged; /contact → /about#contact). The doc renders up to its
// "## Contact {#contact}"; this section takes over from there: the doc's heading (same look, anchor, "#" and landed mark as
// any h2), the doc's lines before its first list, then the channels as label / value rows with copy buttons instead of that
// list (the static HTML keeps the list), then whatever the doc has after the list. No card: hairline rows in the prose column.

export interface ContactSectionProps {
  heading: DocHeading;
  /** The doc's blocks under the Contact heading (to the next h2). */
  body: readonly Block[];
  hrefFor?: (id: string) => string;
  onJump?: (id: string) => void;
  linkUrl?: (id: string) => string;
  /** It follows other content: the heading gets the section break above it. */
  continues?: boolean;
  /** The heading a jump landed on (/about#contact): its static `select` mark. */
  landed?: string | null;
  className?: string;
}

/** Links in a row: the prose link look; 44 px tall on touch screens. */
const ROW_LINK = cn(PROSE_LINK, "pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center");

/** Phones: the value left, Copy at the row's right edge; wider: values in one 13 rem column, so every Copy lines up after it. */
const SPREAD = "w-full justify-between @lg/content:w-auto @lg/content:justify-start";
const VALUE = "@lg/content:w-52";

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-x-6 gap-y-1 py-3 @lg/content:grid-cols-[8rem_minmax(0,1fr)] @lg/content:items-baseline">
    <dt className="text-secondary text-fg-meta">{label}</dt>
    <dd className="min-w-0">{children}</dd>
  </div>
);

const NewTab = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={externalHref(href)} target="_blank" rel="noopener noreferrer" className={cn(ROW_LINK, PROSE_EXTERNAL)}>
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

export const ContactSection = ({ heading, body, hrefFor, onJump, linkUrl, continues = false, landed, className }: ContactSectionProps) => {
  const { lead, list, tail } = splitFirstList(body);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const missing = list ? listHrefs(list.items).filter((href) => !CONTACT_HREFS.includes(href)) : [];
    if (missing.length) console.warn(`[contact] about.md's Contact list links to ${missing.join(", ")}, which the contact rows don't show`);
  }, [list]);

  const prose = { hrefFor, onJump, linkUrl, landed };
  return (
    <section aria-labelledby={`${heading.id}--text`} className={cn(PROSE_MAX_W, "min-w-0 text-prose text-pretty text-fg-body", className)}>
      <ProseHeading block={heading} {...prose} continues={continues} />
      {lead.length > 0 && <Prose blocks={lead} {...prose} className="mt-3" />}
      <dl className={cn("divide-y divide-line", lead.length > 0 ? "mt-2" : "mt-1")}>
        <Row label="Email">
          <CopyField value={CONTACT_EMAIL} className={SPREAD} valueClassName={VALUE}>
            <a href={`mailto:${CONTACT_EMAIL}`} className={ROW_LINK}>
              {CONTACT_EMAIL}
            </a>
          </CopyField>
        </Row>
        <Row label="Discord">
          <ul className="flex flex-col gap-1">
            {DISCORD_TAGS.map((tag) => (
              <li key={tag}>
                <CopyField value={tag} className={SPREAD} valueClassName={VALUE}>
                  <span className="text-fg">{tag}</span>
                </CopyField>
              </li>
            ))}
          </ul>
        </Row>
        <Row label="Discord server">
          <NewTab href={DISCORD_PATH}>Join the SkyShards Discord</NewTab>
        </Row>
        <Row label="GitHub">
          <NewTab href={GITHUB_ISSUES_URL}>Open an issue</NewTab>
        </Row>
      </dl>
      {tail.length > 0 && <Prose blocks={tail} {...prose} continues />}
    </section>
  );
};
