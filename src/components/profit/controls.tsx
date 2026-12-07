import type { ReactNode } from "react";
import { BookOpen, Pickaxe } from "lucide-react";
import { IconButton } from "../ui";
import { ShardLabel } from "../../features/shard";
import type { FarmFusionRow, Spread } from "../../services";
import { formatLargeNumber, formatQuantity } from "../../utilities";
import type { Data } from "../../types/types";
import { segmentClass } from "./styles";
import { formatHours } from "./tableState";

/* Small building blocks of the Profits page: settings controls, shard names and number cells. */

export const Segmented = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) => (
  <div className="flex items-center gap-2">
    <span className="text-xs text-slate-400">{label}</span>
    {options.map(([option, text]) => (
      <button key={option} type="button" className={segmentClass(value === option)} onClick={() => onChange(option)}>
        {text}
      </button>
    ))}
  </div>
);

export const NumberSetting = ({
  label,
  value,
  onChange,
  step,
  suffix,
  title,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step: number;
  suffix?: string;
  title: string;
}) => (
  <label className="flex items-center gap-2 text-xs text-slate-400" title={title}>
    {label}
    <input
      type="number"
      min={0}
      step={step}
      value={value}
      onChange={(e) => onChange(Number.isFinite(e.target.valueAsNumber) ? Math.max(0, e.target.valueAsNumber) : 0)}
      className="w-20 px-2 py-1 bg-slate-700/50 border border-slate-600/50 rounded-md text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
    />
    {suffix}
  </label>
);

export const SearchBox = ({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) => (
  <input
    type="text"
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    className="w-full sm:w-56 px-3 py-1.5 text-sm bg-slate-700/50 border border-slate-600/50 rounded-md text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500/50"
  />
);

/**
 * Icon and name of a shard: a ShardLabel (click opens the shard's peek, right-click its menu) in today's look (16px
 * icon, 14px name) until the Profits revamp (P6.4). With `onOpenBook`, a small book button after the name opens the
 * order book (the name did that before the ShardSheet; the sheet's Market section shows the top of the book too).
 */
export const ShardName = ({ data, shardId, amount, onOpenBook }: { data: Data; shardId: string; amount?: number; onOpenBook?: (shardId: string) => void }) => {
  const shard = data.shards[shardId];
  if (!shard) return null;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {amount !== undefined && <span className="text-xs text-slate-400">{formatQuantity(amount)}×</span>}
      <ShardLabel shard={shard} size="s" classNames={{ root: "gap-1.5", name: "text-sm font-medium" }} />
      {onOpenBook && (
        <IconButton aria-label={`Show order book: ${shard.name}`} title="Show order book" onClick={() => onOpenBook(shardId)} className="size-5 text-fg-meta">
          <BookOpen />
        </IconButton>
      )}
    </span>
  );
};

type FarmRow = Pick<FarmFusionRow, "inputAmounts" | "boughtId" | "boughtAmount" | "farmedId" | "farmedAmount">;
type FarmInputProps = { data: Data; row: FarmRow; openBook: (shardId: string) => void };

/** A farmed shard with its pickaxe marker. */
const FarmedShard = ({ data, shardId, amount, openBook }: { data: Data; shardId: string; amount: number; openBook: (shardId: string) => void }) => (
  <span className="inline-flex items-center gap-1">
    <ShardName data={data} shardId={shardId} amount={amount} onOpenBook={openBook} />
    <span title="You farm this one">
      <Pickaxe className="w-3.5 h-3.5 text-emerald-400" />
    </span>
  </span>
);

/**
 * The left input of a "Fuse your farm" fusion: the one you buy. When both inputs are the
 * farmed shard, nothing is bought, so it shows the first farmed input (one slot's amount).
 */
export const BoughtInput = ({ data, row, openBook }: FarmInputProps) =>
  row.boughtId === null ? (
    <FarmedShard data={data} shardId={row.farmedId} amount={row.inputAmounts[0]} openBook={openBook} />
  ) : (
    <ShardName data={data} shardId={row.boughtId} amount={row.boughtAmount} onOpenBook={openBook} />
  );

/**
 * The right input of a "Fuse your farm" fusion: the one you farm. When both inputs are the
 * farmed shard, it shows the second slot's amount.
 */
export const FarmedInput = ({ data, row, openBook }: FarmInputProps) => (
  <FarmedShard data={data} shardId={row.farmedId} amount={row.boughtId === null ? row.inputAmounts[1] : row.farmedAmount} openBook={openBook} />
);

/** A price, marked when it comes from the user's override instead of the Bazaar. */
export const Price = ({ value, overridden }: { value: number; overridden: boolean }) => (
  <span className={overridden ? "text-amber-300" : undefined} title={overridden ? "Your price override from the Shards page" : undefined}>
    {formatLargeNumber(value)}
    {overridden && "*"}
  </span>
);

/** A spread in coins or percent, or a dash when one side of the book is empty. */
export const SpreadValue = ({ spread, percent = false }: { spread: Spread | null; percent?: boolean }) =>
  spread ? (
    <span className="text-slate-300">{percent ? `${(spread.percent * 100).toFixed(1)}%` : formatLargeNumber(spread.spread)}</span>
  ) : (
    <span className="text-slate-500">–</span>
  );

/**
 * Fill times longer than two hours are highlighted. Your own hour's worth takes about an hour at
 * your market share, so beyond two the queue ahead of you alone holds more than ~an hour of trading.
 */
export const FillTime = ({ hours }: { hours: number }) => <span className={hours > 2 ? "text-amber-300" : "text-slate-300"}>{formatHours(hours)}</span>;

/** The card around a table: title, filters on the right, a short description, then the table. */
export const Section = ({
  icon,
  title,
  description,
  actions,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <section className="bg-slate-800 border border-slate-600 rounded-md p-3 space-y-3 min-w-0">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
      <div className="flex items-center gap-2">
        <div className="p-1 bg-slate-700 rounded-md">{icon}</div>
        <h2 className="text-lg font-semibold text-white">{title}</h2>
      </div>
      {actions}
    </div>
    <p className="text-sm text-slate-400">{description}</p>
    {children}
  </section>
);
