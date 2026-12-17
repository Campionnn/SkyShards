import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";
import { LinkButton } from "../../components/ui/Card";
import { cn } from "../../components/ui/cn";
import { InfoHint } from "../../components/ui/InfoHint";
import { Bone, ButtonLink, KitLabel, Pill, Switch } from "../../components/ui/kit";
import { ShardDescription } from "../../components/ui/ShardDescription";
import { rateSourceText, type RateMetaEntry } from "../../data/ratesMetaFile";
import type { OrderLevel } from "../../services/dataService";
import { formatLargeNumber } from "../../utilities/format";
import { shardIconUrl } from "../../utilities/shardIcon";
import type { PriceSource, RankedRecipe, SheetPrice, SheetRateBreakdown, SheetRecipe } from "./model";
import { ReportLine } from "./ReportLine";
import { ShardLabel } from "./ShardLabel";
import { ageText, customRateNote, fmtHours, fmtInt, fmtPct, fmtRate, kuudraLabel, plural, rateFormula, rateTableRows } from "./sheetFormat";
import { useNow, type ShardIndex } from "./sheetHooks";
import { CustomPill, EdgeGlyph, InlineNumber, LoreList, Meter, ProblemRow, RecipeEquation, Section, SectionBones } from "./SheetParts";
import { useRateMetaEntry } from "./useRateReports";
import type { ShardSheetData } from "./useShardSheetData";

// The sheet's sections (connected-site S-SHEET-04…09). Sections, not tabs (Greenhouse ItemDetails: a visitor scrolls,
// and Ctrl+F finds things). Each one renders nothing when it has nothing to say.

export interface SectionProps {
  data: ShardSheetData;
  index: ShardIndex;
  /** Unique id prefix (the dialog and the shard page can both be mounted); a section's anchor is `<prefix>-<section>`. */
  prefix: string;
}

const PRICE_SOURCE: Readonly<Record<PriceSource, string>> = { buyOrder: "Buy Order", instantBuy: "Instant Buy" };

/** Recipe rows shown before "All N in Recipes →". */
const LIST_ROWS = 5;

const ids = (prefix: string, key: string) => ({ id: `${prefix}-${key}`, headingId: `${prefix}-${key}-title` });

/** A cost in the profile's unit: time (Ironman) or coins (Normal), each in its role colour. */
const Unit = ({ value, ironman, className }: { value: number; ironman: boolean; className?: string }) =>
  !Number.isFinite(value) ? (
    <span className={cn("text-fg-meta", className)}>–</span>
  ) : ironman ? (
    <span className={cn("tabular-nums text-time", className)}>{fmtHours(value)}</span>
  ) : (
    <span className={cn("tabular-nums text-coin", className)}>{formatLargeNumber(value)}</span>
  );

const StatsLine = () => (
  <p className="mt-2 text-meta text-fg-meta">
    With your calculator stats ·{" "}
    <Link to="/" className="hit-area focus-ring rounded-inner text-fg-muted underline decoration-fg-meta underline-offset-2 hover:text-fg">
      change in Calculator
    </Link>
  </p>
);

/** The calculator's best way to get the shard, when it is a fusion: "Fastest way 32 sec per shard via 5x A + 2x B". */
const BestWay = ({ best, ironman, index }: { best: RankedRecipe; ironman: boolean; index: ShardIndex }) =>
  best.recipe && Number.isFinite(best.unitCost) ? (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-body">
      <span className="text-fg-meta">{ironman ? "Fastest way" : "Cheapest way"}</span>
      <span className="font-medium">
        <Unit value={best.unitCost} ironman={ironman} /> <span className="text-fg-meta">per shard</span>
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="text-fg-meta">via</span>
        <RecipeEquation recipe={best.recipe} index={index} />
      </span>
    </div>
  ) : null;

const bestOption = (data: ShardSheetData): RankedRecipe | null =>
  data.recipes?.ranking.status === "ready" ? (data.recipes.ranking.ranking.options[0] ?? null) : null;

// ─── Overview ──────────────────────────────────────────────────────────────────────────────────────

export const OverviewSection = ({ data, index, prefix }: SectionProps) => {
  const { overview, shardId, header } = data;
  if (!overview || !shardId) return null;
  return (
    <Section {...ids(prefix, "overview")} title="Overview">
      <div className="max-w-prose text-body leading-relaxed text-fg-body">
        {overview.descriptionStatus === "loading" ? (
          <SectionBones rows={2} />
        ) : overview.description ? (
          <ShardDescription record={overview.description} showHowToHunt={false} />
        ) : (
          <span className="text-fg-muted">No description for this shard yet.</span>
        )}
      </div>
      {overview.howToGet.length > 0 && (
        <div className="mt-3">
          <KitLabel className="mb-1">How to get it</KitLabel>
          <LoreList lines={overview.howToGet} index={index} currentId={shardId} interactive />
          {/* Normal profile: no Your rate section, so "Report your rate" sits under how it is hunted (D16 RR-02). */}
          {data.profile === "normal" && header && <ReportLine shard={header.shard} placement="overview" />}
        </div>
      )}
    </Section>
  );
};

// ─── Your rate (Ironman) ─────────────────────────────────────────────────────────────────────────────

const RATE_HINT = (
  <>
    <span className="block">
      Your rate = base rate × rate factors × (1 + Hunting Fortune ÷ 100). Hunting Fortune and karma count for black hole, lasso, net, trap, charm, critter and
      fishing shards; King Cobra multiplies the fortune of black-hole shards; Safari shards get only Safari Hunting Fortune.
    </span>
    <span className="block">The base rate row says where the number comes from: hand-set, or player reports after a review, with the month.</span>
    <span className="block">
      Python (≈) is an approximation: it speeds up the Pocket Black Hole’s capture animation, not the whole hunt, so it counts as one flat factor (less where
      the mob supply limits the farm too).
    </span>
  </>
);

/** One row of the breakdown: Step · Change · Total. `total` may be a control (the editable base rate). */
const StepRow = ({ label, change, total, indent, final }: { label: ReactNode; change?: ReactNode; total: ReactNode; indent?: boolean; final?: boolean }) => (
  <div role="row" className={cn("grid grid-cols-[minmax(0,1fr)_auto_minmax(5.5rem,auto)] items-center gap-x-3 py-1", !final && "border-b border-line")}>
    <span role="cell" className={cn("min-w-0 text-fg-body", indent && "border-l-2 border-line-strong pl-2")}>
      {label}
    </span>
    <span role="cell" className="text-right font-medium tabular-nums text-fg">
      {change}
    </span>
    <span role="cell" className={cn("flex items-center justify-end gap-1 text-right tabular-nums", final ? "font-semibold text-fg" : "text-fg-meta")}>
      {total}
    </span>
  </div>
);

const StepHead = () => (
  <div role="row" className="grid grid-cols-[minmax(0,1fr)_auto_minmax(5.5rem,auto)] gap-x-3 pb-1 text-label uppercase text-fg-meta">
    <span role="columnheader">Step</span>
    <span role="columnheader" className="text-right">
      Change
    </span>
    <span role="columnheader" className="text-right">
      Total
    </span>
  </div>
);

/** The custom rate, edited where it applies: the base rate's own row (critique P0). */
const BaseRateInput = ({
  value,
  placeholder,
  note,
  onCommit,
}: {
  value: number | null;
  placeholder: string;
  note: string | null;
  onCommit: (rate: number | null) => void;
}) => (
  <>
    <InlineNumber value={value} onCommit={onCommit} label={`Custom rate per hour${note ? `, ${note}` : ""}`} placeholder={placeholder} className="w-20" />
    <span className="text-fg-meta">/hr</span>
  </>
);

const RateTable = ({
  rate,
  provenance,
  onCustomRate,
}: {
  rate: SheetRateBreakdown;
  /** Where rates.json's number comes from (public/rates-meta.json, D16 RR-01); null until it loads or without an entry. */
  provenance: RateMetaEntry | null;
  onCustomRate: (rate: number | null) => void;
}) => {
  const rows = rateTableRows(rate);
  const note = customRateNote(rate);
  const custom = rate.custom;
  return (
    <div className="mt-2 text-secondary" role="table" aria-label="How your rate is worked out">
      <StepHead />
      {rows.map(({ key, row, change, total, indent, final }, i) => {
        if (i === 0)
          return (
            <StepRow
              key={key}
              label={
                custom ? (
                  <span className="flex flex-wrap items-center gap-x-1.5">
                    Custom rate {note && <span className="text-fg-meta">· {note}</span>}
                    {rate.defaultRate > 0 && <LinkButton onClick={() => onCustomRate(null)}>Reset to {fmtRate(rate.defaultRate)}</LinkButton>}
                  </span>
                ) : (
                  <>
                    Base rate
                    {row.replaced ? (
                      <span className="text-fg-meta"> · none, Kuudra runs instead</span>
                    ) : (
                      rate.methodWords && (
                        <span className="text-fg-meta">
                          {" "}
                          · {rate.methodWords}
                          {provenance && rate.defaultRate > 0 && (
                            <>
                              {" "}
                              ·{" "}
                              <span data-provenance className="whitespace-nowrap">
                                {rateSourceText(provenance)}
                              </span>
                            </>
                          )}
                        </span>
                      )
                    )}
                  </>
                )
              }
              total={
                <BaseRateInput
                  value={custom?.rate ?? null}
                  placeholder={rate.defaultRate > 0 ? fmtRate(rate.defaultRate) : "none"}
                  note={note}
                  onCommit={onCustomRate}
                />
              }
              final={final}
            />
          );
        if (row.id === "kraken")
          return (
            <StepRow
              key={key}
              label={
                <span className="inline-flex items-center gap-1">
                  {kuudraLabel(row.label)}
                  <InfoHint title="Kraken from Kuudra" width={280} label="About the Kuudra rate" guide="settings">
                    Shards per run at your Kuudra tier × runs per hour (run time plus downtime). Keys cost coins, not time, so they are left out here; the
                    calculator can convert them at your coins per hour.
                  </InfoHint>
                </span>
              }
              total={total}
              final={final}
            />
          );
        return <StepRow key={key} label={row.label} change={change} total={total} indent={indent} final={final} />;
      })}
    </div>
  );
};

export const RateSection = ({ data, index, prefix }: SectionProps) => {
  const { rate, actions, header } = data;
  const setCustomRate = (value: number | null) => actions?.setCustomRate(value);
  // The base row's provenance, asked only when that row shows rates.json's number.
  const provenance = useRateMetaEntry(rate?.kind === "rate" && rate.defaultRate > 0 && !rate.custom ? (header?.shard.internal_id ?? null) : null);
  if (!rate || rate.kind === "price")
    return (
      <Section {...ids(prefix, "rate")} title="Your rate" hint={RATE_HINT} guide="rates">
        <SectionBones rows={4} />
      </Section>
    );

  if (rate.kind !== "rate") {
    const best = bestOption(data);
    return (
      <Section {...ids(prefix, "rate")} title="Your rate" hint={RATE_HINT} guide="rates">
        <p className="text-body text-fg-body">
          {rate.kind === "fusion-only" ? "Only from fusion: there is no base rate to hunt it." : "No base rate for this shard."}
        </p>
        {best && <BestWay best={best} ironman index={index} />}
        <div className="mt-2 text-secondary" role="table" aria-label="Custom rate">
          <StepRow
            label={
              <>
                Custom rate <span className="text-fg-meta">· if you can hunt it, before Hunting Fortune</span>
              </>
            }
            total={<BaseRateInput value={null} placeholder="none" note="before Hunting Fortune" onCommit={setCustomRate} />}
            final
          />
        </div>
        <StatsLine />
      </Section>
    );
  }

  const formula = rateFormula(rate);
  const hint = rate.custom ? (
    <>
      <span className="block">
        Custom: your rate (set here or on the Shards page) replaces the base rate{rate.defaultRate > 0 ? ` of ${fmtRate(rate.defaultRate)}/hr` : ""}
        {rate.custom.fortuneOnTop ? "; your stats still apply on top." : "."}
      </span>
      {RATE_HINT}
    </>
  ) : (
    RATE_HINT
  );
  return (
    <Section {...ids(prefix, "rate")} title="Your rate" hint={hint} guide="rates" badge={rate.custom ? <CustomPill /> : undefined}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="text-title tabular-nums text-fg">
          {fmtRate(rate.rate)}
          <span className="text-body font-normal text-fg-meta">/hr</span>
        </span>
        <span className="text-body tabular-nums text-time">{rate.rate > 0 ? `${fmtHours(rate.hoursPerShard)} per shard` : "can’t be hunted"}</span>
      </div>
      <RateTable rate={rate} provenance={provenance} onCustomRate={setCustomRate} />
      {rate.situation === "not-hunted" && (
        <p className="mt-1.5 text-meta text-fg-meta">Hunting Fortune doesn’t apply: {rate.methodWords ?? "this source"} isn’t hunting.</p>
      )}
      {formula && <p className="mt-1.5 text-meta tabular-nums break-words text-fg-meta">{formula}</p>}
      <StatsLine />
      {header && <ReportLine shard={header.shard} placement="rate" />}
    </Section>
  );
};

// ─── Price (Normal profile) ──────────────────────────────────────────────────────────────────────────

export const PriceSection = ({ data, index, prefix }: SectionProps) => {
  const price = data.rate?.kind === "price" ? (data.rate as SheetPrice) : null;
  if (!price)
    return (
      <Section {...ids(prefix, "rate")} title="Price">
        <SectionBones rows={2} />
      </Section>
    );
  const source = PRICE_SOURCE[price.source];
  const best = bestOption(data);
  return (
    <Section
      {...ids(prefix, "rate")}
      title="Price"
      meta={source}
      badge={price.custom !== null ? <CustomPill /> : undefined}
      hint={
        <>
          {price.custom !== null && (
            <span className="block">
              Custom: your {source} price (set under Yours or on the Shards page).
              {price.live !== null && ` The Bazaar is at ${formatLargeNumber(price.live)} right now.`}
            </span>
          )}
          <span className="block">
            On a Normal profile the calculator prices shards from the Bazaar (the price source you picked: Buy Order or Instant Buy) instead of hunting them.
            Your own prices replace it.
          </span>
        </>
      }
    >
      {price.value !== null ? (
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-title tabular-nums text-coin">{formatLargeNumber(price.value)}</span>
          <span className="text-body text-fg-meta">coins per shard</span>
        </div>
      ) : price.status === "failed" ? (
        <p className="text-body text-fg-body">No price while the Bazaar is unavailable (see Market).</p>
      ) : price.status === "loading" ? (
        <Bone className="h-5 w-32" />
      ) : (
        <p className="text-body text-fg-muted">Not sold on the Bazaar.</p>
      )}
      {best && <BestWay best={best} ironman={false} index={index} />}
    </Section>
  );
};

// ─── Recipes ──────────────────────────────────────────────────────────────────────────────────────────

const RecipeRow = ({ children, unit, pill }: { children: ReactNode; unit: ReactNode; pill?: string | null }) => (
  <li className="flex min-w-0 items-center gap-2 border-b border-line py-1.5 last:border-0">
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">{children}</span>
    {pill && <Pill tone="select">{pill}</Pill>}
    <span className="shrink-0 text-right text-secondary font-medium">{unit}</span>
  </li>
);

export const RecipesSection = ({ data, index, prefix }: SectionProps) => {
  const { recipes, links, shardId } = data;
  if (!recipes || !links || !shardId || (recipes.madeFromCount === 0 && recipes.usedInCount === 0)) return null;
  const ironman = data.profile === "ironman";
  const { ranking } = recipes;
  const ranked = ranking.status === "ready" ? ranking.ranking : null;
  const pickPill = ranked?.pinned ? "Your pick" : ironman ? "Fastest" : "Cheapest";

  // The rows: ranked cheapest first when the engine has answered, else in data order with their costs pending.
  const options: { recipe: SheetRecipe; unitCost: number | null; chosen: boolean }[] = ranked
    ? ranked.options.filter((o) => o.recipe !== null).map((o) => ({ recipe: o.recipe!, unitCost: o.unitCost, chosen: o.chosen }))
    : recipes.madeFrom.map((recipe) => ({ recipe, unitCost: null, chosen: false }));
  const shown = options.slice(0, LIST_ROWS);
  const allSpecial = shown.length > 0 && recipes.madeFrom.every((r) => r.outputQuantity > 1);

  // The direct way ("Hunt it" / "Buy it") as the first row.
  const rate = data.rate;
  let direct: { label: ReactNode; unitCost: number | null; chosen: boolean } | null = null;
  if (ironman && rate?.kind === "rate" && rate.rate > 0) {
    const label =
      rate.situation === "hunted" || rate.situation === "safari"
        ? "Hunt it"
        : rate.situation === "kuudra"
          ? "Kuudra runs"
          : (rate.methodWords ?? "Get it directly");
    direct = {
      label: <span className="text-body text-fg-body">{label}</span>,
      unitCost: ranked ? ranked.direct.unitCost : rate.hoursPerShard,
      chosen: ranked?.direct.chosen ?? false,
    };
  } else if (!ironman && rate?.kind === "price" && rate.value !== null) {
    direct = {
      label: (
        <>
          <span className="text-body text-fg-body">Buy it</span>
          <span className="text-meta text-fg-meta">{PRICE_SOURCE[rate.source]}</span>
        </>
      ),
      unitCost: ranked ? ranked.direct.unitCost : rate.value,
      chosen: ranked?.direct.chosen ?? false,
    };
  }
  const costState =
    ranking.status === "loading"
      ? "ranking…"
      : ranking.status === "failed"
        ? "couldn’t rank"
        : ranking.status === "unavailable"
          ? "no prices: not ranked"
          : null;
  const unitOf = (cost: number | null) =>
    cost === null ? (
      ranking.status === "loading" ? (
        <Bone className="inline-block h-3 w-12 align-middle" />
      ) : (
        <span className="text-fg-meta">–</span>
      )
    ) : (
      <Unit value={cost} ironman={ironman} />
    );

  // Outputs whose chosen recipe uses this shard first (the engine's answer), then the model's order.
  const chosenUses = ranked?.chosenUses;
  const usedIn = chosenUses ? [...recipes.usedIn].sort((a, b) => Number(chosenUses.has(b.output)) - Number(chosenUses.has(a.output))) : recipes.usedIn;

  return (
    <Section
      {...ids(prefix, "recipes")}
      title="Recipes"
      meta={`${fmtInt(recipes.madeFromCount)} to make it · used in ${fmtInt(recipes.usedInCount)}`}
      hint={
        ironman
          ? "Made from: fastest first, with your rates (time per shard when you get the inputs the fastest way); “Fastest” is what the calculator picks. Used in: shards whose fastest recipe uses this one come first."
          : "Made from: cheapest first, with Bazaar prices (coins per shard when you get the inputs the cheapest way); “Cheapest” is what the calculator picks. Used in: shards whose cheapest recipe uses this one come first."
      }
    >
      {recipes.madeFromCount > 0 && (
        <>
          <KitLabel
            className="mb-1"
            actions={
              <span className="text-meta tabular-nums text-fg-meta">
                {costState ?? `${allSpecial ? "each makes 2 · " : ""}${ironman ? "per shard" : "coins per shard"}`}
              </span>
            }
          >
            Made from
          </KitLabel>
          <ul className="min-w-0">
            {direct && (
              <RecipeRow unit={unitOf(direct.unitCost)} pill={direct.chosen ? pickPill : null}>
                {direct.label}
              </RecipeRow>
            )}
            {shown.map((option) => (
              <RecipeRow key={option.recipe.key} unit={unitOf(option.unitCost)} pill={option.chosen ? pickPill : null}>
                <RecipeEquation recipe={option.recipe} index={index} showMakes={!allSpecial} />
              </RecipeRow>
            ))}
          </ul>
          {recipes.madeFromCount > shown.length && (
            <ButtonLink to={links.recipes} variant="ghost" className="mt-1 -ml-2.5">
              All {fmtInt(recipes.madeFromCount)} in Recipes →
            </ButtonLink>
          )}
        </>
      )}
      {recipes.usedInCount > 0 && (
        <>
          <KitLabel className={cn("mb-1", recipes.madeFromCount > 0 && "mt-3")} actions={<span className="text-meta tabular-nums text-fg-meta">recipes</span>}>
            Used in
          </KitLabel>
          <ul className="min-w-0">
            {usedIn.slice(0, LIST_ROWS).map((group) => (
              <li key={group.output} className="flex min-w-0 items-center gap-2 border-b border-line py-1.5 last:border-0">
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <img src={shardIconUrl(shardId)} alt={data.header?.shard.name ?? ""} className="size-5 shrink-0 object-contain" />
                  <span aria-hidden className="text-fg-meta">
                    +
                  </span>
                  <ShardLabel shardId={group.partners[0]} shards={index.byId} />
                  {group.partners.length > 1 && <span className="text-secondary text-fg-meta">or {plural(group.partners.length - 1, "other")}</span>}
                  <span aria-hidden className="text-fg-meta">
                    →
                  </span>
                  <ShardLabel shardId={group.output} shards={index.byId} />
                </span>
                <span className="shrink-0 text-secondary tabular-nums text-fg-muted">{fmtInt(group.recipes.length)}</span>
              </li>
            ))}
          </ul>
          {recipes.usedInOutputs > LIST_ROWS && (
            <ButtonLink to={links.usedIn} variant="ghost" className="mt-1 -ml-2.5">
              All {fmtInt(recipes.usedInCount)} in Recipes →
            </ButtonLink>
          )}
        </>
      )}
    </Section>
  );
};

// ─── Market ───────────────────────────────────────────────────────────────────────────────────────────

const MARKET_HINT =
  "Live Hypixel Bazaar. Instant buy takes the cheapest sell offer, instant sell fills the best buy order; volumes are 7-day averages per hour. Your prices (under Yours) only change what you pay, never what you sell for.";

/** Order-book levels shown before "Show all N levels". */
const BOOK_ROWS = 5;

/** Book levels sit close together: whole coins with one decimal below a million (8,640.1), else 1.25M. */
const bookPrice = (n: number) => (n < 1e6 ? n.toLocaleString("en-US", { maximumFractionDigits: 1 }) : formatLargeNumber(n));

const BookSide = ({ title, levels }: { title: string; levels: readonly OrderLevel[] }) => (
  <table className="w-full min-w-0 table-fixed border-collapse text-secondary tabular-nums">
    <caption className="pb-0.5 text-left text-meta text-fg-meta">{title}</caption>
    <thead className="sr-only">
      <tr>
        <th>Price</th>
        <th>Amount</th>
      </tr>
    </thead>
    <tbody>
      {levels.length ? (
        levels.map((level, i) => (
          <tr key={i} className="border-b border-line last:border-0">
            <td className="truncate py-0.5 text-coin">{bookPrice(level.price)}</td>
            <td className="truncate py-0.5 text-right text-fg-body" title={plural(level.orders, "order")}>
              {fmtInt(level.amount)}
            </td>
          </tr>
        ))
      ) : (
        <tr>
          <td className="py-0.5 text-fg-meta">None</td>
        </tr>
      )}
    </tbody>
  </table>
);

/** One summary row; the top of the order book behind a disclosure; the depth chart stays in Profits. */
export const MarketSection = ({ data, prefix }: SectionProps) => {
  const now = useNow();
  const [all, setAll] = useState(false);
  const { market, links } = data;
  if (!links || (market.status === "ready" && market.summary === null)) return null;
  if (market.status === "loading")
    return (
      <Section {...ids(prefix, "market")} title="Market" hint={MARKET_HINT} meta="loading prices…">
        <div className="flex animate-pulse gap-4 motion-reduce:animate-none">
          {["w-18", "w-18", "w-14", "w-24"].map((w, i) => (
            <Bone key={i} className={cn("h-4", w)} />
          ))}
        </div>
      </Section>
    );
  if (market.status === "failed")
    return (
      <Section {...ids(prefix, "market")} title="Market" hint={MARKET_HINT}>
        <ProblemRow title="Bazaar prices unavailable" onRetry={data.retryMarket}>
          The rest of this sheet still works.
        </ProblemRow>
      </Section>
    );
  const m = market.summary;
  const depth = Math.max(m.book.depth.sellOffers, m.book.depth.buyOrders);
  const coins = (v: number | null) =>
    v !== null ? <b className="font-semibold tabular-nums text-coin">{formatLargeNumber(v)}</b> : <b className="font-semibold">–</b>;
  return (
    <Section {...ids(prefix, "market")} title="Market" hint={MARKET_HINT} meta={`prices from ${ageText(m.updatedAt, now)}`}>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 text-secondary text-fg-meta">
        <span className="whitespace-nowrap">Instant buy {coins(m.instantBuy)}</span>
        <span className="whitespace-nowrap">Instant sell {coins(m.instantSell)}</span>
        <span className="whitespace-nowrap">
          Spread <b className="font-semibold tabular-nums text-fg-body">{m.spread ? fmtPct(m.spread.fraction) : "–"}</b>
        </span>
        {m.volume && (
          <span className="whitespace-nowrap">
            Bought / sold <b className="font-semibold tabular-nums text-fg-body">{fmtRate(m.volume.instantBuy)}</b> /{" "}
            <b className="font-semibold tabular-nums text-fg-body">{fmtRate(m.volume.instantSell)}</b> per hr
          </span>
        )}
      </p>
      {depth > 0 && (
        <details className="group mt-2">
          <summary className="hit-area focus-ring -mx-1 inline-flex cursor-pointer list-none items-center gap-1.5 rounded-inner px-1 py-0.5 text-secondary font-medium text-fg-body hover:text-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
            <ChevronDown
              aria-hidden
              className="size-3.5 -rotate-90 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy group-open:rotate-0"
            />
            Order book
            <span className="font-normal text-fg-meta">{depth > BOOK_ROWS ? `top ${BOOK_ROWS} of ${plural(depth, "level")}` : plural(depth, "level")}</span>
          </summary>
          <div className="mt-1.5 grid min-w-0 grid-cols-2 items-start gap-x-4">
            <BookSide title="Sell offers" levels={m.book.sellOffers.slice(0, all ? undefined : BOOK_ROWS)} />
            <BookSide title="Buy orders" levels={m.book.buyOrders.slice(0, all ? undefined : BOOK_ROWS)} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
            {depth > BOOK_ROWS && (
              <LinkButton aria-expanded={all} onClick={() => setAll((a) => !a)} className="pointer-coarse:min-h-11">
                {all ? "Show the top 5" : `Show all ${fmtInt(depth)} levels`}
              </LinkButton>
            )}
            <ButtonLink to={links.depthChart} variant="ghost" className="-ml-2.5 pointer-coarse:h-11">
              Depth chart in Profits →
            </ButtonLink>
          </div>
        </details>
      )}
    </Section>
  );
};

// ─── Fusion line ──────────────────────────────────────────────────────────────────────────────────────

/** Neighbours shown per row before "+N more". */
const LINE_SHOWN = 6;

export const LineSection = ({ data, index, prefix }: SectionProps) => {
  const { fusionLine, links, header } = data;
  if (!links || !header || fusionLine.status === "failed" || (fusionLine.status === "ready" && !fusionLine.line)) return null;
  const hint = "The shard’s neighbours on the Fusion Lines graph: the shards it is fused from and the ones it fuses into.";
  if (fusionLine.status === "loading")
    return (
      <Section {...ids(prefix, "line")} title="Fusion line" hint={hint} guide="fusion-lines">
        <SectionBones rows={3} />
      </Section>
    );
  const line = fusionLine.line!;
  const row = (label: string, list: readonly { shardId: string; edge: "special" | "id" }[]) =>
    list.length > 0 && (
      <div className="flex min-w-0 items-start gap-3 py-1">
        <span className="w-16 shrink-0 pt-0.5 text-secondary text-fg-meta">{label}</span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          {list.slice(0, LINE_SHOWN).map((n) => (
            <span key={`${n.edge}-${n.shardId}`} className="inline-flex min-w-0 items-center gap-1.5">
              <EdgeGlyph kind={n.edge} />
              <ShardLabel shardId={n.shardId} shards={index.byId} />
            </span>
          ))}
          {list.length > LINE_SHOWN && <span className="text-secondary text-fg-meta">+{fmtInt(list.length - LINE_SHOWN)} more</span>}
        </span>
      </div>
    );
  return (
    <Section {...ids(prefix, "line")} title="Fusion line" meta={`${line.from.length} in · ${line.into.length} out`} hint={hint} guide="fusion-lines">
      {row("From", line.from)}
      <div className="flex min-w-0 items-start gap-3 py-1">
        <span className="w-16 shrink-0 pt-0.5 text-secondary text-fg-meta">This shard</span>
        <span className="rounded-inner bg-select/10 px-1.5 py-0.5">
          <ShardLabel shard={header.shard} interactive={false} />
        </span>
      </div>
      {row("Into", line.into)}
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5 text-meta text-fg-meta">
          <EdgeGlyph kind="special" /> special fusion
        </span>
        <span className="inline-flex items-center gap-1.5 text-meta text-fg-meta">
          <EdgeGlyph kind="id" /> id fusion
        </span>
        <ButtonLink to={links.fusionLine} variant="ghost" className="ml-auto pointer-coarse:h-11">
          Open in Fusion Lines →
        </ButtonLink>
      </div>
    </Section>
  );
};

// ─── Yours ───────────────────────────────────────────────────────────────────────────────────────────

const YoursRow = ({ label, children }: { label: ReactNode; children: ReactNode }) => (
  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line py-2 last:border-0">
    <span className="flex min-w-0 items-center gap-1 text-body text-fg-body">{label}</span>
    <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1.5">{children}</span>
  </div>
);

export const YoursSection = ({ data, prefix }: SectionProps) => {
  const { yours, actions } = data;
  if (!yours) return null;
  const useId = `${prefix}-use`;
  return (
    <Section
      {...ids(prefix, "yours")}
      title="Yours"
      hint="What you own and the prices you set yourself: the same data as Manage Inventory and the Shards page. Your custom rate is edited in Your rate, on the row it replaces."
    >
      <YoursRow label="Owned">
        <span className="text-body font-medium tabular-nums text-fg">{fmtInt(yours.owned)}</span>
        <span className="text-secondary text-fg-meta">in your inventory</span>
      </YoursRow>
      <YoursRow label="Attribute">
        <span className="flex min-w-0 flex-col items-end gap-1">
          <span className="text-body tabular-nums text-fg">
            Level {yours.level}
            <span className="text-fg-meta">
              {" "}
              · {fmtInt(yours.fused)} of {fmtInt(yours.maxFused)} fused{yours.maxed ? " · maxed" : ` · ${fmtInt(yours.toMax)} to max`}
            </span>
          </span>
          <Meter value={yours.fused} max={yours.maxFused} label={`${yours.fused} of ${yours.maxFused} shards fused`} className="w-40" />
        </span>
      </YoursRow>
      <YoursRow
        label={
          <label htmlFor={useId} className="cursor-pointer">
            Use in calculations
          </label>
        }
      >
        <Switch id={useId} checked={!yours.excluded} onChange={(on) => actions?.setExcluded(!on)} label="Use in calculations" />
      </YoursRow>
      <YoursRow
        label={
          <>
            Your prices
            <InfoHint title="Your prices" width={280} label="About your prices">
              What you pay for this shard, per price source (the Shards page’s Bazaar Prices). Empty = the live Bazaar price.
            </InfoHint>
          </>
        }
      >
        {(["buyOrder", "instantBuy"] as const).map((source) => (
          <label key={source} className="inline-flex items-center gap-2 text-secondary text-fg-meta">
            {PRICE_SOURCE[source]}
            <InlineNumber
              value={yours.customPrices[source]}
              onCommit={(price) => actions?.setCustomPrice(source, price)}
              label={`Your ${PRICE_SOURCE[source]} price`}
              placeholder="Bazaar"
              coins
            />
          </label>
        ))}
      </YoursRow>
    </Section>
  );
};
