import { useCallback, useMemo, useState } from "react";
import type { Data, InventoryRecipeTree } from "../../../types/types";
import { collapseAllOf, collapsedIn, flattenTree, type TreeRow } from "./rows";

// The fold state of a read-only tree (StaticFusionTree): its rows and which are collapsed, with Expand All / Collapse All
// for the buttons its host draws. Everything starts open, and a new tree starts open again.

export interface StaticTree {
  rows: TreeRow[];
  collapsed: ReadonlySet<string>;
  toggle: (rowId: string) => void;
  expandAll: () => void;
  collapseAll: () => void;
}

const NO_ROWS: TreeRow[] = [];

/** `quantity`: what the root row shows (the shards the tree yields). */
export const useStaticTree = (tree: InventoryRecipeTree | null, quantity: number, data: Data): StaticTree => {
  const rows = useMemo(() => (tree ? flattenTree(tree, quantity, data) : NO_ROWS), [tree, quantity, data]);
  const [collapsedRows, setCollapsedRows] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [seenTree, setSeenTree] = useState(tree);
  if (tree !== seenTree) {
    setSeenTree(tree);
    setCollapsedRows(new Map());
  }
  const collapsed = useMemo(() => collapsedIn(rows, collapsedRows), [rows, collapsedRows]);
  const toggle = useCallback(
    (rowId: string) => {
      const row = rows.find((r) => r.id === rowId);
      if (!row?.hasChildren) return;
      setCollapsedRows((c) => {
        const next = new Map(c);
        if (collapsed.has(rowId)) next.delete(rowId);
        else next.set(rowId, row.shard);
        return next;
      });
    },
    [rows, collapsed],
  );
  const expandAll = useCallback(() => setCollapsedRows(new Map()), []);
  const collapseAll = useCallback(() => setCollapsedRows(collapseAllOf(rows)), [rows]);
  return { rows, collapsed, toggle, expandAll, collapseAll };
};
