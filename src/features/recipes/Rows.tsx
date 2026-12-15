import { useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import { ListRowButton, PagingFooter, Pill, RecipeEquation, cn, useContextMenu, type ContextMenuEntry } from "../../components/ui";
import type { FusionJson } from "../../types/types";
import type { PairRecipe } from "../../utilities/recipeUtils";
import { calculatorLink, shardPageLink } from "../links/shardLinks";
import { ShardLabel } from "../shard/ShardLabel";
import { useShardSheet } from "../shard/sheetContext";
import { useFocusRescue, useNamesOutOfTabOrder } from "./focus";
import { bestWord, deltaOf, fmtInt, fuseOf, nameOf, outcomeOf, pickWord, sectionMeta, unitText, type Outcome } from "./format";
import { partnerOf, type Side } from "./model";
import { InEquation, OutEquation, Price } from "./parts";
import type { Pricing } from "./pricing";
import { rowFacts, rowLabel, rowShards } from "./rowText";
import { RecipeActions } from "./States";
import { VariantList } from "./VariantList";
import type { ShownRow, ShownSection, Variant } from "./view";

// A section (h2 + "Produces N shards", ranked rows, 12 then "Show 25 more") and its rows. A row is ONE button (the kit
// ListRowButton laid under the row's content): one Tab stop per row, ↑ ↓ Home End move between rows; the shard names on
// it stay clickable (peek, right-click menu) but are not Tab stops, and its Shift+F10 menu lists every shard it shows.
// Enter / a press opens the row in place: its actions, then its recipes ranked, only the side that varies; Escape from
// anywhere in it closes it and puts focus back on the row. One line from 36 rem (the equation, then its numbers); on
// phones the number ends the equation's last line and a rank leads.

const SECTION_ROWS = 12;
const SECTION_PAGE = 25;
/** The row's number: a fixed slot from 36 rem, so the text next to it lines up down the list. */
const PRICE = "text-right text-body font-medium @[36rem]/recipes:min-w-24";
const OUTCOME: Record<Outcome["kind"], string> = {
  saves: "text-body font-medium text-gain",
  loss: "text-secondary text-fg-muted",
  even: "text-secondary text-fg-muted",
  unknown: "text-secondary text-fg-meta",
};

/** What an opened row lists per recipe: only the side that varies. */
const VaryingSide = ({ recipe, shown, side, shardId, fusion }: { recipe: PairRecipe; shown: ShownRow; side: Side; shardId: string; fusion: FusionJson }) => {
  const label = (id: string) => <ShardLabel shardId={id} shards={fusion.shards} quantity={fuseOf(fusion, id)} size="s" />;
  if (side === "in") return label(partnerOf(recipe, shardId));
  const { varies } = shown.row;
  if (varies === "left") return label(recipe.input1);
  if (varies === "right") return label(recipe.input2);
  return <RecipeEquation operator={null} className="contents" terms={[label(recipe.input1), label(recipe.input2)]} />;
};

/** ↑ ↓ from a row's button to the next / previous row's (Home / End: the first / last shown). */
const moveBetweenRows = (event: KeyboardEvent<HTMLButtonElement>) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
  const rows = [...(event.currentTarget.closest("[data-recipes-result]")?.querySelectorAll<HTMLButtonElement>("button[data-row-toggle]") ?? [])];
  const at = rows.indexOf(event.currentTarget);
  const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : at + (event.key === "ArrowDown" ? 1 : -1);
  if (next < 0 || next >= rows.length) return;
  event.preventDefault();
  rows[next].focus();
};

const VariantOutcome = ({ variant, ironman }: { variant: Variant; ironman: boolean }) => {
  const outcome = outcomeOf(variant.value, ironman);
  return <span className={cn("min-w-16 text-right whitespace-nowrap tabular-nums", OUTCOME[outcome.kind])}>{outcome.text}</span>;
};

interface RowProps {
  shown: ShownRow;
  side: Side;
  shardId: string;
  fusion: FusionJson;
  pricing: Pricing;
  rank: number;
  open: boolean;
  onToggle: () => void;
  onHowToMake: (output: string) => void;
}

const Row = ({ shown, side, shardId, fusion, pricing, rank, open, onToggle, onHowToMake }: RowProps) => {
  const button = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  // Names on the summary line are not Tab stops (the row is); inside an opened row they are (the player opened it).
  useNamesOutOfTabOrder(summary);
  const openMenu = useContextMenu();
  const sheet = useShardSheet();
  const { row, variants, lead } = shown;
  const ironman = pricing.ironman;
  const loading = pricing.status === "loading";
  const count = variants.length;
  const detailId = `rec-row-${row.key}`;
  const xName = nameOf(fusion, shardId);
  const output = nameOf(fusion, row.output);
  const facts = rowFacts(shown, shardId);

  const closeOnEscape = (event: KeyboardEvent<HTMLLIElement>) => {
    // Not from a portal (a peek or a menu opened from the row closes on its own Escape).
    if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    onToggle();
    button.current?.focus({ preventScroll: true });
  };

  // The numbers at the end of the line: one group from 36 rem; on phones the number ends the equation's last line.
  const numbers =
    side === "out" ? (
      <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-x-2 pl-2">
        {shown.pick && <Pill tone="select">{pickWord(pricing)}</Pill>}
        {shown.delta !== null && (
          <span className="text-meta whitespace-nowrap text-fg-meta tabular-nums">
            {shown.delta}
            <span className="hidden @[36rem]/recipes:inline"> vs {bestWord(ironman)}</span>
          </span>
        )}
        <Price value={lead.value} ironman={ironman} loading={loading} className={PRICE} />
      </span>
    ) : (
      // From 36 rem one group at the right: "usually …" in a fixed slot, then the outcome in its own slot, so both line up
      // down the list. On phones the group dissolves (`contents`): the short outcome ends the equation's last line and
      // "usually" waits in the opened row.
      <span className="contents @[36rem]/recipes:ml-auto @[36rem]/recipes:flex @[36rem]/recipes:shrink-0 @[36rem]/recipes:items-center @[36rem]/recipes:gap-x-2 @[36rem]/recipes:pl-2">
        <span className="hidden text-right text-meta whitespace-nowrap text-fg-meta tabular-nums @[36rem]/recipes:inline @[36rem]/recipes:min-w-28">
          {shown.usually}
        </span>
        {shown.outcome ? (
          <span
            className={cn("ml-auto text-right whitespace-nowrap tabular-nums @[36rem]/recipes:ml-0 @[36rem]/recipes:min-w-40", OUTCOME[shown.outcome.kind])}
            data-outcome={shown.outcome.kind}
          >
            <span className="@[36rem]/recipes:hidden">{shown.outcome.short}</span>
            <span className="hidden @[36rem]/recipes:inline">{shown.outcome.text}</span>
          </span>
        ) : (
          <Price value={null} ironman={ironman} loading={loading} className={cn(PRICE, "ml-auto @[36rem]/recipes:ml-0 @[36rem]/recipes:min-w-40")} />
        )}
      </span>
    );

  // Shift+F10 / the Menu key / right-click on the row: every shard it shows, each opening its sheet, then the row's ways on.
  const rowMenu: ContextMenuEntry[] = [
    { heading: "Shards" },
    ...rowShards(shown, side, shardId, fusion).map(([id, quantity]): ContextMenuEntry => ({
      label: `${quantity}x ${nameOf(fusion, id)} details`,
      onSelect: () => sheet.openShard(id, { anchor: button.current ?? undefined }),
    })),
    { separator: true },
    ...(side === "in" ? [{ label: `How to make ${output}`, onSelect: () => onHowToMake(row.output) } satisfies ContextMenuEntry] : []),
    { label: `Open ${output}'s page`, href: shardPageLink({ name: output }) },
    { label: `Calculate ${output}`, href: calculatorLink({ name: output }) },
  ];

  return (
    <li
      data-recipe-row={row.key}
      data-score={shown.score}
      data-output={row.output}
      className={cn("border-b border-line", open && "bg-surface-panel")}
      onKeyDown={open ? closeOnEscape : undefined}
    >
      <div className="relative">
        <ListRowButton
          ref={button}
          data-row-toggle
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          aria-label={rowLabel(shown, side, shardId, fusion, pricing)}
          aria-keyshortcuts="Shift+F10"
          onClick={onToggle}
          onKeyDown={moveBetweenRows}
          onContextMenu={(event) => openMenu(event, rowMenu)}
          className="absolute inset-0 min-h-0 rounded-none p-0 pointer-coarse:min-h-0 pointer-coarse:py-0"
        />
        <div
          ref={summary}
          className="pointer-events-none relative flex min-h-14 min-w-0 items-start gap-x-1.5 py-1 @[48rem]/recipes:min-h-0 @[48rem]/recipes:gap-x-2 @[48rem]/recipes:pl-1.5"
        >
          <span aria-hidden className="w-4 shrink-0 pt-1.5 text-right text-secondary text-fg-meta tabular-nums @[48rem]/recipes:hidden">
            {rank}
          </span>
          {side === "out" ? (
            <OutEquation
              lead={lead.recipe}
              leftOthers={facts.left}
              rightOthers={facts.right}
              fusion={fusion}
              trailing={numbers}
              className="min-h-7 flex-1 py-0.5 [&_[data-shard-label]]:pointer-events-auto"
            />
          ) : (
            <InEquation
              held={shardId}
              partner={facts.partner}
              others={facts.partnerOthers}
              output={row.output}
              quantity={lead.recipe.quantity}
              fusion={fusion}
              trailing={numbers}
              className="min-h-7 flex-1 py-0.5 [&_[data-shard-label]]:pointer-events-auto"
            />
          )}
          <ChevronDown
            aria-hidden
            className={cn(
              "mt-1.5 size-4 shrink-0 text-fg-meta transition-transform duration-(--duration-ink) motion-reduce:transition-none @[48rem]/recipes:mx-1.5",
              open && "rotate-180",
            )}
          />
        </div>
      </div>
      {open && (
        <div
          id={detailId}
          role="region"
          aria-label={count > 1 ? `${fmtInt(count)} recipes for ${output}` : `Recipe for ${output}`}
          className="kit-fade-in mb-2 ml-1 border-l-2 border-line-strong pl-3 @[48rem]/recipes:ml-0"
          data-row-detail
        >
          <RecipeActions fusion={fusion} output={row.output} className="py-2" howToMake={side === "in" ? () => onHowToMake(row.output) : undefined} />
          {side === "in" && (
            <p className="pb-1.5 text-secondary text-fg-muted tabular-nums" data-with-yours>
              With your {xName} {lead.withYours !== null ? unitText(lead.withYours, ironman) : "–"} per shard · {shown.usually ?? "usually –"}
              {shown.bazaar && ` · Bazaar ${shown.bazaar}`}
            </p>
          )}
          {count > 1 && (
            <VariantList
              variants={variants}
              side={(recipe) => <VaryingSide recipe={recipe} shown={shown} side={side} shardId={shardId} fusion={fusion} />}
              names={(recipe) =>
                side === "in" ? nameOf(fusion, partnerOf(recipe, shardId)) : `${nameOf(fusion, recipe.input1)} ${nameOf(fusion, recipe.input2)}`
              }
              number={(variant, index) =>
                side === "out" ? (
                  <>
                    {index > 0 && variant.value !== null && variants[0].value !== null && Number.isFinite(variant.value) && (
                      <span className="text-meta text-fg-meta tabular-nums">{deltaOf(variant.value - variants[0].value, ironman)}</span>
                    )}
                    <Price value={variant.value} ironman={ironman} loading={loading} className="min-w-16 text-right font-medium" />
                  </>
                ) : (
                  <VariantOutcome variant={variant} ironman={ironman} />
                )
              }
              pickLabel={side === "out" ? pickWord(pricing) : "Usual way"}
              label={side === "out" ? `Every recipe, ${bestWord(ironman)} first` : "Every partner, most saved first"}
            />
          )}
        </div>
      )}
    </li>
  );
};

export const Section = ({
  section,
  side,
  shardId,
  fusion,
  pricing,
  openKey,
  onToggle,
  onHowToMake,
}: {
  section: ShownSection;
  side: Side;
  shardId: string;
  fusion: FusionJson;
  pricing: Pricing;
  openKey: string | null;
  onToggle: (key: string) => void;
  onHowToMake: (output: string) => void;
}) => {
  const [shown, setShown] = useState(SECTION_ROWS);
  const footer = useRef<HTMLDivElement>(null);
  const rescue = useFocusRescue();
  const { rows, recipes } = section;
  const id = `rec-${section.type}`;
  return (
    <section aria-labelledby={id} id={`${id}-section`} className="mt-4 scroll-mt-4" data-recipes-section={section.type}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 border-b border-line-strong pb-1">
        <h2 id={id} className="text-title text-fg">
          {section.heading}
        </h2>
        <span className="text-secondary text-fg-meta">{section.sub}</span>
        <span className="ml-auto text-meta text-fg-meta tabular-nums" data-section-meta>
          {sectionMeta(rows.length, recipes, side, pricing.ironman)}
        </span>
      </div>
      <ul>
        {rows.slice(0, shown).map((row, index) => (
          <Row
            key={row.row.key}
            shown={row}
            side={side}
            shardId={shardId}
            fusion={fusion}
            pricing={pricing}
            rank={index + 1}
            open={openKey === row.row.key}
            onToggle={() => onToggle(row.row.key)}
            onHowToMake={onHowToMake}
          />
        ))}
      </ul>
      {rows.length > SECTION_ROWS && (
        <div ref={footer}>
          <PagingFooter
            shown={Math.min(shown, rows.length)}
            total={rows.length}
            pageSize={SECTION_PAGE}
            onMore={() => setShown((n) => n + SECTION_PAGE)}
            onLess={() => {
              setShown(SECTION_ROWS);
              // "Show less" goes away: focus its neighbour, "Show 25 more".
              rescue(() => footer.current?.querySelector("button"));
            }}
          />
        </div>
      )}
    </section>
  );
};
