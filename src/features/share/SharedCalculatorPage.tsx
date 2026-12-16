import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { shardTable } from "../../engine/data/engineData";
import { hasDirectSource } from "../../engine/pins";
import { DataService } from "../../services";
import { buildCalculationParams } from "../../services/calculationParams";
import { buildData } from "../../services/shardData";
import { cardTitle } from "../../share/card";
import { decodeShare } from "../../share/codec";
import { CalculatorShell } from "../calculator/CalculatorShell";
import { ErrorResults } from "../calculator/results/States";
import { usePageHead } from "../shard/pageHead";
import { SharedErrorView, SharedLoadingView } from "./SharedBanner";
import {
  loadShareCode,
  openShare,
  readInlineShare,
  sharedError,
  shareLoadPlan,
  shareRouteFrom,
  type InlineShare,
  type SharedError,
  type SharedSession,
  withoutSourcelessPins,
} from "./sharedSession";

// /c/<code> and /s/<id> (S8, docs/revamp/share-links.md §4): the calculator in a shared view. The route's share → a load
// plan (the Pages Function's inline copy of a stored link when it names this route's id, else the API for /s/) → the code
// → once the shards and recipes are loaded, the session (sharedSession.ts) → CalculatorShell in session mode: the link's
// inputs recalculated in memory, nothing saved. While /s/ asks the API: the banner with "Opening the link…" over bones; a
// link that can't be opened: the error state in place of the page.

type View =
  | { kind: "loading" }
  | { kind: "error"; error: SharedError }
  /** The shards or recipes didn't load (the calculator's own failure, not the link's). */
  | { kind: "failed"; error: Error }
  | { kind: "open"; session: SharedSession; title: string };

/** The data the session reads: every shard (display + internal ids, names) and the recipes its pins name. */
const loadData = async () => {
  const service = DataService.getInstance();
  const [shards, fusion] = await Promise.all([service.loadShards(), service.loadFusionJson()]);
  // buildData's recipe half reads no params (the engine's own data does the same); the pins become these recipe objects.
  return { shards, recipes: buildData(fusion, {}, DEFAULT_CALCULATION_PARAMS).recipes };
};

/**
 * The session without the link's farm / buy pins that its own settings give no direct source (engine/pins.ts; counted with
 * the pins that no longer work). Needs the rates and, on Normal, the Bazaar prices the calculation loads anyway (cached);
 * when they don't load, the session as it is (the engine skips such pins too).
 */
const leaveOutSourcelessPins = async (session: SharedSession): Promise<SharedSession> => {
  if (!session.state.pins.some((pin) => pin.recipe === null)) return session;
  try {
    const service = DataService.getInstance();
    const { form, customRates, customPrices } = session.state;
    const [fusion, defaultRates, params] = await Promise.all([
      service.loadFusionJson(),
      service.loadDefaultRates(),
      // The link's own overlays, never the viewer's (as the view runs it: CalculatorShell's session mode).
      buildCalculationParams(form, customRates ?? {}, customPrices ?? new Map()),
    ]);
    const shards = shardTable(fusion, defaultRates, params);
    return withoutSourcelessPins(session, (shardId) => hasDirectSource(shards, shardId, params));
  } catch {
    return session;
  }
};

/** The tab title once the link is open: what the Pages Function writes ("1x Tiamat | SkyShards"), counting what was left out. */
const titleOf = (session: SharedSession, nameOf: ReadonlyMap<string, string>): string => {
  const { newer, named, unnamed } = session.dropped;
  const shown = session.state.targets.map((target) => ({ name: nameOf.get(target.shard) ?? target.shard, quantity: target.quantity }));
  return `${cardTitle(shown, newer + named.length + unnamed)} | SkyShards`;
};

const openLink = async (pathname: string, inline: InlineShare | null): Promise<View> => {
  const route = shareRouteFrom(pathname);
  const plan = route ? shareLoadPlan(route, inline) : ({ kind: "error", error: sharedError("malformed") } as const);
  const loaded = await loadShareCode(plan);
  if (!loaded.ok) return { kind: "error", error: loaded.error };
  // A code this build can't read is an error before the 6 MB of fusion data are worth loading.
  const decoded = decodeShare(loaded.code);
  if (!decoded.ok) return { kind: "error", error: sharedError(decoded.reason) };
  let data: Awaited<ReturnType<typeof loadData>>;
  try {
    data = await loadData();
  } catch (error) {
    return { kind: "failed", error: error instanceof Error ? error : new Error(String(error)) };
  }
  const opened = openShare(loaded.code, data.shards, data.recipes, __SHARE_DATA_VERSION__, loaded.id ? { id: loaded.id } : {});
  if (!opened.ok) return { kind: "error", error: opened.error };
  const session = await leaveOutSourcelessPins(opened.session);
  return { kind: "open", session, title: titleOf(session, new Map(data.shards.map((shard) => [shard.id, shard.name]))) };
};

/** One link: loads it once (again on Try again) and shows what it leads to. */
const SharedLink = ({ pathname }: { pathname: string }) => {
  // The Function's inline payload belongs to the page load: read it once (the plan trusts it only for its own id).
  const [inline] = useState(() => readInlineShare(document));
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>({ kind: "loading" });

  useEffect(() => {
    let live = true;
    void openLink(pathname, inline).then((next) => {
      if (live) setView(next);
    });
    return () => {
      live = false;
    };
  }, [pathname, inline, attempt]);

  const retry = () => {
    setView({ kind: "loading" });
    setAttempt((n) => n + 1);
  };

  // Never indexed (the Function says so too); the open link's own title, as the Function writes it.
  usePageHead({ title: view.kind === "open" ? view.title : null, canonical: null, noindex: true });

  switch (view.kind) {
    case "loading":
      return <SharedLoadingView />;
    case "error":
      return <SharedErrorView error={view.error} onRetry={retry} />;
    case "failed":
      return (
        <div data-shared-view="failed" className="max-w-xl space-y-3 pt-1 pb-6">
          <h1 className="text-hero text-fg max-sm:text-title">Calculator</h1>
          <ErrorResults error={view.error} onRetry={retry} />
        </div>
      );
    case "open":
      return (
        <div data-shared-view="open">
          <CalculatorShell shared={view.session} />
        </div>
      );
  }
};

/** The page for /c/* and /s/*: a new link (another path) starts over. */
export const SharedCalculatorPage = () => {
  const { pathname } = useLocation();
  return <SharedLink key={pathname} pathname={pathname} />;
};
