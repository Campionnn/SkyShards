import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { cn } from "../../components/ui/cn";
import { ButtonLink, Kbd } from "../../components/ui/kit";
import { PageHeader } from "../../components/ui/PageHeader";
import { PROSE_CODE, PROSE_MAX_W } from "../../components/ui/proseStyles";
import { legacyRedirectFor, NOT_FOUND_TITLE } from "../../seo/routes";
import { DataService } from "../../services/dataService";
import type { Shard } from "../../types/types";
import { searchShortcutKeys } from "../search/useSearchShortcut";
import { usePageHead } from "../shard/pageHead";
import { ShardLabel } from "../shard/ShardLabel";
import { pageSuggestion, shardCandidate, shardSuggestion, shownPath, type NotFoundSuggestion } from "./suggest";

// Any path that is no page. An old URL (LEGACY_REDIRECTS: the dev server and in-app navigation never reach Cloudflare's
// _redirects) goes where it moved: in the app with <Navigate replace> (keeping the target's #section, e.g.
// /contact → /about#contact), another site with location.replace. Everything else gets the Not found view (approved mockup,
// Greenhouse's wiki NotFound): the h1, the path asked for, one close suggestion only when there is one — then the one `go`
// button —, the Calculator and the Guide, the shard search hint on a keyboard. noindex while it shows (the static 404.html
// has its own); the tab title is NOT_FOUND_TITLE.

const TOUCH = "pointer-coarse:h-11 pointer-coarse:px-4";

const Ways = ({ suggestion }: { suggestion: NotFoundSuggestion | null }) => (
  <div className="mt-6 flex flex-wrap items-center gap-2">
    {suggestion && (
      <ButtonLink to={suggestion.to} variant="primary" size="md" className={TOUCH}>
        {suggestion.kind === "shard" ? `Open ${suggestion.name}’s shard page` : `Open ${suggestion.name}`}
      </ButtonLink>
    )}
    <ButtonLink to="/" variant={suggestion ? "neutral" : "primary"} size="md" className={TOUCH}>
      Open the Calculator
    </ButtonLink>
    <ButtonLink to="/guide" size="md" className={TOUCH}>
      Read the Guide
    </ButtonLink>
  </div>
);

const SearchHint = () => {
  const [mod, key] = searchShortcutKeys(typeof navigator === "undefined" ? "" : navigator.platform);
  return (
    <p className="mt-6 text-secondary text-fg-muted pointer-coarse:hidden">
      Looking for a shard? Search with <Kbd>{mod}</Kbd> <Kbd>{key}</Kbd>
    </p>
  );
};

/**
 * The shard list, only when the path could name a shard (DataService caches it for the whole app, so after any shard page
 * this costs nothing; a mistyped page never loads it). null while loading or not wanted.
 */
const useShardsFor = (candidate: string | null): readonly Shard[] | null => {
  const [shards, setShards] = useState<readonly Shard[] | null>(null);
  useEffect(() => {
    if (!candidate) return;
    let live = true;
    DataService.getInstance()
      .loadShards()
      .then((list) => live && setShards(list))
      .catch(() => live && setShards([]));
    return () => {
      live = false;
    };
  }, [candidate]);
  return candidate ? shards : null;
};

const NotFoundView = ({ path }: { path: string }) => {
  usePageHead({ title: NOT_FOUND_TITLE, canonical: null, noindex: true });
  const candidate = useMemo(() => shardCandidate(path), [path]);
  const shards = useShardsFor(candidate);
  // A shard named in the path wins; while the list loads, no suggestion yet (it would swap).
  const suggestion = useMemo(() => {
    if (!candidate) return pageSuggestion(path);
    if (!shards) return null;
    return shardSuggestion(candidate, shards) ?? pageSuggestion(path);
  }, [candidate, shards, path]);

  return (
    <div className={cn(PROSE_MAX_W, "min-w-0 pt-1 pb-6")}>
      <PageHeader title="Page not found" />
      <div className="mt-3 text-prose text-fg-body">
        <p>
          There’s no page at <code className={cn(PROSE_CODE, "break-all")}>{shownPath(path)}</code>.
        </p>
        {suggestion && (
          <p>
            Did you mean{" "}
            {suggestion.kind === "shard" ? (
              <ShardLabel shard={suggestion.shard} interactive={false} className="align-middle" />
            ) : (
              <span className="font-medium text-fg">{suggestion.name}</span>
            )}
            ?
          </p>
        )}
      </div>
      <Ways suggestion={suggestion} />
      <SearchHint />
    </div>
  );
};

/** Leaves for another site (an old /designer or /greenhouse link). */
const LeaveFor = ({ url }: { url: string }) => {
  useEffect(() => window.location.replace(url), [url]);
  return null;
};

export const NotFoundPage = () => {
  const { pathname } = useLocation();
  const target = legacyRedirectFor(pathname);
  if (target) return /^https?:\/\//.test(target) ? <LeaveFor url={target} /> : <Navigate to={target} replace />;
  return <NotFoundView key={pathname} path={pathname} />;
};
