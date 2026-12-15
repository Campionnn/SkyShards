import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { KitButton, cn, surface } from "../../components/ui";
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { useFusionData } from "../../hooks/useFusionData";
import { useRecipeState } from "../../hooks/useRecipeState";
import { useShards } from "../../hooks/useShards";
import type { FusionJson, Shard } from "../../types/types";
import { resolveShardParam } from "../links/shardLinks";
import { ShardLabel } from "../shard/ShardLabel";
import { BrowseShards } from "./BrowseShards";
import { FilterField } from "./FilterField";
import { useFocusRescue, useNamesOutOfTabOrder } from "./focus";
import { countText, nameOf, questionOf, swapText } from "./format";
import { HowHeadline, JumpChips, UseHeadline } from "./Headline";
import { allRows, buildResult, countRecipes, type RecipeResult, type Side } from "./model";
import type { Pricing } from "./pricing";
import { Section } from "./Rows";
import { ShardField } from "./ShardField";
import { EmptyPick, FusionDataError, NoMatches, NoRecipes, PageTitle, ResultBones, UnknownShard } from "./States";
import { readRecipesLink, selectionOf, selectionSearch } from "./urlState";
import { usePricing } from "./usePricing";
import { announcement, buildView, type ShownRow, type View } from "./view";

// The Recipes page (/recipes, P7 build of the approved mockup; docs/revamp/recipes-revamp.md, research/recipes-revamp/
// mockup/NOTES.md), top to bottom: h1 + InfoHint · one bar (INPUT SHARD | OUTPUT SHARD with ⊞ Browse all shards, the
// question, the count, the one-click swap, the filter) · the headline (out: the answer + Calculate <shard>, the one `go`;
// in: the best use of your shard, no button) · jump chips (wide) · Special / ID / Chameleon sections. The bar stays mounted
// across picks (focus stays where it was); the result below is keyed by the case (open row, paging).
//
// The selection lives in RecipeStateContext (kept across navigation) and in the URL (S-LINK-03, urlState.ts).

/** The empty state's starting shards ("Or see how to make …"). */
const STARTERS = ["tiamat", "grove", "ananke", "falcon"];

/** Narrow columns show the filter from this many rows (or while it holds text): there it takes a line of its own. From
 *  48 rem it sits on the question line and always shows. */
const FILTER_FROM_ROWS = 9;

/** The rows wait as bones until every price is in, then show in one stable order (no reshuffle). */
const isRanking = (pricing: Pricing) => pricing.status === "loading";

interface ResultProps {
  fusion: FusionJson;
  side: Side;
  shardId: string;
  result: RecipeResult;
  view: View;
  top: ShownRow | null;
  pricing: Pricing;
  filter: string;
  onClearFilter: () => void;
  onHowToMake: (output: string) => void;
}

/** The answer and the sections for one case (remounted per case: the open row, paging). */
const Result = ({ fusion, side, shardId, result, view, top, pricing, filter, onClearFilter, onHowToMake }: ResultProps) => {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const toggle = (key: string) => setOpenKey((open) => (open === key ? null : key));
  const waiting = !view.ranked && isRanking(pricing);
  return (
    <>
      {side === "out" ? (
        <HowHeadline shardId={shardId} fusion={fusion} pricing={pricing} result={result} />
      ) : (
        <UseHeadline shardId={shardId} fusion={fusion} pricing={pricing} top={top} />
      )}
      {view.rows === 0 ? (
        <NoMatches filter={filter} onClear={onClearFilter} />
      ) : waiting ? (
        <ResultBones headline={false} />
      ) : (
        <>
          <JumpChips view={view} />
          <div data-recipes-result data-priced={pricing.status}>
            {view.sections.map((section) => (
              <Section
                key={section.type}
                section={section}
                side={side}
                shardId={shardId}
                fusion={fusion}
                pricing={pricing}
                openKey={openKey}
                onToggle={toggle}
                onHowToMake={onHowToMake}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
};

export const RecipesPage = () => {
  const { selectedShard, setSelectedShard, selectedOutputShard, setSelectedOutputShard } = useRecipeState();
  const { fusionData: fusion, loading } = useFusionData();
  const { shards, error: shardsError } = useShards();
  const { form } = useCalculatorState();
  const ironman = form.ironManView;
  const [filter, setFilter] = useState("");
  const [unknown, setUnknown] = useState<string | null>(null);
  const [browse, setBrowse] = useState<Side | null>(null);

  // Exactly one of the two shards drives the page: "what can I make with X" or "how do I make X".
  const selection = selectionOf(selectedShard, selectedOutputShard);
  const side = unknown ? null : (selection?.side ?? null);
  const shard = unknown ? null : (selection?.shard ?? null);
  const shardId = shard && fusion?.shards[shard.id] ? shard.id : null;
  const name = fusion && shardId ? nameOf(fusion, shardId) : null;

  const result = useMemo(() => (fusion && side && shardId ? buildResult(side, shardId, fusion) : null), [fusion, side, shardId]);
  const otherCount = useMemo(() => (fusion && side && shardId ? countRecipes(side === "in" ? "out" : "in", shardId, fusion) : 0), [fusion, side, shardId]);
  const pricing = usePricing(result && result.total > 0 ? side : null, shardId);
  const view = useMemo(
    () => (fusion && result && side && shardId && result.total > 0 ? buildView({ result, side, shardId, pricing, filter, fusion }) : null),
    [fusion, result, side, shardId, pricing, filter],
  );
  // The headline answers for the whole shard, whatever the filter shows.
  const top = useMemo(
    () =>
      view && filter.trim() && fusion && result && side && shardId
        ? buildView({ result, side, shardId, pricing, filter: "", fusion }).top
        : (view?.top ?? null),
    [view, filter, fusion, result, side, shardId, pricing],
  );
  const shardById = useMemo(() => new Map(shards.map((s) => [s.id, s])), [shards]);
  const starters = useMemo(() => STARTERS.map((slug) => resolveShardParam(slug, shards)).filter((s): s is Shard => !!s), [shards]);

  // ─── The URL (S-LINK-03): picks write it with replace; a search from outside is read ───────────────────────
  const { search } = useLocation();
  const navigate = useNavigate();
  /** The last search this page wrote or read; any other one comes from outside (a link, Back / Forward). */
  const handledSearch = useRef<string | null>(null);
  const writeSearch = (next: string) => {
    handledSearch.current = next;
    if (next !== search) navigate({ search: next }, { replace: true });
  };
  const select = (to: Side, picked: Shard) => {
    setSelectedShard(to === "in" ? picked : null);
    setSelectedOutputShard(to === "out" ? picked : null);
    setFilter("");
    setUnknown(null);
    writeSearch(selectionSearch(search, { side: to, shard: picked }));
  };
  // A link's ?out= / ?in= wins over the remembered selection; without one, the remembered selection goes into the URL (so a
  // reload keeps it). Runs only when the URL changes from outside, never for this page's own writes.
  const readLink = useRef<(search: string) => void>(() => undefined);
  useEffect(() => {
    readLink.current = (current) => {
      const action = readRecipesLink(current, shards, selection);
      if (action.kind === "select") {
        setSelectedShard(action.selection.side === "in" ? action.selection.shard : null);
        setSelectedOutputShard(action.selection.side === "out" ? action.selection.shard : null);
        setFilter("");
        setUnknown(null);
        writeSearch(action.search);
      } else if (action.kind === "unknown") {
        setUnknown(action.value);
        setFilter("");
      } else {
        setUnknown(null);
        writeSearch(action.search);
      }
    };
  });
  useEffect(() => {
    if (shards.length === 0 || search === handledSearch.current) return;
    handledSearch.current = search;
    readLink.current(search);
  }, [search, shards]);

  // ─── Focus ───────────────────────────────────────────────────────────────────────────────────────────
  const filterRef = useRef<HTMLInputElement>(null);
  const swapRef = useRef<HTMLButtonElement>(null);
  const fieldIn = useRef<HTMLInputElement>(null);
  const fieldOut = useRef<HTMLInputElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  useNamesOutOfTabOrder(question);
  const rescue = useFocusRescue();
  const fieldOf = (of: Side) => (of === "in" ? fieldIn.current : fieldOut.current);
  // After anything that swaps the page's content: keep focus near (the swap, then the filter, then the field).
  const pickAndKeepFocus = (to: Side, picked: Shard) => {
    select(to, picked);
    rescue(
      () => swapRef.current,
      () => filterRef.current,
      () => fieldOf(to),
    );
  };
  const byId = (id: string): Shard | null => shardById.get(id) ?? null;

  const failed = (!loading && !fusion) || shardsError !== null;
  let body;
  if (failed) body = <FusionDataError onRetry={() => window.location.reload()} />;
  else if (!fusion || shards.length === 0) body = <ResultBones />;
  else if (unknown) body = <UnknownShard value={unknown} />;
  else if (!side || !shardId || !result) body = <EmptyPick starters={starters} onStart={(s) => pickAndKeepFocus("out", s)} />;
  else if (result.total === 0)
    body = (
      <NoRecipes
        side={side}
        name={name!}
        otherCount={otherCount}
        onOther={() => {
          const self = byId(shardId);
          if (self) pickAndKeepFocus(side === "in" ? "out" : "in", self);
        }}
      />
    );
  else if (view)
    body = (
      <Result
        key={`${side}:${shardId}:${ironman}`}
        fusion={fusion}
        side={side}
        shardId={shardId}
        result={result}
        view={view}
        top={top}
        pricing={pricing}
        filter={filter}
        onClearFilter={() => {
          setFilter("");
          rescue(() => filterRef.current);
        }}
        onHowToMake={(output) => {
          const target = byId(output);
          if (target) pickAndKeepFocus("out", target);
        }}
      />
    );

  const showQuestion = !!fusion && !!side && !!shardId && !!result && result.total > 0;
  const totalRows = result ? allRows(result).length : 0;
  const filterEverywhere = totalRows >= FILTER_FROM_ROWS || filter.trim() !== "";
  const other: Side = side === "in" ? "out" : "in";
  return (
    <div className="@container/recipes w-full max-w-5xl px-3 pt-3 pb-4" data-recipes-page>
      <PageTitle ironman={ironman} />
      <div className={cn(surface.panel, "mt-3 rounded-container border p-3")}>
        <div className="grid gap-x-4 gap-y-2 @[36rem]/recipes:grid-cols-2">
          {(
            [
              ["in", "Input Shard"],
              ["out", "Output Shard"],
            ] as const
          ).map(([fieldSide, label]) => (
            <div key={fieldSide} className="flex min-w-0 items-center gap-2">
              <label htmlFor={`rec-${fieldSide}`} className="w-24 shrink-0 text-label whitespace-nowrap text-fg-meta uppercase @[36rem]/recipes:w-auto">
                {label}
              </label>
              <ShardField
                id={`rec-${fieldSide}`}
                inputRef={fieldSide === "in" ? fieldIn : fieldOut}
                className="min-w-0 flex-1"
                label={label}
                current={side === fieldSide ? name : null}
                onPick={(picked) => select(fieldSide, picked)}
                onBrowse={() => setBrowse(fieldSide)}
              />
            </div>
          ))}
        </div>
        {showQuestion && (
          <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-3" data-question-line>
            <p ref={question} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-title text-fg" data-question={side}>
              <span>{questionOf(side)}</span>
              <span className="inline-flex items-center whitespace-nowrap">
                <ShardLabel shardId={shardId} shards={fusion.shards} size="l" />?
              </span>
            </p>
            <span className="text-secondary text-fg-meta tabular-nums" data-count>
              {countText(result.total, view?.recipes ?? 0, filter.trim() !== "" && !!view)}
            </span>
            {otherCount > 0 && (
              <KitButton
                ref={swapRef}
                variant="ghost"
                className="-ml-1.5 max-w-full"
                data-swap
                onClick={() => {
                  const self = byId(shardId);
                  if (self) pickAndKeepFocus(other, self);
                }}
              >
                <span className="truncate">{swapText(side, name!)}</span>
                <ArrowRight aria-hidden />
              </KitButton>
            )}
            <FilterField
              inputRef={filterRef}
              value={filter}
              onChange={setFilter}
              className={cn(
                "w-full @[48rem]/recipes:ml-auto @[48rem]/recipes:block @[48rem]/recipes:w-48 @[56rem]/recipes:w-56",
                !filterEverywhere && "hidden",
              )}
            />
          </div>
        )}
      </div>
      {body}
      <p role="status" aria-live="polite" className="sr-only">
        {fusion ? announcement({ view, top, pricing, filter, total: result?.total ?? 0, side, name }) : ""}
      </p>
      {browse && fusion && (
        <BrowseShards
          fieldLabel={browse === "in" ? "Input Shard" : "Output Shard"}
          onPick={(picked) => {
            select(browse, picked);
            const field = browse;
            requestAnimationFrame(() => fieldOf(field)?.focus());
          }}
          onClose={() => setBrowse(null)}
        />
      )}
    </div>
  );
};
