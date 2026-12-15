import { ariaSortOf, sortArrow, sortMenuLabel, type DataColumnInfo, type DataSort } from "./dataTableRules";
import { cn } from "./cn";
import { Dropdown, MenuItem } from "./Popover";

// The phone list's sort (docs/design-system/components.md "SortMenu"; the approved Profits mockup's sort chip): a 44 px chip
// "Real profit/h ↓" opening a menu of the sortable columns; choosing the current one flips it (the page's `nextSort`: a new
// column starts descending). Its accessible name says the sort in words: "Sort: Real profit/h, descending".

export interface SortMenuProps {
  /** The table's columns (only the sortable ones are offered), in the player's order. */
  columns: readonly DataColumnInfo[];
  sort: DataSort;
  /** A column chosen: the page sorts (`nextSort`). */
  onSort: (columnId: string) => void;
  className?: string;
}

export const SortMenu = ({ columns, sort, onSort, className }: SortMenuProps) => {
  const current = columns.find((column) => column.id === sort.column)?.label ?? sort.column;
  return (
    <Dropdown
      look="plain"
      chevron={false}
      label={sortMenuLabel(current, sort.direction)}
      width={260}
      menuClassName="max-h-[min(26rem,60vh)]"
      className={cn(
        "focus-ring inline-flex h-11 max-w-full min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border border-line-strong bg-surface-well px-3 text-secondary font-medium text-fg-body transition-colors duration-(--duration-hover) hover:border-line-control hover:text-fg",
        className,
      )}
      button={
        <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
          <span className="min-w-0 truncate">{current}</span>
          <span aria-hidden className="text-select">
            {sortArrow(sort.direction)}
          </span>
        </span>
      }
    >
      {(close) =>
        columns
          .filter((column) => column.sortable)
          .map((column) => {
            const on = ariaSortOf(sort, column.id) !== undefined;
            return (
              <MenuItem
                key={column.id}
                checked={on}
                onSelect={() => {
                  onSort(column.id);
                  close();
                }}
              >
                {column.label}
                {on && <span className="text-fg-meta"> {sortArrow(sort.direction)}</span>}
              </MenuItem>
            );
          })
      }
    </Dropdown>
  );
};
