import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Navigation } from "./Navigation";
import { ErrorBoundary } from "./ErrorBoundary";
import { GreenhouseCallout } from "./GreenhouseCallout";
import { useFirstRunPending } from "../../features/profile";
import { ManageInventoryHost } from "../../features/profile/ManageInventoryHost";
import { ImportHost } from "../../features/import/HypixelImportHost";
import { RateReportHost } from "../../features/rates/RateReportHost";
import { dismissGreenhousePromo, isGreenhousePromoDismissed } from "../../utilities";
import { useBottomAdInset } from "../../hooks";
import { DISCORD_PATH } from "../../seo/routes";

const FOOTER_LINK = "focus-ring rounded-inner text-fg-muted transition-colors duration-(--duration-hover) hover:text-fg";

const FOOTER_EXTERNAL = [
  { href: "https://github.com/Campionnn/SkyShards", label: "GitHub" },
  { href: DISCORD_PATH, label: "Discord" },
] as const;

const FOOTER_PAGES = [
  { to: "/about", label: "About" },
  // About + Contact are one page (D8, S7): the label stays, it opens the Contact section.
  { to: "/about#contact", label: "Contact" },
  { to: "/privacy-policy", label: "Privacy Policy" },
] as const;

export const Layout = () => {
  const location = useLocation();
  // `--ad-bottom`: fixed bottom UI docks above Mediavine's adhesion ad instead of under it.
  useBottomAdInset();
  const [promoDismissed, setPromoDismissed] = useState(isGreenhousePromoDismissed);
  const firstRunPending = useFirstRunPending();

  // The fusion graph hosts a React Flow canvas that needs the full width, so it skips the ad columns
  // (decision D3 may move it into the frame with an "Expand" workspace). Ad-blocker users are handled
  // in index.html, which sets `html.ads-blocked`; CSS collapses the ad slots (src/index.css) on first
  // paint, without a React re-render or layout shift.
  const isFullBleed = location.pathname.replace(/\/+$/, "").endsWith("/fusion-lines");

  // The Greenhouse promo (S-YOU-04): a callout at the top of every page, under the ad band (above it, it read as an ad),
  // until this version is closed. On the calculator's first visit it waits until the profile is chosen (the first-run card
  // comes first).
  const onCalculator = location.pathname.replace(/\/+$/, "") === "";
  const showPromo = !promoDismissed && !(firstRunPending && onCalculator);
  const promo = showPromo && (
    <GreenhouseCallout
      onDismiss={() => {
        dismissGreenhousePromo();
        setPromoDismissed(true);
      }}
    />
  );

  const page = (
    <ErrorBoundary>
      <Outlet key={location.pathname} />
    </ErrorBoundary>
  );

  return (
    // `--bar-inset`: while a phone bottom bar (MobileActionBar) is up, the page (footer included) ends above it and the ad.
    // A column at least a screen tall whose main grows, so a short page (About, Not found) keeps the footer at the bottom.
    <div className="flex min-h-screen flex-col bg-surface-page pb-[var(--bar-inset,0px)]">
      <Navigation />
      <main className="flex-1 px-3 lg:px-4 py-3">
        {isFullBleed ? (
          <>
            {promo}
            {page}
          </>
        ) : (
          // Reserved ad slots (Mediavine targets the pn-* classes). .pn-content is a size container:
          // page shells use @container variants, because the column is narrower than the window.
          <div className="pn-page">
            <div className="pn-left" aria-hidden />
            <div className="pn-content">
              <div className="max-w-screen-2xl mx-auto w-full">
                <div className="pn-leaderboard" />
                {promo}
                {page}
              </div>
            </div>
            <aside className="pn-sidebar" aria-label="Advertisement" />
          </div>
        )}
      </main>

      {/* The header chip's Manage Inventory on pages without their own (the calculator opens its own). */}
      <ManageInventoryHost />
      <ImportHost />
      {/* "Report your rate" (D16): lazy; reopens after a Discord login with the draft. */}
      <RateReportHost />

      {/* One wrapping line: credit on the left, links on the right, on the same frame as the header. */}
      <footer className="mt-10 border-t border-line px-1 lg:px-4">
        <div className="pn-header">
          <div className="pn-content">
            <div className="mx-auto flex w-full max-w-screen-2xl flex-wrap items-center gap-x-5 gap-y-1.5 py-4 max-lg:px-2 text-secondary text-fg-meta">
              <span className="mr-auto">Made by Campion and xKapy · Thanks to MegaMew14, HsFearless, MaxLunar, and WhatYouThing for the data</span>
              {/* The links wrap as one group, so a narrow column never splits them across lines. */}
              <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                {FOOTER_EXTERNAL.map(({ href, label }) => (
                  <a key={href} href={href} target="_blank" rel="noopener noreferrer" className={FOOTER_LINK}>
                    {label}
                  </a>
                ))}
                {FOOTER_PAGES.map(({ to, label }) => (
                  <Link key={to} to={to} className={FOOTER_LINK}>
                    {label}
                  </Link>
                ))}
                <span>© {new Date().getFullYear()} SkyShards</span>
              </nav>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
