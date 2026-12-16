import type { ReactNode } from "react";
import { Pickaxe } from "lucide-react";
import { cn, InfoHint, LinkButton, Pill } from "../../../components/ui";
import type { TableId } from "../../../components/profit/profitSettings";
import type { Loaded } from "../../../components/profit/types";
import { ShardLabel } from "../../shard";
import type { ChainRow, FarmFusionRow, FusionRow } from "../../../services";
import { formatLargeNumber, formatQuantity } from "../../../utilities";
import type { AnyRow } from "../context";
import { HEADLINE } from "../order";
import { focusNoteText, HELP, hiddenRowsText, stepsText, TAB_TEXT } from "./text";

// The headline lines above the table (approved mockup, spec §1.4; labels.md L24–L29, L68): "Best now: …" (the first row
// by the table's headline column under the current filters), on Fusions → One fusion "Best path now: …" when a path's
// Profit/h beats the best fusion's Profit/h, Inventory's worth sentence, the focus note, and "N of M rows hidden by the
// filters · Clear filters". Names here are static (the row below has the interactive ones), so the lines cost no Tab stops.

const Dot = () => (
  <span aria-hidden className="text-fg-meta">
    ·
  </span>
);

/** The neutral "custom" pill (D15): this number rests on the player's price overrides. */
const Custom = () => <Pill title="Uses your price overrides">custom</Pill>;

/** A shard's name, static, with an optional "5×". */
const Name = ({ loaded, id, quantity }: { loaded: Loaded; id: string; quantity?: number }) => {
  const shard = loaded.data.shards[id];
  return shard ? <ShardLabel shard={shard} size="s" interactive={false} quantity={quantity === undefined ? null : `${formatQuantity(quantity)}×`} /> : null;
};

const signedClass = (value: number) => (value > 0 ? "text-gain" : value < 0 ? "text-problem" : "text-fg");

/** Whether a row's headline number rests on a price override (as the columns mark their cells). */
const usesOverride = (table: TableId, row: AnyRow, loaded: Loaded): boolean => {
  if (table === "fusions") return (row as FusionRow).inputs.some((id) => loaded.buyOverrides.has(id));
  if (table === "chains") return (row as ChainRow).usesOverride;
  return false;
};

/**
 * The tab's description (today's text under each tab's title) as the headline's "(?)", "About <tab>", ending with its
 * section of the Guide (each id a literal, so guideLinks.test.ts checks it; Best path shares the Fusions section).
 */
export const TabHint = ({ table }: { table: TableId }) => {
  const title = TAB_TEXT[table].label;
  const hint = { title, label: `About ${title}`, children: TAB_TEXT[table].help };
  const hints: Record<TableId, ReactNode> = {
    farming: <InfoHint {...hint} guide="profits-farming" />,
    fusions: <InfoHint {...hint} guide="profits-fusions" />,
    chains: <InfoHint {...hint} guide="profits-fusions" />,
    flips: <InfoHint {...hint} guide="profits-flips" />,
    farmFusions: <InfoHint {...hint} guide="profits-fuse-your-farm" />,
    inventory: <InfoHint {...hint} guide="profits-inventory" />,
  };
  return hints[table];
};

/** "Best now: Flash from 5× Chill + 5× Salmon · 161.8K coins/h [custom] (?)". */
export const BestNow = ({ table, row, loaded, hint }: { table: TableId; row: AnyRow; loaded: Loaded; hint: ReactNode }) => {
  const value = (row as unknown as Record<string, number>)[HEADLINE[table]] ?? 0;
  const main = "outputId" in row ? row.outputId : row.shardId;
  let recipe: ReactNode = null;
  if (table === "fusions") {
    const fusion = row as FusionRow;
    recipe = (
      <>
        <span>from</span>
        <Name loaded={loaded} id={fusion.inputs[0]} quantity={fusion.inputAmounts[0]} />
        <span aria-hidden>+</span>
        <span className="sr-only">and</span>
        <Name loaded={loaded} id={fusion.inputs[1]} quantity={fusion.inputAmounts[1]} />
      </>
    );
  } else if (table === "farmFusions") {
    const farm = row as FarmFusionRow;
    recipe = (
      <>
        <span>from</span>
        {farm.boughtId && (
          <>
            <Name loaded={loaded} id={farm.boughtId} quantity={farm.boughtAmount} />
            <span aria-hidden>+</span>
            <span className="sr-only">and</span>
          </>
        )}
        <Name loaded={loaded} id={farm.farmedId} quantity={farm.farmedAmount} />
        <Pickaxe aria-label="You farm this one" className="size-3.5 text-fg-meta" />
      </>
    );
  }
  return (
    <>
      <span>Best now:</span>
      <Name loaded={loaded} id={main} quantity={table === "fusions" || table === "farmFusions" ? (row as FusionRow).outputQuantity : undefined} />
      {recipe}
      <Dot />
      {table === "chains" && (
        <>
          <span className="whitespace-nowrap">{stepsText((row as ChainRow).depth)}</span>
          <Dot />
        </>
      )}
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span>
          <span className={cn("font-semibold tabular-nums", signedClass(value))}>{formatLargeNumber(value)}</span> coins/h
        </span>
        {usesOverride(table, row, loaded) && <Custom />}
        {hint}
      </span>
    </>
  );
};

/** "Best path now: Stalagmight · 3 steps · 118.9K coins/h (Profit/h) (?) · Show" (Show = Best path, that row focused). */
export const BestPathNow = ({ chain, loaded, onShow }: { chain: ChainRow; loaded: Loaded; onShow: () => void }) => (
  <p data-prf-pathline className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-body text-fg-muted">
    <span>Best path now:</span>
    <Name loaded={loaded} id={chain.outputId} />
    <Dot />
    <span className="whitespace-nowrap">{stepsText(chain.depth)}</span>
    <Dot />
    <span className="inline-flex items-center gap-x-1.5 whitespace-nowrap">
      <span>
        <span className={cn("font-semibold tabular-nums", signedClass(chain.profitPerHour))}>{formatLargeNumber(chain.profitPerHour)}</span> coins/h (Profit/h)
      </span>
      {chain.usesOverride && <Custom />}
      <InfoHint title="Best path now" label="About Best path now" guide="profits-fusions">
        {HELP.bestPathNow}
      </InfoHint>
      <Dot />
      <LinkButton onClick={onShow} className="text-body" aria-label={`Show the best path for ${loaded.data.shards[chain.outputId]?.name ?? chain.outputId}`}>
        Show
      </LinkButton>
    </span>
  </p>
);

/** Today's Inventory summary sentence, from the view's totals (all owned shards, before filtering). */
export const InventoryWorth = ({ totals, hint }: { totals: Record<string, number>; hint: ReactNode }) => (
  <span>
    {totals.owned.toLocaleString("en-US")} shards worth <span className="font-semibold tabular-nums text-fg">{formatLargeNumber(totals.value)}</span> coins at
    their price, or <span className="font-semibold tabular-nums text-fg">{formatLargeNumber(totals.realValue)}</span> when sold all at{" "}
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      once (after tax).
      {hint}
    </span>
  </span>
);

/**
 * "127,034 of 130,217 rows hidden by the filters · Clear filters"; "… of … hidden" under 1,000 px of content. Max spread /
 * Min. volume are page-wide and never cleared here: named with their values (labels.md L27–L28).
 */
export const HiddenRows = ({
  hidden,
  total,
  onClear,
  short,
  globals,
}: {
  hidden: number;
  total: number;
  /** Clears the table's search + Only profitable; absent when neither is on. */
  onClear?: () => void;
  short: boolean;
  /** Page-wide filters on for this table, with their values. */
  globals: readonly string[];
}) => (
  <p data-prf-hidden className="flex shrink-0 flex-wrap items-center gap-x-1.5 text-secondary tabular-nums text-fg-meta">
    <span>{hiddenRowsText(hidden, total, { short, globals, canClear: onClear !== undefined })}</span>
    {onClear && (
      <>
        <Dot />
        <LinkButton onClick={onClear} className="text-secondary">
          Clear filters
        </LinkButton>
      </>
    )}
  </p>
);

/** A focused / linked shard shown although the player's filters would hide it (owner, gate 3; labels.md L68). */
export const FocusNote = ({ hiding, many, onShowAll }: { hiding: readonly string[]; many: boolean; onShowAll: () => void }) => (
  <p data-prf-focus className="flex min-h-7 flex-wrap items-center gap-x-1.5 text-secondary text-fg-muted">
    {hiding.length > 0 && <span>{focusNoteText(hiding, many)}</span>}
    <span className="inline-flex items-center gap-x-1.5 whitespace-nowrap">
      {hiding.length > 0 && <Dot />}
      <LinkButton onClick={onShowAll} className="text-secondary">
        Show all rows
      </LinkButton>
    </span>
  </p>
);
