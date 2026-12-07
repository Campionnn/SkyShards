import { useMemo } from "react";
import { ShardSheetContext, insideSheet, type ShardSheetApi } from "./sheetContext";
import { useShardIndex } from "./sheetHooks";
import { SheetDialog } from "./SheetDialog";
import { SheetPeek } from "./SheetPeek";
import { useShardSheetData } from "./useShardSheetData";

/**
 * The open sheet's data and presentation (loaded on demand by ShardSheetProvider). Shard names inside it swap the sheet
 * in place (Back returns).
 */
export const SheetHost = ({ api, peekAnchor, onAllDetails }: { api: ShardSheetApi; peekAnchor: HTMLElement | null; onAllDetails: () => void }) => {
  const data = useShardSheetData(api.isOpen ? (api.current?.query ?? null) : null);
  const index = useShardIndex();
  const inside = useMemo(() => insideSheet(api), [api]);
  if (!api.isOpen || !api.current) return null;
  return (
    <ShardSheetContext.Provider value={inside}>
      {peekAnchor ? (
        <SheetPeek data={data} index={index} anchor={peekAnchor} onClose={api.close} onAllDetails={onAllDetails} />
      ) : (
        <SheetDialog data={data} index={index} api={api} />
      )}
    </ShardSheetContext.Provider>
  );
};
