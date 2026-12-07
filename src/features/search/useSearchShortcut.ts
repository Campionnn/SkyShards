import { useEffect, useRef } from "react";

// The global search's keyboard shortcuts (connected-site S-LINK-08): Ctrl+K / Cmd+K anywhere, and "/" when not typing
// in a field (Greenhouse's WikiSearch rule). The key filter is pure so it can be tested without a DOM.

/** What the filter reads from a keydown event (a KeyboardEvent fits). */
export interface ShortcutKeyEvent {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

/** For `aria-keyshortcuts` on the field or its trigger. */
export const SEARCH_KEYSHORTCUTS = "Control+K Meta+K /";

/** Input types that take no typing: "/" on a focused checkbox or button still opens the search. */
const NON_TEXT_INPUTS: ReadonlySet<string> = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);
const TEXT_ROLES: ReadonlySet<string> = new Set(["textbox", "searchbox"]);

/** Whether keys pressed in `target` type text: a text input, a textarea, a select (type-ahead) or editable content. */
export const isTypingTarget = (target: unknown): boolean => {
  if (!target || typeof target !== "object") return false;
  const element = target as { tagName?: unknown; type?: unknown; isContentEditable?: unknown; getAttribute?: unknown };
  if (element.isContentEditable === true) return true;
  const tag = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NON_TEXT_INPUTS.has(typeof element.type === "string" ? element.type.toLowerCase() : "text");
  const role = typeof element.getAttribute === "function" ? (element.getAttribute as (name: string) => unknown).call(target, "role") : null;
  return typeof role === "string" && TEXT_ROLES.has(role.toLowerCase());
};

/**
 * Which shortcut the key is, repeats included (the hook still blocks the browser's own Ctrl+K on them), or null.
 * Ctrl+K / Cmd+K counts anywhere, even in a field (nobody types it); with Shift or Alt it doesn't (Firefox's Ctrl+Shift+K
 * is its console, AltGr is Ctrl+Alt on Windows). On a non-Latin layout the physical K key counts. "/" counts outside
 * fields only, with Shift (some layouts need it) or AltGr, but not with Ctrl, Cmd or Alt alone.
 */
export const searchShortcutKind = (event: ShortcutKeyEvent, target: unknown = null): "mod-k" | "slash" | null => {
  if (event.isComposing || event.defaultPrevented) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    return key === "k" || (event.code === "KeyK" && !/^[a-z]$/.test(key)) ? "mod-k" : null;
  }
  const altGraph = !!event.ctrlKey && !!event.altKey;
  const plain = !event.ctrlKey && !event.altKey;
  return key === "/" && !event.metaKey && (plain || altGraph) && !isTypingTarget(target) ? "slash" : null;
};

/** Whether this keydown should open the search: a shortcut, and not a held key's repeat. */
export const isSearchShortcut = (event: ShortcutKeyEvent, target: unknown = null): boolean => !event.repeat && searchShortcutKind(event, target) !== null;

/** The key hint to show: "⌘ K" on Apple devices, "Ctrl K" elsewhere (pass `navigator.platform` or the UA-CH platform). */
export const searchShortcutKeys = (platform: string): readonly [string, string] => (/mac|iphone|ipad|ipod/i.test(platform) ? ["⌘", "K"] : ["Ctrl", "K"]);

export interface SearchShortcutOptions {
  /** Listen only while true (default true): e.g. off while a modal dialog owns the keyboard. */
  enabled?: boolean;
}

/**
 * Calls `onShortcut` (focus the field / open the panel) on Ctrl+K, Cmd+K or "/" anywhere on the page, and prevents the
 * browser's default (Ctrl+K focuses its own search box). A held key calls it once. A key some other handler already
 * prevented is left alone. One listener on `window`, removed on unmount.
 */
export const useSearchShortcut = (onShortcut: (event: KeyboardEvent) => void, { enabled = true }: SearchShortcutOptions = {}): void => {
  const handler = useRef(onShortcut);
  useEffect(() => {
    handler.current = onShortcut;
  }, [onShortcut]);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (searchShortcutKind(event, event.target) === null) return;
      event.preventDefault();
      if (!event.repeat) handler.current(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
};
