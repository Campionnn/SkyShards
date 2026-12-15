import { cn, InfoHint } from "../../../components/ui";
import type { AnyRow, ProfitColumn } from "../context";
import type { FactGroup } from "./groups";

// An opened row's numbers as labelled facts in groups: each label is its column's label (today's wording and casing) and
// opens the column's help (today's header title, word for word); each value is the column's own cell (sign colours, warn,
// the "custom" pill). Groups side by side from 44 rem of the detail's width (each at most 15 rem so a label stays near its
// number), two columns from 18 rem, one below.

/** The label as the hint's trigger (dotted underline): the column help travels with the number. */
const FactLabel = ({ column }: { column: ProfitColumn }) =>
  column.help ? (
    <InfoHint
      title={column.label}
      width={260}
      label={`About ${column.label}`}
      className="rounded-inner"
      trigger={<span className="text-secondary text-fg-meta underline decoration-fg-meta/50 decoration-dotted underline-offset-[3px]">{column.label}</span>}
    >
      {column.help}
    </InfoHint>
  ) : (
    <span className="text-secondary text-fg-meta">{column.label}</span>
  );

/** Grid columns by group count at the wide size (full literal classes). */
const WIDE: Record<number, string> = {
  1: "@min-[44rem]/detail:grid-cols-[minmax(0,15rem)]",
  2: "@min-[44rem]/detail:grid-cols-[repeat(2,minmax(0,15rem))]",
  3: "@min-[44rem]/detail:grid-cols-[repeat(3,minmax(0,15rem))]",
  4: "@min-[44rem]/detail:grid-cols-[repeat(4,minmax(0,15rem))]",
  5: "@min-[44rem]/detail:grid-cols-[repeat(5,minmax(0,15rem))]",
};

export const Facts = ({ groups, row, className }: { groups: FactGroup<ProfitColumn>[]; row: AnyRow; className?: string }) => (
  <div className={cn("grid grid-cols-1 gap-x-8 gap-y-3 @min-[18rem]/detail:grid-cols-2", WIDE[groups.length] ?? WIDE[4], className)}>
    {groups.map((group) => (
      // A labelled group, not a heading: the detail sits in a table under the page's h1 (no heading-level jump).
      <div key={group.label} role="group" aria-label={group.label} className="min-w-0">
        <span aria-hidden className="mb-1 block text-label text-fg-meta uppercase">
          {group.label}
        </span>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
          {group.columns.map((column) => (
            <div key={column.id} className="contents">
              <dt className="min-w-0 py-px">
                <FactLabel column={column} />
              </dt>
              <dd className="py-px text-right text-body whitespace-nowrap tabular-nums">{column.render(row)}</dd>
            </div>
          ))}
        </dl>
      </div>
    ))}
  </div>
);
