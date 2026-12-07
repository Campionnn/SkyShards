import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { BodyPortal, cn, IconButton, Popover } from "../ui";
import { focusablesIn } from "../ui/contextMenuContext";
import { shardsLink } from "../../features/links";
// The files, not the search barrel: it also exports the search core, which loads on first use (searchLoader.ts).
import { CancelSearch, ShardSearchBox } from "../../features/search/ShardSearchBox";
import { prefetchSearch } from "../../features/search/searchLoader";
import { SEARCH_KEYSHORTCUTS, searchShortcutKeys, useSearchShortcut } from "../../features/search/useSearchShortcut";
import { useShardSheet } from "../../features/shard";
import type { Shard } from "../../types/types";
import type { SearchFit } from "./headerFit";

// The header's global shard search slot (connected-site S-LINK-08). Desktop: a field (288 / 224 / 176 px by fit tier)
// whose matches drop down under it; on a bar too narrow for a field (zoom), an icon that opens the field in a popover.
// Phones: an icon that opens a full-width field with Cancel at the top of the screen, the page dimmed behind it, all of
// it above the bottom ad. Ctrl+K / Cmd+K / "/" focus the field (or open it). A pick opens the shard's details (the
// ShardSheet dialog); without the sheet it falls back to the shard on the Shards page.

const SEARCH_CLASS: Record<Exclude<SearchFit, "icon">, string> = { l: "w-72", m: "w-56", s: "w-44" };

const shortcutKeys = searchShortcutKeys(typeof navigator === "undefined" ? "" : navigator.platform);

/** Something modal owns the keyboard (a dialog, the chip's phone sheet): the shortcut leaves it alone. */
const modalOpen = () => !!document.querySelector("dialog[open], [aria-modal='true']");

export const HeaderSearch = ({ fit, wide }: { fit: SearchFit; wide: boolean }) => {
  const sheet = useShardSheet();
  const navigate = useNavigate();
  /** The bar's field. */
  const [query, setQuery] = useState("");
  /** The phone panel / the narrow-bar popover: its text, null while closed. */
  const [panel, setPanel] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const panelField = useRef<HTMLInputElement>(null);
  const [icon, setIcon] = useState<HTMLButtonElement | null>(null);
  const asIcon = !wide || fit === "icon";
  const phonePanel = !wide && panel !== null;

  // The layout changed under an open panel (rotated, resized): close it.
  const [shape, setShape] = useState(`${wide}:${asIcon}`);
  if (shape !== `${wide}:${asIcon}`) {
    setShape(`${wide}:${asIcon}`);
    setPanel(null);
  }

  const closePanel = (refocus = true) => {
    setPanel(null);
    if (refocus) icon?.focus({ preventScroll: true });
  };

  /** Shows the panel and focuses its field inside the same tap, so the phone keyboard opens (audit-2 P1-1). */
  const openPanel = () => {
    prefetchSearch();
    flushSync(() => setPanel(""));
    panelField.current?.focus({ preventScroll: true });
  };

  const pick = (shard: Shard) => {
    // Focus returns to what the search started from: the field, or the icon that opened the panel.
    const returnFocus = asIcon ? icon : field.current;
    setQuery("");
    setPanel(null);
    if (sheet.available) sheet.openShard(shard.id, { returnFocus });
    else navigate(shardsLink({ q: shard.name }));
  };

  useSearchShortcut(() => {
    if (modalOpen()) return;
    prefetchSearch();
    if (!asIcon) field.current?.focus();
    else if (panel === null) openPanel();
    else panelField.current?.focus();
  });

  return (
    <>
      {asIcon ? (
        // A plain name tooltip (a native title: KitTooltip would add its code to every page for a zoomed-in bar).
        <IconButton
          ref={setIcon}
          variant="ghost"
          size="md"
          aria-label="Search shards"
          title={wide ? `Search shards (${shortcutKeys.join(" ")})` : undefined}
          aria-keyshortcuts={SEARCH_KEYSHORTCUTS}
          aria-haspopup="dialog"
          aria-expanded={panel !== null}
          onClick={() => (panel === null ? openPanel() : closePanel(false))}
          className={cn(wide && "border-line-strong", wide && panel !== null && "border-select/60 bg-select/10", !wide && "[&>svg]:size-5")}
        >
          <Search />
        </IconButton>
      ) : (
        <ShardSearchBox
          inputRef={field}
          query={query}
          onQuery={setQuery}
          onClose={() => setQuery("")}
          onPick={pick}
          className={SEARCH_CLASS[fit as Exclude<SearchFit, "icon">]}
          showKbd={fit !== "s"}
        />
      )}

      {phonePanel && (
        <PhoneSearch onClose={() => closePanel()}>
          <ShardSearchBox
            inputRef={panelField}
            query={panel ?? ""}
            onQuery={setPanel}
            onClose={() => closePanel()}
            onPick={pick}
            variant="panel"
            touch
            autoFocus
            showKbd={false}
            trailing={<CancelSearch onCancel={() => closePanel()} />}
          />
        </PhoneSearch>
      )}

      {/* Desktop, a bar too narrow for the field (zoom): the field opens under its icon. */}
      <Popover anchor={icon} open={wide && asIcon && panel !== null} onClose={() => setPanel(null)} label="Search shards" width={400} align="end">
        <div className="p-2">
          <ShardSearchBox
            inputRef={panelField}
            query={panel ?? ""}
            onQuery={setPanel}
            onClose={() => closePanel()}
            onPick={pick}
            variant="panel"
            autoFocus
            showKbd={false}
          />
        </div>
      </Popover>
    </>
  );
};

/**
 * Phones: the search takes the top of the screen, its matches run full width under the field, and the page behind is
 * dimmed; everything stops above the bottom ad (`--ad-bottom`). Modal: Tab stays inside, Escape and the scrim close it,
 * the page doesn't scroll behind it.
 */
const PhoneSearch = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const el = box.current;
    if (e.key !== "Tab" || !el) return;
    const controls = focusablesIn(el);
    if (!controls.length) return;
    const at = controls.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && at <= 0) {
      e.preventDefault();
      controls[controls.length - 1].focus();
    } else if (!e.shiftKey && (at === -1 || at === controls.length - 1)) {
      e.preventDefault();
      controls[0].focus();
    }
  };

  return (
    <BodyPortal>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Search shards"
        onKeyDown={onKeyDown}
        className="fixed inset-x-0 top-0 z-(--z-drawer) flex flex-col"
        style={{ bottom: "var(--ad-bottom, 0px)" }}
        data-phone-search
      >
        <div className="scrollbar-dark kit-fade-in max-h-full overflow-y-auto overscroll-contain border-b border-line bg-surface-panel px-2 pt-1 pb-2">
          {children}
        </div>
        <div aria-hidden className="kit-fade-in min-h-0 flex-1 bg-surface-page/70" onClick={onClose} />
      </div>
    </BodyPortal>
  );
};
