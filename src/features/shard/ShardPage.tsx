import { useEffect } from "react";
import { ArrowLeft, Link2 } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { cn } from "../../components/ui/cn";
import { ButtonLink, IconButton } from "../../components/ui/kit";
import { surface } from "../../components/ui/surface";
import { SITE_URL } from "../../seo/routes";
import { shardPageTitle } from "../../seo/shardPages";
import { shardsLink } from "../links";
import { shareUrl, useCopyWithToast } from "./labelParts";
import { usePageHead } from "./pageHead";
import { useShardIndex } from "./sheetHooks";
import { SheetBody } from "./SheetBody";
import { SheetActions, SheetSkeleton, SheetTitle, SheetTitleSkeleton, SheetUnknown } from "./SheetParts";
import { useShardSheetData } from "./useShardSheetData";

const PREFIX = "shard-page";
const TITLE_ID = `${PREFIX}-title`;

const BackLink = () => (
  <ButtonLink to={shardsLink()} variant="ghost" className="-ml-2.5 pointer-coarse:h-11">
    <ArrowLeft aria-hidden />
    All shards
  </ButtonLink>
);

/**
 * /shards/<slug> (D9, connected-site S-SHEET-12): the sheet's dialog as a page, for links, search engines and sharing.
 * Any spelling the links accept finds the shard (id E33, internal id, name); the canonical slug then replaces it in the
 * URL. Names on it open their peek like anywhere else.
 */
export const ShardPage = () => {
  const { slug = "" } = useParams();
  const { search, hash } = useLocation();
  const navigate = useNavigate();
  const data = useShardSheetData(slug);
  const index = useShardIndex();
  const copy = useCopyWithToast();
  const header = data.header;
  const canonicalSlug = header?.slug ?? null;

  useEffect(() => {
    if (canonicalSlug && canonicalSlug !== slug) navigate({ pathname: `/shards/${canonicalSlug}`, search, hash }, { replace: true });
  }, [canonicalSlug, slug, search, hash, navigate]);

  usePageHead({
    title: header ? shardPageTitle(header.shard.name) : data.status === "unknown" ? "Shard not found | SkyShards" : null,
    canonical: canonicalSlug ? `${SITE_URL}/shards/${canonicalSlug}` : null,
    noindex: data.status === "unknown" || data.status === "failed",
  });

  if (data.status === "unknown" || data.status === "failed")
    return (
      <div className="min-w-0 space-y-3 py-4">
        <BackLink />
        <section className={cn(surface.card, "space-y-3 p-4 sm:p-5")} aria-labelledby={TITLE_ID}>
          <h1 id={TITLE_ID} className="text-hero text-fg">
            Shard not found
          </h1>
          {data.status === "unknown" ? (
            <SheetUnknown query={slug} index={index} pageLinks />
          ) : (
            <p role="alert" className="text-body text-fg-body">
              The shard data didn’t load. Reload the page to try again.
            </p>
          )}
        </section>
      </div>
    );

  return (
    <div className="min-w-0 space-y-3 py-4">
      <BackLink />
      <article className={cn(surface.card, "min-w-0")} aria-labelledby={TITLE_ID}>
        <div className="space-y-3 border-b border-line p-4 sm:px-5">
          {header ? (
            <SheetTitle
              header={header}
              heading="h1"
              headingId={TITLE_ID}
              actions={
                <IconButton
                  size="md"
                  aria-label="Copy link"
                  title="Copy a link to this shard"
                  onClick={() => void copy(shareUrl(header.shard), `Copied the link to ${header.shard.name}`)}
                  className="pointer-coarse:size-11"
                >
                  <Link2 />
                </IconButton>
              }
            />
          ) : (
            <SheetTitleSkeleton headingId={TITLE_ID} />
          )}
          {header && data.links && <SheetActions links={data.links} yours={data.yours} />}
        </div>
        <div className="min-w-0 px-4 pt-4 pb-6 sm:px-5">
          {data.status === "ready" && header ? <SheetBody key={data.shardId} data={data} index={index} prefix={PREFIX} headingLevel={2} /> : <SheetSkeleton />}
        </div>
      </article>
    </div>
  );
};
