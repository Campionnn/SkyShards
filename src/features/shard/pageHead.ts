import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/** Sets a `<meta name>`'s content until the returned function puts the old one back. */
const setMetaContent = (name: string, content: string): (() => void) => {
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) return () => {};
  const previous = meta.content;
  meta.content = content;
  return () => {
    meta.content = previous;
  };
};

/**
 * The shard page's head while it is shown: its title, its canonical URL, and noindex for an unknown shard (the static
 * HTML has the right ones on a first load; these keep them right after in-app navigation). Restored on leaving.
 */
export const usePageHead = ({ title, canonical, noindex }: { title: string | null; canonical: string | null; noindex: boolean }): void => {
  const { pathname } = useLocation();

  useEffect(() => {
    if (!title) return;
    // RootLayout's usePageTitle sets the route's generic title in an effect that runs after this one (parents after
    // children): set ours once the effects of this commit are done.
    let live = true;
    queueMicrotask(() => {
      if (live) document.title = title;
    });
    return () => {
      live = false;
    };
  }, [title, pathname]);

  useEffect(() => {
    if (!canonical) return;
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) return;
    const previous = link.href;
    link.href = canonical;
    return () => {
      link.href = previous;
    };
  }, [canonical]);

  useEffect(() => {
    if (!noindex) return;
    const restore = [setMetaContent("robots", "noindex"), setMetaContent("googlebot", "noindex")];
    return () => restore.forEach((r) => r());
  }, [noindex]);
};
