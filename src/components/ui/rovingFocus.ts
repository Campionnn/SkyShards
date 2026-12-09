import { useRef, type KeyboardEvent } from "react";

// One Tab stop for a list or a tree (docs/design-system/components.md "useRovingFocus"; WAI-ARIA tree pattern; the
// Calculator mockup's tree/nav.ts): the active item has tabIndex 0, the rest -1, and the keys move focus among the visible
// items. ↑ ↓ move (no wrap), Home / End jump, → expands a closed item or goes to its first child, ← collapses an open item or
// goes to its parent, Enter activates, Space toggles (or activates a leaf), Escape is the caller's (`onEscape`). Focus
// follows the active item. The key → action rules are pure (`rovingKeyAction`, unit-tested in rovingFocus.test.ts).

export interface RovingTree {
  /** The visible items, top to bottom. */
  ids: readonly string[];
  isExpandable?: (id: string) => boolean;
  isExpanded?: (id: string) => boolean;
  /** The parent item's id (null at the top level, or in a flat list). */
  parentOf?: (id: string) => string | null;
}

export type RovingAction =
  | { kind: "focus"; id: string }
  | { kind: "expand"; id: string }
  | { kind: "collapse"; id: string }
  | { kind: "activate"; id: string }
  | { kind: "space"; id: string }
  | { kind: "escape"; id: string };

/** What `key` does on the item `id`, or null when it isn't the list's key (or has nothing to do there). */
export const rovingKeyAction = (key: string, tree: RovingTree, id: string): RovingAction | null => {
  const { ids } = tree;
  const at = ids.indexOf(id);
  if (at < 0) return null;
  const expandable = tree.isExpandable?.(id) ?? false;
  const expanded = expandable && (tree.isExpanded?.(id) ?? false);
  switch (key) {
    case "ArrowDown":
      return at + 1 < ids.length ? { kind: "focus", id: ids[at + 1] } : null;
    case "ArrowUp":
      return at > 0 ? { kind: "focus", id: ids[at - 1] } : null;
    case "Home":
      return at > 0 ? { kind: "focus", id: ids[0] } : null;
    case "End":
      return at < ids.length - 1 ? { kind: "focus", id: ids[ids.length - 1] } : null;
    case "ArrowRight": {
      if (!expandable) return null;
      if (!expanded) return { kind: "expand", id };
      const next = ids[at + 1];
      return next !== undefined && tree.parentOf?.(next) === id ? { kind: "focus", id: next } : null;
    }
    case "ArrowLeft": {
      if (expanded) return { kind: "collapse", id };
      const parent = tree.parentOf?.(id) ?? null;
      return parent !== null && ids.includes(parent) ? { kind: "focus", id: parent } : null;
    }
    case "Enter":
      return { kind: "activate", id };
    case " ":
      return { kind: "space", id };
    case "Escape":
      return { kind: "escape", id };
    default:
      return null;
  }
};

/** The item that holds the Tab stop: `activeId` while it is visible, else the first item. */
export const rovingStop = (ids: readonly string[], activeId: string | null): string | null =>
  activeId !== null && ids.includes(activeId) ? activeId : (ids[0] ?? null);

export interface RovingFocusOptions extends RovingTree {
  /** The last focused / clicked item (the caller keeps it). */
  activeId: string | null;
  onActiveChange: (id: string) => void;
  onExpand?: (id: string) => void;
  onCollapse?: (id: string) => void;
  /** Enter (open the inspector, follow the link). */
  onActivate?: (id: string) => void;
  /** Space; default: toggle an expandable item, else activate. */
  onSpace?: (id: string) => void;
  /** Escape; return false to let it bubble (nothing to close). Without it Escape bubbles. */
  onEscape?: (id: string) => boolean | void;
}

export interface RovingItemProps {
  tabIndex: 0 | -1;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  onFocus: () => void;
  ref: (el: HTMLElement | null) => void;
  "data-roving-id": string;
}

/**
 * Wires items for one Tab stop: spread `getItemProps(id)` on each item (a `role="treeitem"` row, a step button). Only keys
 * pressed on the item itself count (not in a field inside it), and none with Ctrl / Alt / Meta (Shift+F10 stays the context
 * menu's). `focusItem(id)` focuses an item and scrolls it into view (after closing an inspector, say).
 */
export const useRovingFocus = (options: RovingFocusOptions) => {
  const { ids, activeId, onActiveChange, onExpand, onCollapse, onActivate, onSpace, onEscape, isExpandable, isExpanded } = options;
  const elements = useRef(new Map<string, HTMLElement>());
  const refs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const stop = rovingStop(ids, activeId);

  const focusItem = (id: string) => {
    const el = elements.current.get(id);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest" });
  };

  const refFor = (id: string) => {
    let ref = refs.current.get(id);
    if (!ref) {
      ref = (el) => {
        if (el) elements.current.set(id, el);
        else elements.current.delete(id);
      };
      refs.current.set(id, ref);
    }
    return ref;
  };

  const onKeyDown = (id: string) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const action = rovingKeyAction(e.key, options, id);
    if (!action) return;
    if (action.kind === "escape") {
      if (!onEscape || onEscape(id) === false) return;
    } else if (action.kind === "focus") {
      onActiveChange(action.id);
      focusItem(action.id);
    } else if (action.kind === "expand") onExpand?.(id);
    else if (action.kind === "collapse") onCollapse?.(id);
    else if (action.kind === "activate") onActivate?.(id);
    else if (onSpace) onSpace(id);
    else if (isExpandable?.(id)) (isExpanded?.(id) ? onCollapse : onExpand)?.(id);
    else onActivate?.(id);
    e.preventDefault();
    e.stopPropagation();
  };

  const getItemProps = (id: string): RovingItemProps => ({
    tabIndex: id === stop ? 0 : -1,
    onKeyDown: onKeyDown(id),
    onFocus: () => {
      if (id !== activeId) onActiveChange(id);
    },
    ref: refFor(id),
    "data-roving-id": id,
  });

  return { getItemProps, focusItem, activeId: stop };
};
