import { Fragment, useContext, useState, type ReactNode } from "react";
import { Calculator, ChartCandlestick, CircleAlert, FlaskConical, RotateCw, Search, Waypoints } from "lucide-react";
import { cn } from "../../components/ui/cn";
import { InfoHint } from "../../components/ui/InfoHint";
import { Bone, ButtonLink, KitButton, KitInput, Pill } from "../../components/ui/kit";
import { SegmentText } from "../../components/ui/ShardDescription";
import type { Shard } from "../../types/types";
import { formatLargeNumber } from "../../utilities/format";
import { shardIconUrl } from "../../utilities/shardIcon";
import { Link } from "react-router-dom";
import { shardPageLink, shardsLink } from "../links";
import { rarityText } from "./labelParts";
import type { HowToGetLine, SheetHeader, SheetLinks, SheetRecipe, SheetYours } from "./model";
import { ShardLabel } from "./ShardLabel";
import { didYouMean, parseNumber } from "./sheetFormat";
import { SectionLevelContext, type ShardIndex } from "./sheetHooks";

// The ShardSheet's building blocks, shared by the peek, the dialog and (D9) the /shards/<slug> page: the header, the
// action row, sections, the lore lines, inline number fields, states. Greenhouse ItemHeader / ItemDetails on SkyShards
// tokens.

const RARITY_WORD: Readonly<Record<Shard["rarity"], string>> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary" };

/**
 * Icon tile, name in its rarity colour, the attribute ("Veil I → X") and one meta line. Each meta part keeps to one
 * line ("5 per fusion" never splits).
 */
export const SheetTitle = ({
  header,
  headingId,
  lead,
  actions,
  compact,
  heading = "h2",
}: {
  header: SheetHeader;
  headingId: string;
  /** Before the icon: the Back button. */
  lead?: ReactNode;
  /** On the right: Copy link · Shard page · Close. */
  actions?: ReactNode;
  /** The peek: a smaller tile and title. */
  compact?: boolean;
  /** "h1" on the shard page (a bigger title); "h2" in the peek and the dialog. */
  heading?: "h1" | "h2";
}) => {
  const { shard, attribute } = header;
  const Heading = heading;
  const meta = [
    <span key="id" className="font-mono">
      {shard.id}
    </span>,
    RARITY_WORD[shard.rarity] ?? shard.rarity,
    shard.family,
    shard.type,
    `${shard.fuse_amount} per fusion`,
  ];
  // A grid, so the meta line can run on under the header buttons (44px each on touch screens) instead of wrapping in
  // the narrow column beside them.
  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3">
      <div className="row-span-3 flex items-start gap-3">
        {lead}
        <div className={cn("grid shrink-0 place-items-center rounded-container border border-line bg-surface-well", compact ? "size-10" : "size-12")}>
          <img src={shardIconUrl(shard.id)} alt="" className={cn("object-contain", compact ? "size-7" : "size-9")} />
        </div>
      </div>
      <Heading
        id={headingId}
        tabIndex={-1}
        className={cn(
          "col-start-2 row-start-1 min-w-0 pt-0.5 break-words outline-none",
          compact ? "text-body font-semibold" : heading === "h1" ? "text-hero" : "text-title",
          rarityText(shard.rarity),
          !actions && "col-span-2",
        )}
      >
        {shard.name}
      </Heading>
      {actions && <div className="col-start-3 row-span-2 row-start-1 -mt-0.5 -mr-1 flex items-center gap-0.5">{actions}</div>}
      {attribute && (
        <p className={cn("col-start-2 row-start-2 min-w-0 text-secondary font-medium text-fg-body", !actions && "col-span-2")}>
          {attribute.title} <span className="font-normal text-fg-meta">I → X</span>
        </p>
      )}
      <p className="col-span-2 col-start-2 row-start-3 min-w-0 text-meta text-fg-meta">
        {meta.map((part, i) => (
          <Fragment key={i}>
            <span className="whitespace-nowrap">{part}</span>
            {/* The dot stays with the part before it; the line may break after it. */}
            {i < meta.length - 1 && "\u00a0· "}
          </Fragment>
        ))}
      </p>
    </div>
  );
};

/** The header while the shard data loads: bones in the same box, so nothing moves when it arrives. */
export const SheetTitleSkeleton = ({ headingId, compact, actions }: { headingId: string; compact?: boolean; actions?: ReactNode }) => (
  <div className="flex min-w-0 items-start gap-3">
    <div className="flex min-w-0 flex-1 animate-pulse items-start gap-3 motion-reduce:animate-none">
      <Bone className={cn("rounded-container", compact ? "size-10" : "size-12")} />
      <div className="flex-1 space-y-2 pt-1">
        <Bone className="h-4 w-36" />
        <Bone className="h-3 w-48" />
      </div>
    </div>
    <span id={headingId} className="sr-only">
      Loading the shard
    </span>
    {actions && <div className="-mt-0.5 -mr-1 flex shrink-0 items-center gap-0.5">{actions}</div>}
  </div>
);

/**
 * Calculate (the sheet's one primary; "· N to max" when the attribute is part fused) · Recipes · Fusion line · Market:
 * real links that carry the shard. Narrow (the peek, phones): four equal tiles.
 */
export const SheetActions = ({ links, yours, autoFocus }: { links: SheetLinks; yours: SheetYours | null; autoFocus?: boolean }) => {
  const toMax = yours && yours.fused > 0 && yours.toMax > 0 ? yours.toMax : null;
  // Tiles grow to fit Calculate's "N to max" line (a row's tiles share its height); never under 48px, so 44px on touch.
  const tile = cn(
    "@max-lg/acts:h-auto @max-lg/acts:min-h-12 @max-lg/acts:flex-col @max-lg/acts:gap-0.5 @max-lg/acts:px-1 @max-lg/acts:py-1 @max-lg/acts:text-meta @max-lg/acts:[&>svg]:size-4",
    "@lg/acts:pointer-coarse:h-11",
  );
  return (
    <div className="@container/acts min-w-0">
      <div className="grid grid-cols-4 gap-1.5 @lg/acts:flex @lg/acts:flex-wrap">
        <ButtonLink
          to={links.calculate}
          variant="primary"
          data-autofocus={autoFocus || undefined}
          className={tile}
          title={toMax ? `Calculate the ${toMax} you still need to max it` : undefined}
        >
          <Calculator aria-hidden />
          Calculate
          {toMax !== null && (
            <>
              <span className="font-normal @max-lg/acts:hidden">· {toMax} to max</span>
              {/* Narrow (the peek, phones): its own line; the link carries the quantity, so it is always said. */}
              <span className="hidden leading-tight font-normal @max-lg/acts:block">{toMax} to max</span>
            </>
          )}
        </ButtonLink>
        <ButtonLink to={links.recipes} className={tile}>
          <FlaskConical aria-hidden />
          Recipes
        </ButtonLink>
        <ButtonLink to={links.fusionLine} className={tile}>
          <Waypoints aria-hidden />
          Fusion line
        </ButtonLink>
        <ButtonLink to={links.market} className={tile}>
          <ChartCandlestick aria-hidden />
          Market
        </ButtonLink>
      </div>
    </div>
  );
};

/**
 * A detail section: title on a hairline, its "?" (named after the topic: "About your rate"), an optional badge (the
 * custom Pill) and data meta, then the body. No card and no icon: sections sit on the sheet.
 */
export const Section = ({
  id,
  headingId,
  title,
  meta,
  hint,
  guide,
  badge,
  children,
}: {
  /** The section's anchor (openShard's `section`). */
  id: string;
  headingId: string;
  title: string;
  meta?: ReactNode;
  hint?: ReactNode;
  /** The Guide section the hint's "More in the Guide" opens (a heading id of src/content/guide.md). */
  guide?: string;
  badge?: ReactNode;
  children: ReactNode;
}) => {
  const Heading = useContext(SectionLevelContext) === 2 ? "h2" : "h3";
  return (
    <section id={id} aria-labelledby={headingId} className="min-w-0 scroll-mt-4">
      <div className="mb-2.5 flex min-h-7 min-w-0 items-center gap-2 border-b border-line pb-1.5">
        <Heading id={headingId} className="text-body font-semibold text-fg">
          {title}
        </Heading>
        {hint && (
          // Forwarded: guideLinks.test.ts checks the literal ids where the sections are given them (SheetSections.tsx).
          <InfoHint title={title} width={320} label={`About ${title.toLowerCase()}`} guide={guide}>
            {hint}
          </InfoHint>
        )}
        {badge}
        {meta !== undefined && meta !== null && <span className="min-w-0 truncate text-meta tabular-nums text-fg-meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
};

/** Loading lines inside a section. */
export const SectionBones = ({ rows = 3 }: { rows?: number }) => (
  <div className="animate-pulse space-y-2 motion-reduce:animate-none" aria-hidden>
    {Array.from({ length: rows }, (_, i) => (
      <Bone key={i} className={cn("h-3", i === 0 ? "w-full" : i % 2 ? "w-5/6" : "w-2/3")} />
    ))}
  </div>
);

/** The whole body while the data loads: the real two-column layout as bones (patterns.md "States"). */
export const SheetSkeleton = ({ columns = true }: { columns?: boolean }) => (
  <div className="@container/sheet animate-pulse motion-reduce:animate-none" role="status" aria-label="Loading the shard">
    <div className={cn("grid gap-x-8 gap-y-6", columns && "@2xl/sheet:grid-cols-2")}>
      {[0, 1].map((c) => (
        <div key={c} className="space-y-6">
          {[0, 1].map((s) => (
            <div key={s} className="space-y-2">
              <Bone className="h-4 w-24" />
              <Bone className="h-3 w-full" />
              <Bone className="h-3 w-5/6" />
              <Bone className="h-3 w-2/3" />
            </div>
          ))}
        </div>
      ))}
    </div>
  </div>
);

/** Unknown id (S-SHEET-10): say so, offer close names (Greenhouse "did you mean") and the Shards page's search. */
export const SheetUnknown = ({
  query,
  index,
  pageLinks,
}: {
  query: string;
  index: ShardIndex;
  /** On the shard page: the suggestions go to their pages. */ pageLinks?: boolean;
}) => {
  const close = didYouMean(query, index.list);
  return (
    <div className="space-y-3">
      <p role="alert" className="text-body text-fg-body">
        No shard called “{query}”.
      </p>
      {close.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-body text-fg-meta">
          Did you mean
          {close.map((s) =>
            pageLinks ? (
              <Link
                key={s.id}
                to={shardPageLink(s)}
                className="hit-area focus-ring -mx-1 rounded-inner px-1 transition-colors duration-(--duration-hover) hover:bg-surface-hover"
              >
                <ShardLabel shard={s} interactive={false} />
              </Link>
            ) : (
              <ShardLabel key={s.id} shard={s} />
            ),
          )}
        </p>
      )}
      <ButtonLink to={shardsLink({ q: query })}>
        <Search /> Search all shards
      </ButtonLink>
    </div>
  );
};

/** patterns.md "Error": one problem row, the cause in body text, Retry. */
export const ProblemRow = ({ title, children, onRetry }: { title: string; children?: ReactNode; onRetry?: () => void }) => (
  <div role="alert" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-container border border-problem/25 bg-problem/5 px-3 py-2">
    <CircleAlert aria-hidden className="size-4 shrink-0 text-problem" />
    <span className="min-w-0 flex-1">
      <span className="block text-body font-medium text-fg">{title}</span>
      {children && <span className="block text-secondary text-fg-muted">{children}</span>}
    </span>
    {onRetry && (
      <KitButton onClick={onRetry} className="pointer-coarse:h-11">
        <RotateCw /> Retry
      </KitButton>
    )}
  </div>
);

/** D15: the neutral "custom" Pill on a section whose number is the player's own. */
export const CustomPill = () => <Pill title="Your own number">custom</Pill>;

/**
 * An inline number (the planned NumberField): commits on blur or Enter, Escape reverts an edit (a second Escape closes
 * the sheet); empty = back to the default. Coins take 10k / 2.5m / 2b. 44px on touch screens.
 */
export const InlineNumber = ({
  value,
  onCommit,
  label,
  placeholder,
  coins,
  className,
}: {
  value: number | null;
  onCommit: (value: number | null) => void;
  label: string;
  placeholder: string;
  coins?: boolean;
  className?: string;
}) => {
  const shown = value === null ? "" : coins ? formatLargeNumber(value) : String(value);
  const [text, setText] = useState(shown);
  const [previous, setPrevious] = useState(shown);
  if (previous !== shown) {
    setPrevious(shown);
    setText(shown);
  }
  const parsed = parseNumber(text);
  const commit = () => {
    if (parsed === undefined || text.trim() === shown) return;
    onCommit(parsed);
  };
  return (
    <KitInput
      aria-label={label}
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      invalid={parsed === undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape" && text !== shown) {
          e.preventDefault();
          e.stopPropagation();
          setText(shown);
        }
      }}
      className={cn("h-7 w-24 text-right tabular-nums pointer-coarse:h-11", className)}
    />
  );
};

/** A thin bar: fg-muted while filling, gain when full. */
export const Meter = ({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span
      role="meter"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={cn("block h-1 w-full overflow-hidden rounded-full bg-surface-hover", className)}
    >
      <span className={cn("block h-full rounded-full", value >= max ? "bg-gain" : "bg-fg-muted")} style={{ width: `${pct}%` }} />
    </span>
  );
};

/** Fusion-line edge glyph: special = solid and thicker, id = dashed (the graph's neutral edge rule). */
export const EdgeGlyph = ({ kind }: { kind: "special" | "id" }) => (
  <svg aria-hidden width="18" height="8" viewBox="0 0 18 8" className="shrink-0 text-fg-meta">
    <line
      x1="1"
      y1="4"
      x2="17"
      y2="4"
      stroke="currentColor"
      strokeWidth={kind === "special" ? 2.5 : 1.5}
      strokeDasharray={kind === "id" ? "3 2.5" : undefined}
      strokeLinecap="round"
    />
  </svg>
);

/** "5x A + 2x B" with labels; a "makes 2" Pill on special recipes (unless the list says it once). Reptile output needs no badge: it is in the cost. */
export const RecipeEquation = ({ recipe, index, showMakes = true }: { recipe: SheetRecipe; index: ShardIndex; showMakes?: boolean }) => (
  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
    <ShardLabel shardId={recipe.inputs[0].shardId} shards={index.byId} quantity={recipe.inputs[0].amount} />
    <span aria-hidden className="text-fg-meta">
      +
    </span>
    <ShardLabel shardId={recipe.inputs[1].shardId} shards={index.byId} quantity={recipe.inputs[1].amount} />
    {showMakes && recipe.outputQuantity > 1 && <Pill title={`This recipe makes ${recipe.outputQuantity} shards`}>makes {recipe.outputQuantity}</Pill>}
  </span>
);

/**
 * "How to get it" lore lines in their Minecraft colours; shard names in them are labels (the sheet's own shard is plain
 * text, so no red "Ghost" sits under the magenta title). `max`: the first lines only (the peek).
 */
export const LoreList = ({
  lines,
  index,
  currentId,
  interactive,
  max,
}: {
  lines: readonly HowToGetLine[];
  index: ShardIndex;
  currentId: string;
  interactive: boolean;
  max?: number;
}) => (
  <ul className="space-y-0.5 text-secondary">
    {lines.slice(0, max ?? lines.length).map((line, i) => (
      <li key={i} className="flex min-w-0 items-baseline gap-2">
        <span aria-hidden className="text-fg-meta">
          ·
        </span>
        <span className="min-w-0">
          <SegmentText
            segments={line.segments}
            renderSegment={(seg) => {
              const shard = index.byName.get(seg.t.trim().toLowerCase());
              if (!shard) return undefined;
              const before = /^\s*/.exec(seg.t)?.[0] ?? "";
              const after = /\s*$/.exec(seg.t)?.[0] ?? "";
              if (shard.id === currentId) return <span className="font-medium text-fg">{seg.t}</span>;
              return (
                <>
                  {before}
                  <ShardLabel shard={shard} size="s" interactive={interactive} className="align-baseline" />
                  {after}
                </>
              );
            }}
          />
        </span>
      </li>
    ))}
  </ul>
);
