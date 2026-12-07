import { Suspense, lazy, type ComponentType, type LazyExoticComponent } from "react";
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from "react-router-dom";
import { Layout, ToastProvider } from "./components";
import { ContextMenuProvider } from "./components/ui/ContextMenu";
import { CalculatorStateProvider, RecipeStateProvider } from "./context";
// The provider file, not the barrel: the sheet itself loads on demand.
import { ShardSheetProvider } from "./features/shard/ShardSheetProvider";
import { usePageTitle, useShardIconPreload } from "./hooks";

const CalculatorPage = lazy(() => import("./pages/CalculatorPage").then((m) => ({ default: m.CalculatorPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const RecipePage = lazy(() => import("./pages/RecipePage").then((m) => ({ default: m.RecipePage })));
const ProfitPage = lazy(() => import("./pages/ProfitPage").then((m) => ({ default: m.ProfitPage })));
const FusionGraphPage = lazy(() => import("./pages/FusionGraphPage").then((m) => ({ default: m.FusionGraphPage })));
const GuidePage = lazy(() => import("./pages/GuidePage").then((m) => ({ default: m.GuidePage })));
const AboutPage = lazy(() => import("./pages/AboutPage").then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import("./pages/ContactPage").then((m) => ({ default: m.ContactPage })));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy").then((m) => ({ default: m.PrivacyPolicy })));
const DiscordRedirect = lazy(() => import("./pages/DiscordRedirect").then((m) => ({ default: m.DiscordRedirect })));
const ShardPage = lazy(() => import("./features/shard/ShardPage").then((m) => ({ default: m.ShardPage })));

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
  { path: "about", Page: AboutPage },
  { path: "contact", Page: ContactPage },
  { path: "privacy-policy", Page: PrivacyPolicy },
  { path: "client-privacy-policy", Page: PrivacyPolicy },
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
  [
    { path: "/", element: <RootLayout />, children: [...pageRoutes, ...redirectRoutes, ...devLocalRoutes] },
    { path: "*", element: <Navigate to="/" replace /> },
  ],
  { basename },
);

export const App = () => <RouterProvider router={router} />;
