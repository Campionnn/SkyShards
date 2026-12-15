import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { ShardSheetContext, useShardSheetController, type OpenShardOptions, type ShardSheetApi } from "./sheetContext";
import { PEEK_MEDIA, mediaMatches, useMediaQuery } from "./sheetHooks";

// The sheet itself (its data hooks, the rate model, the sections) is a chunk of its own: every page has shard names, but
// the sheet is only needed once one is pressed. It is fetched when the browser is idle after the page loads.
const loadHost = () => import("./SheetHost");
const SheetHost = lazy(() => loadHost().then((m) => ({ default: m.SheetHost })));

/**
 * The app's one ShardSheet (connected-site S-SHEET-01, owner pick C + A): a shard name opens a peek at the name on wide
 * screens ("All details" opens the dialog), the dialog straight away on phones and from search or links. Mount once,
 * inside the router and the ToastProvider; `useShardSheet()` reaches it from anywhere below.
 */
export const ShardSheetProvider = ({ children }: { children: ReactNode }) => {
  const controller = useShardSheetController();
  const wide = useMediaQuery(PEEK_MEDIA);
  /** The label the peek opens at; null = the dialog. */
  const [peekAnchor, setPeekAnchor] = useState<HTMLElement | null>(null);
  // Mounted from the first open on and kept: its data (the Bazaar, the engine's answers) stays warm for the next one.
  const [used, setUsed] = useState(false);
  if (controller.isOpen && !used) setUsed(true);

  useEffect(() => {
    const prefetch = () => void loadHost().catch(() => undefined);
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(prefetch, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(prefetch, 2000);
    return () => window.clearTimeout(id);
  }, []);

  const { openShard: openInController, close: closeInController, isOpen } = controller;
  const close = useCallback(() => {
    setPeekAnchor(null);
    closeInController();
  }, [closeInController]);
  const openShard = useCallback(
    (query: string, options?: OpenShardOptions) => {
      const anchor = options?.anchor ?? null;
      // A second press on the name whose peek is open closes it.
      if (anchor && isOpen && anchor === peekAnchor) return close();
      setPeekAnchor(anchor && mediaMatches(PEEK_MEDIA) ? anchor : null);
      openInController(query, options);
    },
    [openInController, isOpen, peekAnchor, close],
  );
  const api = useMemo<ShardSheetApi>(() => ({ ...controller, openShard, close }), [controller, openShard, close]);

  // Going anywhere (an action link, the header, the browser's Back) closes the sheet: the page asked for is what shows. A page
  // writing its own state into its URL (a replace on the same path: the Shards search once typing pauses, a Recipes pick)
  // isn't going anywhere, so a peek opened meanwhile stays (S6 verifier P2).
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  const where = `${pathname}${search}`;
  const shownAt = useRef({ pathname, where });
  const closeRef = useRef(close);
  useLayoutEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    const before = shownAt.current;
    if (before.where === where) return;
    shownAt.current = { pathname, where };
    if (navigationType === "REPLACE" && before.pathname === pathname) return;
    closeRef.current();
  }, [where, pathname, navigationType]);

  return (
    <ShardSheetContext.Provider value={api}>
      {children}
      {used && (
        <Suspense fallback={null}>
          <SheetHost api={api} peekAnchor={wide ? peekAnchor : null} onAllDetails={() => setPeekAnchor(null)} />
        </Suspense>
      )}
    </ShardSheetContext.Provider>
  );
};
