import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useLocation } from "react-router-dom";
import { ExternalLink, Menu, X } from "lucide-react";
import { ButtonLink, cn, Dropdown, IconButton, useSlidingIndicator } from "../ui";
import { DiscordIcon, GitHubIcon, KofiIcon } from "../ui/BrandIcons";
import { menuRowClass } from "../ui/contextMenuContext";
import { ProfileMenu } from "../../features/profile/ProfileMenu";
import { DISCORD_PATH, isSharePath } from "../../seo/routes";
import { HEADER_TIERS, headerTierFor } from "./headerFit";
import { HeaderSearch } from "./HeaderSearch";
import { useMediaQuery } from "./useMediaQuery";

// Site header (docs/design-system/patterns.md §0; connected-site S-YOU-02, S-LINK-08; approved mockup /mockup/profile).
// The wide frame (owner's pick 2026-12-06): with the ad rails (≥1280px, ads not blocked) the bar spans the content
// column and the 300px sidebar column, so the wordmark lines up with the content and the right group sits over the
// rail; below 1280px or with ads blocked the frame is one column, as before. Left: the gradient wordmark and the six
// page links (neutral, the current one with the select underline). Right, in a fixed order: the global shard search,
// the profile chip, Greenhouse ↗, More. The fit tier (headerFit.ts) comes from the room the bar leaves, so the header
// stays one row at every width. Below 1024px: wordmark, search icon, chip, and a menu button whose full-screen sheet
// keeps clear of the phone's bottom ad (--ad-bottom).

const NAV_ITEMS = [
  { path: "/", label: "Calculator" },
  { path: "/recipes", label: "Recipes" },
  { path: "/shards", label: "Shards" },
  { path: "/fusion-lines", label: "Fusion Lines" },
  { path: "/profits", label: "Profits" },
  // In the nav since S7 (decision D8), after the tools.
  { path: "/guide", label: "Guide" },
] as const;

const GREENHOUSE_URL = "https://greenhouse.skyshards.com";

// The "More" menu (and the phone sheet). The short link /discord 301s to the invite.
const MORE_LINKS = [
  { href: "https://github.com/Campionnn/SkyShards", label: "GitHub", Icon: GitHubIcon },
  { href: DISCORD_PATH, label: "Discord", Icon: DiscordIcon, title: "Join the SkyShards Discord" },
  { href: "https://ko-fi.com/skyshards", label: "Buy us a coffee!", Icon: KofiIcon },
] as const;

// The brand wordmark keeps its gradient: the owner's call (decision D2, 2026-12-05), the one gradient on the site.
// design-guard-ignore: brand wordmark (owner decision D2)
const WORDMARK_LOOK = "bg-gradient-to-r from-blue-400 via-purple-400 to-emerald-400 bg-clip-text text-transparent";

// Orbitron 900, as today (self-hosted: @font-face in src/index.css). Inline: the design guard reads `font-black` as the colour black.
const WORDMARK_FONT = { fontFamily: "Orbitron, monospace", fontWeight: 900 } as const;

/** The wide frame: columns 2–3 of the .pn-header grid (only a grid with the ad rails; a block otherwise, where this does nothing). */
const WIDE_FRAME: CSSProperties = { gridColumn: "2 / 4" };

const SHEET_ROW =
  "focus-ring-inset flex h-11 items-center gap-2 rounded-control px-3 text-body text-fg-muted transition-colors duration-(--duration-hover) hover:bg-surface-hover hover:text-fg";

export const Navigation = () => {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  /** The desktop bar (page links, field, popover); below it the phone bar. */
  const wide = useMediaQuery("(min-width: 1024px)");

  // A shared link (/c/…, /s/…) opens the calculator (in a shared view): Calculator is the current page there.
  const navPath = isSharePath(location.pathname) ? "/" : location.pathname;
  const currentPath = NAV_ITEMS.find((item) => item.path === navPath)?.path ?? null;
  // The underline slides from the old page to the new one (transform only, no motion under reduced
  // motion). Pages outside the nav (About, Privacy Policy, Not found) have none.
  const { box, bar, style } = useSlidingIndicator<HTMLElement>('[aria-current="page"]', 10, [currentPath, wide]);

  // The fit tier, from the bar's width and the left side's (wordmark + nav, which grow when the web fonts land). With
  // the rails the bar spans two grid columns and is not capped; otherwise it keeps the page's max width.
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [tier, setTier] = useState(0);
  const [railed, setRailed] = useState(false);
  useLayoutEffect(() => {
    if (!row) return;
    const fit = () => {
      const left = [row.children[0], row.children[1]].reduce((sum, el) => sum + ((el as HTMLElement | undefined)?.offsetWidth ?? 0), 0);
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      setTier(headerTierFor(row.clientWidth - left - gap * 2));
      const frame = row.closest(".pn-header");
      setRailed(!!frame && getComputedStyle(frame).display === "grid");
    };
    const ro = new ResizeObserver(fit);
    ro.observe(row);
    for (const el of [row.children[0], row.children[1]]) if (el) ro.observe(el);
    fit();
    return () => ro.disconnect();
  }, [row]);
  const fit = HEADER_TIERS[tier];

  // Close the sheet on navigation, on Escape and when the window grows past the phone layout.
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (wide) setOpen(false);
  }, [wide]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // The header is not sticky: if it is partly scrolled away, opening the sheet brings it (and its
  // close button) back into view, so the sheet sits right under it. The page behind doesn't scroll.
  const headerRef = useRef<HTMLElement>(null);
  const [sheetTop, setSheetTop] = useState(52);
  useLayoutEffect(() => {
    if (!open) return;
    const header = headerRef.current;
    if (header && header.getBoundingClientRect().top < 0) window.scrollTo({ top: window.scrollY + header.getBoundingClientRect().top, behavior: "instant" });
    setSheetTop(Math.max(0, header?.getBoundingClientRect().bottom ?? 52));
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => void (document.body.style.overflow = prev);
  }, [open]);

  return (
    // Open, the header (and its sheet) rises to the drawer layer, above sticky bars further down.
    <header ref={headerRef} className={cn("relative border-b border-line bg-surface-panel", open ? "z-(--z-drawer)" : "z-(--z-bar)")}>
      {/* Same frame as the page (Layout's <main> padding + the .pn-page grid + max-w-screen-2xl). */}
      <div className="px-1 lg:px-4">
        <div className="pn-header">
          <div className="pn-content" style={WIDE_FRAME}>
            <div
              ref={setRow}
              data-header-tier={wide ? tier : "phone"}
              className={cn("mx-auto flex h-13 w-full items-center gap-4 max-lg:px-2", railed ? "max-w-none" : "max-w-screen-2xl")}
            >
              <Link to="/" aria-label="SkyShards, home" className="hit-area focus-ring shrink-0 rounded-control">
                <span className={cn("text-hero tracking-wide", WORDMARK_LOOK)} style={WORDMARK_FONT}>
                  SkyShards
                </span>
              </Link>

              <nav ref={box} aria-label="Main" className="relative hidden h-full shrink-0 items-stretch gap-0.5 lg:flex">
                {NAV_ITEMS.map(({ path, label }) => {
                  const current = path === currentPath;
                  return (
                    <Link
                      key={path}
                      to={path}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "focus-ring-inset relative flex items-center whitespace-nowrap rounded-control px-2.5 text-body font-medium transition-colors duration-(--duration-hover)",
                        current ? "text-fg" : "text-fg-muted hover:text-fg",
                      )}
                    >
                      {label}
                    </Link>
                  );
                })}
                {style && currentPath && (
                  <span ref={bar} aria-hidden className="absolute -bottom-px left-0 h-0.5 rounded-full bg-select forced-colors:bg-[Highlight]" style={style} />
                )}
              </nav>

              {/* Fixed order: search, chip, Greenhouse, More (phones: search, chip, menu). */}
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                <HeaderSearch fit={fit.search} wide={wide} />
                <ProfileMenu fit={wide ? fit.chip : "profile"} phone={!wide} />

                {wide && fit.greenhouse && (
                  <ButtonLink href={GREENHOUSE_URL} newTab variant="ghost" size="md" className="border-line">
                    Greenhouse
                    <ExternalLink aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </ButtonLink>
                )}

                {wide && (
                  <Dropdown
                    label="More links"
                    look="plain"
                    align="end"
                    width={220}
                    button="More"
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-control px-2.5 text-body font-medium text-fg-muted transition-colors duration-(--duration-hover) hover:bg-surface-hover hover:text-fg"
                  >
                    {(close) => (
                      <>
                        {/* Greenhouse moves in here before the search shrinks below 224px (headerFit.ts). */}
                        {!fit.greenhouse && (
                          <a href={GREENHOUSE_URL} role="menuitem" target="_blank" rel="noopener noreferrer" onClick={close} className={menuRowClass()}>
                            <span className="size-5 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">Greenhouse</span>
                            <ExternalLink aria-hidden className="size-3 shrink-0 text-fg-meta" />
                          </a>
                        )}
                        {MORE_LINKS.map(({ href, label, Icon, ...rest }) => (
                          <a
                            key={href}
                            href={href}
                            role="menuitem"
                            target="_blank"
                            rel="noopener noreferrer"
                            title={"title" in rest ? rest.title : undefined}
                            onClick={close}
                            className={menuRowClass()}
                          >
                            <span className="grid size-5 shrink-0 place-items-center text-fg-muted">
                              <Icon className="size-3.5" />
                            </span>
                            <span className="min-w-0 flex-1 truncate">{label}</span>
                            <ExternalLink aria-hidden className="size-3 shrink-0 text-fg-meta" />
                          </a>
                        ))}
                      </>
                    )}
                  </Dropdown>
                )}

                {!wide && (
                  <IconButton
                    variant="ghost"
                    size="touch"
                    aria-label={open ? "Close menu" : "Open menu"}
                    aria-expanded={open}
                    aria-controls="site-menu"
                    onClick={() => setOpen((o) => !o)}
                    className="-mr-1"
                  >
                    {open ? <X /> : <Menu />}
                  </IconButton>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {open && (
        // Scrolls inside; its last links scroll clear of Mediavine's adhesion ad (`--ad-bottom`).
        <div
          id="site-menu"
          style={{ top: sheetTop, paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom, 0px) + var(--ad-bottom, 0px))" }}
          className="kit-fade-in fixed inset-x-0 bottom-0 overflow-y-auto overscroll-contain bg-surface-page px-3 pt-2 lg:hidden"
        >
          <nav aria-label="Main" className="flex flex-col">
            {NAV_ITEMS.map(({ path, label }) => {
              const current = path === currentPath;
              return (
                <Link
                  key={path}
                  to={path}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "focus-ring-inset relative flex h-12 items-center rounded-control px-3 text-title font-medium",
                    current ? "bg-surface-hover text-fg" : "text-fg-body",
                  )}
                >
                  {current && <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-select" />}
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="my-2 border-t border-line" />
          <div className="flex flex-col">
            <a href={GREENHOUSE_URL} target="_blank" rel="noopener noreferrer" className={SHEET_ROW}>
              Greenhouse <ExternalLink aria-hidden className="size-3.5" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            {MORE_LINKS.map(({ href, label, Icon, ...rest }) => (
              <a key={href} href={href} target="_blank" rel="noopener noreferrer" title={"title" in rest ? rest.title : undefined} className={SHEET_ROW}>
                <Icon className="size-4" />
                {label}
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </header>
  );
};
