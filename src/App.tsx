import { Suspense, lazy, type ComponentType, type LazyExoticComponent } from "react";
import { createBrowserRouter, RouterProvider, type RouteObject } from "react-router-dom";
import { Layout, ToastProvider } from "./components";
import { ContextMenuProvider } from "./components/ui/ContextMenu";
import { CalculatorStateProvider, RecipeStateProvider } from "./context";
// The provider file, not the barrel: the sheet itself loads on demand.
import { ShardSheetProvider } from "./features/shard/ShardSheetProvider";
import { usePageTitle, useShardIconPreload } from "./hooks";
import { SHARE_ROUTE_PATTERNS } from "./seo/routes";

const CalculatorPage = lazy(() => import("./pages/CalculatorPage").then((m) => ({ default: m.CalculatorPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const RecipePage = lazy(() => import("./pages/RecipePage").then((m) => ({ default: m.RecipePage })));
const ProfitPage = lazy(() => import("./pages/ProfitPage").then((m) => ({ default: m.ProfitPage })));
const FusionGraphPage = lazy(() => import("./pages/FusionGraphPage").then((m) => ({ default: m.FusionGraphPage })));
// The content pages (S7): their text is src/content/*.md, compiled at build (features/content).
const GuidePage = lazy(() => import("./features/content/GuidePage").then((m) => ({ default: m.GuidePage })));
const AboutPage = lazy(() => import("./features/content/AboutPage").then((m) => ({ default: m.AboutPage })));
const PrivacyPage = lazy(() => import("./features/content/PrivacyPage").then((m) => ({ default: m.PrivacyPage })));
const NotFoundPage = lazy(() => import("./features/content/NotFoundPage").then((m) => ({ default: m.NotFoundPage })));
const DiscordRedirect = lazy(() => import("./pages/DiscordRedirect").then((m) => ({ default: m.DiscordRedirect })));
const ShardPage = lazy(() => import("./features/shard/ShardPage").then((m) => ({ default: m.ShardPage })));
// The Discord login's return page (D16 rate reports): noindex, not in the sitemap.
const AuthCallbackPage = lazy(() => import("./features/auth/AuthCallbackPage").then((m) => ({ default: m.AuthCallbackPage })));
const SharedCalculatorPage = lazy(() => import("./features/share/SharedCalculatorPage").then((m) => ({ default: m.SharedCalculatorPage })));

const LoadingSpinner = () => (
  <div className="flex items-center justify-center py-12">
    <div className="w-6 h-6 border-2 border-purple-500/20 border-t-purple-500 rounded-full animate-spin" />
  </div>
);

const RootLayout = () => {
  usePageTitle();
  useShardIconPreload();

  return (
    <CalculatorStateProvider>
      <RecipeStateProvider>
        <ToastProvider>
          {/* Right-click menus and the shard sheet work on every page (any shard name opens it). */}
          <ContextMenuProvider>
            <ShardSheetProvider>
              <Layout />
            </ShardSheetProvider>
          </ContextMenuProvider>
        </ToastProvider>
      </RecipeStateProvider>
    </CalculatorStateProvider>
  );
};

/** Every page is code-split. A page without a path is the index route. */
const PAGES: Array<{ path?: string; Page: LazyExoticComponent<ComponentType> }> = [
  { Page: CalculatorPage },
  { path: "shards", Page: SettingsPage },
  // One page per shard (D9): not a SITE_ROUTES entry; its static pages come from fusion-data (src/seo/shardPages.ts).
  { path: "shards/:slug", Page: ShardPage },
  { path: "recipes", Page: RecipePage },
  { path: "fusion-lines", Page: FusionGraphPage },
  { path: "profits", Page: ProfitPage },
  { path: "guide", Page: GuidePage },
  // About holds the contact section (D8); /contact is a redirect to /about#contact (LEGACY_REDIRECTS).
  { path: "about", Page: AboutPage },
  { path: "privacy-policy", Page: PrivacyPage },
  // Advertisers' link: on Cloudflare the standalone page written from privacy.md is served; in the app, the same page.
  { path: "client-privacy-policy", Page: PrivacyPage },
  // Where SkyShards-API's Discord login comes back (#token=… or #auth_error=…): stores the token and returns.
  { path: "auth/callback", Page: AuthCallbackPage },
];

const pageRoutes: RouteObject[] = PAGES.map(({ path, Page }) => {
  const element = (
    <Suspense fallback={<LoadingSpinner />}>
      <Page />
    </Suspense>
  );
  return path ? { path, element } : { index: true, element };
});

/** Short links that leave the site. Not in PAGES: they are not pages and have no SITE_ROUTES entry. */
const redirectRoutes: RouteObject[] = [
  {
    path: "discord",
    element: (
      <Suspense fallback={<LoadingSpinner />}>
        <DiscordRedirect />
      </Suspense>
    ),
  },
];

/**
 * Share links (S8): /c/<code> and /s/<id> open the calculator in a shared view (features/share). Every path under them,
 * like the Pages Function's patterns (SHARE_ROUTE_PATTERNS), so a cut-off link says what is wrong instead of "Page not
 * found". Not in PAGES: no SITE_ROUTES entry (the Function writes their head; the tab title is titleForPath's).
 */
const shareRoutes: RouteObject[] = SHARE_ROUTE_PATTERNS.map((pattern) => ({
  path: pattern.slice(1),
  element: (
    <Suspense fallback={<LoadingSpinner />}>
      <SharedCalculatorPage />
    </Suspense>
  ),
}));

/**
 * Anything else, inside the layout: an old URL goes on to its new place (LEGACY_REDIRECTS: in the dev server and on
 * client-side navigation, which never reach Cloudflare's _redirects); a path that is no page shows "Page not found" with
 * noindex (Cloudflare serves it from 404.html with a 404 status).
 */
const notFoundRoute: RouteObject = {
  path: "*",
  element: (
    <Suspense fallback={<LoadingSpinner />}>
      <NotFoundPage />
    </Suspense>
  ),
};

// Local-only dev pages (e.g. the /design gallery): files in src/dev-local/ (not in git) that export
// `path` and a default component. Dev builds only; production never bundles them. Not in PAGES.
const devLocalRoutes: RouteObject[] = import.meta.env.DEV
  ? Object.values(import.meta.glob<{ path: string; default: ComponentType }>("./dev-local/*.tsx", { eager: true })).map((m) => ({
      path: m.path,
      element: <m.default />,
    }))
  : [];

// "/" normally; "/SkyShards/" for the GitHub Pages build (see vite.config.ts).
const basename = import.meta.env.BASE_URL.replace(/\/$/, "");

const router = createBrowserRouter(
  [{ path: "/", element: <RootLayout />, children: [...pageRoutes, ...redirectRoutes, ...shareRoutes, ...devLocalRoutes, notFoundRoute] }],
  {
    basename,
  },
);

export const App = () => <RouterProvider router={router} />;
