import type { ReactNode } from "react";
import { Bone, EmptyState, ErrorState, LinkButton } from "../../components/ui";
import { PRICE_SOURCE_LABEL, type PriceKind } from "./model";

// The page's states (NOTES; patterns.md "States"): bones while loading (the table's shape, or the phone list's), an
// ErrorState + Retry when the shards didn't load (never the empty state for an error), one problem row when the Bazaar is
// down in price mode (prices "–", never 0), and the empty state naming the filters with Clear filters.

/** The table's widths of the bone columns (%). */
const BONE_COLUMNS = [34, 14, 10, 10, 24];

/** The table (head + 12 rows) or the phone list (6 rows) while the shards load. */
export const TableBones = ({ phone }: { phone: boolean }) => (
  <div role="status" aria-label="Loading shards" data-shards-bones className="animate-pulse motion-reduce:animate-none">
    {phone ? (
      Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex min-h-16 items-center gap-3 border-t border-line px-2 py-2.5">
          <div className="flex-1 space-y-1.5">
            <Bone className="h-4 w-32" />
            <Bone className="h-3 w-44" />
          </div>
          <Bone className="h-11 w-28 rounded-control" />
        </div>
      ))
    ) : (
      <>
        <div className="flex h-8 items-center gap-4 border-b border-line px-2">
          {BONE_COLUMNS.map((width, i) => (
            <Bone key={i} className="h-2.5" style={{ width: `${width}%` }} />
          ))}
        </div>
        {Array.from({ length: 12 }, (_, row) => (
          <div key={row} className="flex h-11 items-center gap-4 border-b border-line px-2">
            {BONE_COLUMNS.map((width, i) => (
              <Bone key={i} className={i === 0 ? "h-4" : i === BONE_COLUMNS.length - 1 ? "h-8 rounded-control" : "h-3"} style={{ width: `${width}%` }} />
            ))}
          </div>
        ))}
      </>
    )}
  </div>
);

export const LoadError = ({ onRetry }: { onRetry: () => void }) => (
  <ErrorState
    title="Could not load the shards."
    message="The shard list or the default rates didn't load. Your own numbers are safe."
    onRetry={onRetry}
    retryLabel="Retry"
  />
);

/** Price mode with the Bazaar unreachable: said once, above the rows; prices show "–", never 0 (Ironmen never fetch). */
export const BazaarDown = ({ source, onRetry }: { source: PriceKind; onRetry: () => void }) => (
  <ErrorState
    title="Couldn't load Bazaar prices."
    message={`Live ${PRICE_SOURCE_LABEL[source]} prices show – until they load. Your own prices still apply.`}
    onRetry={onRetry}
    retryLabel="Retry"
  />
);

/**
 * Every shard hidden: "No shard matches “zzqx” · Legendary · Fuse · Changed." + Clear filters; with Changed on and nothing
 * changed here, `nothing` ("Nothing changed in Instant Buy prices.") and the other modes' changes as links (`others`).
 */
export const NoMatch = ({ words, nothing, others, onClear }: { words: string[]; nothing?: string; others?: ReactNode; onClear: () => void }) => (
  <EmptyState title="No Shards Found" className="min-h-56">
    <p>{nothing ?? `No shard matches ${words.join(" · ")}.`}</p>
    {others && <div className="mt-1 flex justify-center">{others}</div>}
    <LinkButton className="mt-2 pointer-coarse:min-h-11" onClick={onClear}>
      Clear filters
    </LinkButton>
  </EmptyState>
);
