import { useEffect, useMemo, useState } from "react";
import { requestView } from "../../../components/profit/profitClient";
import type { TableView, ViewQuery } from "../../../components/profit/tableView";
import type { Loaded } from "../../../components/profit/types";

// One view of a table from the profit worker (P6.2: rows are built, filtered and sorted there, never on the main thread).
// Each caller asks on its own `channel` ("table", "headline", "bestPath", …): the worker answers only the newest view per
// channel, so views asked at once for different purposes don't skip each other, and typing never queues a rebuild per
// keystroke. The last answer stays on screen while the next is worked out (the rows never blank).

/** `query` null: nothing to ask (the view isn't shown). */
export const useWorkerView = <R>(loaded: Loaded | null, query: ViewQuery | null, channel: string): TableView<R> | null => {
  const [answer, setAnswer] = useState<TableView<R> | null>(null);
  useEffect(() => {
    if (!loaded || !query) return;
    let current = true;
    requestView(loaded, query, channel)
      .then((view) => {
        // null = a newer view on this channel replaced it (that one answers).
        if (current && view) setAnswer(view as TableView<R>);
      })
      .catch((error: unknown) => console.error(error));
    return () => {
      current = false;
    };
  }, [loaded, query, channel]);
  return query && answer && answer.tab === query.tab ? answer : null;
};

/** A ViewQuery that keeps its identity while its parts don't change (so the effect above asks once per change). */
export const useViewQuery = (query: ViewQuery | null): ViewQuery | null => {
  const { tab, settings, query: text, onlyProfitable, minVolume, maxSpreadPercent, limit } = query ?? ({} as Partial<ViewQuery>);
  const column = query?.sort?.column;
  const direction = query?.sort?.direction;
  const off = query === null;
  return useMemo(
    () =>
      off || !tab || !settings
        ? null
        : {
            tab,
            settings,
            query: text ?? "",
            onlyProfitable: onlyProfitable ?? true,
            minVolume: minVolume ?? 0,
            maxSpreadPercent: maxSpreadPercent ?? 0,
            sort: column && direction ? { column, direction } : undefined,
            limit: limit ?? 25,
          },
    [off, tab, settings, text, onlyProfitable, minVolume, maxSpreadPercent, column, direction, limit],
  );
};
