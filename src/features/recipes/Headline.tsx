import { useRef } from "react";
import { Bone, ButtonLink, ChipButton } from "../../components/ui";
import type { FusionJson } from "../../types/types";
import { calculatorLink } from "../links/shardLinks";
import { ShardLabel } from "../shard/ShardLabel";
import { useNamesOutOfTabOrder } from "./focus";
import { fmtInt, nameOf, unitHead } from "./format";
import type { RecipeResult } from "./model";
import { OutEquation, Price } from "./parts";
import type { Pricing } from "./pricing";
import { HolderHint } from "./States";
import { bestRecipe, type ShownRow, type View } from "./view";

// The answer above the sections. Output mode: the sheet's own line + Calculate <shard>, the page's one `go` (one line at
// 1024–1920). Input mode: the best use of your shard (most saved) or that nothing beats its usual way; no button (Calculate
// <result> would calculate it without your shard; the opened row offers the ways on). Always for the whole shard, not the
// filter.

const Ranking = ({ pricing }: { pricing: Pricing }) =>
  pricing.status === "failed" ? (
    <span className="text-fg-meta">Couldn’t rank: the engine failed.</span>
  ) : pricing.status === "unavailable" ? (
    <span className="text-fg-meta">No Bazaar prices: not ranked.</span>
  ) : (
    <>
      <span className="text-fg-meta">Ranking with your stats…</span>
      <Bone className="h-4 w-48 max-w-full" />
    </>
  );

export const HowHeadline = ({ shardId, fusion, pricing, result }: { shardId: string; fusion: FusionJson; pricing: Pricing; result: RecipeResult }) => {
  const ref = useRef<HTMLDivElement>(null);
  useNamesOutOfTabOrder(ref);
  const ironman = pricing.ironman;
  const best = pricing.status === "ready" ? pricing.best.get(shardId) : undefined;
  const recipe = best ? bestRecipe(result, pricing, shardId) : null;
  const name = nameOf(fusion, shardId);
  return (
    <div ref={ref} className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-body" data-headline="out">
      {best ? (
        <>
          <span className="text-fg-meta">{ironman ? "Fastest way" : "Cheapest way"}</span>
          <span className="whitespace-nowrap font-medium">
            <Price value={best.unitCost} ironman={ironman} loading={false} /> <span className="font-normal text-fg-meta">{unitHead(ironman)}</span>
          </span>
          {recipe ? (
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
              <span className="text-fg-meta">via</span>
              <OutEquation lead={recipe} leftOthers={0} rightOthers={0} fusion={fusion} size="s" />
            </span>
          ) : (
            <span className="text-fg-body">{ironman ? "Hunt it" : "Buy it"}</span>
          )}
        </>
      ) : (
        <Ranking pricing={pricing} />
      )}
      <ButtonLink to={calculatorLink({ name })} variant="primary" className="ml-auto" data-calculate>
        Calculate {name}
      </ButtonLink>
    </div>
  );
};

export const UseHeadline = ({ shardId, fusion, pricing, top }: { shardId: string; fusion: FusionJson; pricing: Pricing; top: ShownRow | null }) => {
  const ref = useRef<HTMLDivElement>(null);
  useNamesOutOfTabOrder(ref);
  const ironman = pricing.ironman;
  const name = nameOf(fusion, shardId);
  const hint = <HolderHint name={name} ironman={ironman} keep={pricing.keep} />;
  const x = <ShardLabel shardId={shardId} shards={fusion.shards} size="s" />;
  let content;
  if (pricing.status !== "ready") content = <Ranking pricing={pricing} />;
  else if (top && top.outcome?.kind === "saves") {
    const recipe = top.lead.recipe;
    content = (
      <>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-fg-meta">Best use of your</span>
          {x}
          <span className="-ml-1.5 text-fg-meta">:</span>
        </span>
        <ShardLabel shardId={top.row.output} shards={fusion.shards} quantity={recipe.quantity} size="s" />
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
          <span className="text-fg-meta">via</span>
          <OutEquation lead={recipe} leftOthers={0} rightOthers={0} fusion={fusion} size="s" />
        </span>
        <span className="whitespace-nowrap font-medium text-gain tabular-nums">
          {top.outcome.text} <span className="font-normal text-fg-meta">per shard</span>
        </span>
        {hint}
      </>
    );
  } else
    content = (
      <span className="inline-flex flex-wrap items-center gap-x-1.5">
        <span className="text-fg-meta">Nothing made with</span>
        {x}
        <span className="text-fg-meta">beats its usual way — your {name} is worth more kept</span>
        {hint}
      </span>
    );
  return (
    <div ref={ref} className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-body" data-headline="in">
      {content}
    </div>
  );
};

/** Jump chips per section with their counts (from 62 rem of content: the 64 rem page at 1920 in the ad frame, or ads blocked).
 *  Not filters, and a pointer shortcut only (`as="span"`: no Tab stops before the first row; keyboards have the h2s). */
export const JumpChips = ({ view }: { view: View }) =>
  view.sections.length > 1 ? (
    <nav aria-label="Jump to a section" className="mt-3 hidden flex-wrap items-center gap-1.5 @[62rem]/recipes:flex" data-jump-chips>
      {view.sections.map((section) => (
        <ChipButton as="span" key={section.type} onClick={() => document.getElementById(`rec-${section.type}-section`)?.scrollIntoView({ block: "start" })}>
          {section.heading} <span className="tabular-nums text-fg-meta">{fmtInt(section.recipes)}</span>
        </ChipButton>
      ))}
    </nav>
  ) : null;
