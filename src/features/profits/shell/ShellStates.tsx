import { Package } from "lucide-react";
import { Bone, EmptyState, ErrorState, KitButton, LinkButton } from "../../../components/ui";
import { filteredEmptyText, HELP } from "./text";

// The page's states (approved mockup, spec §7): bones at the table's / list's sizes on the first load, the load error with
// Retry, the filters hiding every row, and Inventory without an inventory (ONE empty state with the import action).

/** Bone widths (% of the row) of the table's columns: the name wide, numbers narrow. */
const COLUMNS = [22, 12, 10, 9, 10, 9, 10, 9];

/** The table (desktop: the head row + 10 rows of 33 px) or the list (phone: 6 rows of 56 px) while the first answer loads. */
export const TableSkeleton = ({ phone }: { phone: boolean }) => (
  <div role="status" aria-label="Loading Bazaar prices" data-prf-skeleton className="animate-pulse motion-reduce:animate-none">
    {phone ? (
      Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex min-h-14 items-center gap-3 border-t border-line px-1 py-2.5">
          <Bone className="h-3 w-4" />
          <div className="flex-1 space-y-1.5">
            <Bone className="h-3.5 w-32" />
            <Bone className="h-3 w-44" />
          </div>
          <Bone className="h-4 w-14" />
        </div>
      ))
    ) : (
      <>
        <div className="flex h-8 items-center gap-4 border-b border-line px-2">
          {COLUMNS.map((width, i) => (
            <Bone key={i} className="h-2.5" style={{ width: `${width}%` }} />
          ))}
        </div>
        {Array.from({ length: 10 }, (_, row) => (
          <div key={row} className="flex h-[33px] items-center gap-4 border-b border-line px-2">
            {COLUMNS.map((width, i) => (
              <Bone key={i} className={i === 0 ? "h-4" : "h-3"} style={{ width: `${width}%` }} />
            ))}
          </div>
        ))}
      </>
    )}
  </div>
);

/** The headline line's place while loading. */
export const HeadlineBone = () => (
  <div className="flex min-h-7 animate-pulse items-center motion-reduce:animate-none">
    <Bone className="h-3.5 w-72 max-w-full" />
  </div>
);

/** Nothing loaded (today's text; the kit ErrorState with Retry instead of "Please try again later.", labels.md L58). */
export const LoadError = ({ onRetry }: { onRetry: () => void }) => (
  <ErrorState title="Could not load shard data or Bazaar prices." onRetry={onRetry} retryLabel="Retry" />
);

/** Every row hidden: what hides them (page-wide ones with their values), and Clear filters when the table's own are on. */
export const FilteredEmpty = ({ title, total, filters, onClear }: { title: string; total: number; filters: readonly string[]; onClear?: () => void }) => (
  <EmptyState title={title}>
    <p className="tabular-nums">{filteredEmptyText(total, filters)}</p>
    {onClear && (
      <LinkButton className="mt-2" onClick={onClear}>
        Clear filters
      </LinkButton>
    )}
  </EmptyState>
);

/** Inventory without an inventory: today's notice as the one empty state, with its button (labels.md L60). */
export const NoInventory = ({ onImport }: { onImport: () => void }) => (
  <EmptyState title="You haven't imported your shards yet.">
    <p>Import them from your Hypixel profile (or add them by hand) to see what your inventory is worth.</p>
    <KitButton variant="accent" className="mt-3 pointer-coarse:h-11" onClick={onImport} title={HELP.importInventory}>
      <Package aria-hidden />
      Import inventory
    </KitButton>
  </EmptyState>
);
