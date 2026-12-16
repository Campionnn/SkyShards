import { useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useHeadingSpy } from "../../components/ui/headingSpy";
import type { ContentDoc } from "../../content/types";
import { SITE_URL } from "../../seo/routes";

// A content page's in-page navigation (Guide, About, Privacy): the scroll-spy, jumps that write the address (`#id`, replaced,
// so Back leaves the page instead of walking its sections), and the landing on a deep link. React Router doesn't scroll to a
// hash, and the lazy page isn't in the DOM when the browser would: the page lands itself, on mount and whenever the hash
// changes (a link to another section, Back/Forward between them). Arriving by a link without a hash starts at the top (the
// router keeps the previous page's scroll position).

const idOf = (hash: string): string | null => {
  if (hash.length < 2) return null;
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return hash.slice(1);
  }
};

/** How many frames to wait for the landing target to render (the doc is compiled in, so normally the first). */
const LANDING_FRAMES = 30;

export interface DocNavigation {
  /** The heading the reader is in (the contents' current entry). */
  active: string | null;
  /** The heading a jump landed on, while it is on screen (Prose marks it). */
  landed: string | null;
  /** Jump to a heading (contents, "#…" links, the "#" after a heading) and write `#id` in the address. */
  onJump: (id: string) => void;
  hrefFor: (id: string) => string;
  /** The address a heading's "#" copies: the canonical site + this page + `#id`. */
  linkUrl: (id: string) => string;
}

export const useDocNavigation = (doc: ContentDoc): DocNavigation => {
  const ids = useMemo(() => doc.toc.map((entry) => entry.id), [doc]);
  const { active, landed, jump } = useHeadingSpy(ids);
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  /** The hash our own jump just wrote: its location change must not land a second time. */
  const own = useRef<string | null>(null);

  useEffect(() => {
    const id = idOf(hash);
    if (!id) {
      if (navigationType === "PUSH") window.scrollTo(0, 0);
      return;
    }
    if (own.current === id) {
      own.current = null;
      return;
    }
    let tries = 0;
    let frame = requestAnimationFrame(function land() {
      if (jump(id) || ++tries > LANDING_FRAMES) return;
      frame = requestAnimationFrame(land);
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, jump, navigationType]);

  const onJump = useCallback(
    (id: string) => {
      if (!jump(id)) return;
      own.current = id;
      navigate({ search, hash: `#${id}` }, { replace: true });
    },
    [jump, navigate, search],
  );
  const hrefFor = useCallback((id: string) => `#${id}`, []);
  const linkUrl = useCallback((id: string) => `${SITE_URL}${pathname}#${id}`, [pathname]);

  return { active, landed, onJump, hrefFor, linkUrl };
};
