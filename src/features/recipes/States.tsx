import { ArrowRight } from "lucide-react";
import { Bone, ButtonLink, ChipButton, EmptyState, ErrorState, InfoHint, KitButton, cn } from "../../components/ui";
import type { FusionJson, Shard } from "../../types/types";
import { calculatorLink, shardPageLink } from "../links/shardLinks";
import { ShardLabel } from "../shard/ShardLabel";
import { holderHintText, nameOf } from "./format";
import type { KeepInfo } from "./pricing";

// The page title, the states and an opened row's actions.

/** h1 "Recipes" (owner 2026-12-15) + the one explanation, on demand. */
export const PageTitle = ({ ironman }: { ironman: boolean }) => (
  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
    <h1 className="text-hero text-fg">Recipes</h1>
    <InfoHint label="About Recipes" title="Recipes" guide="recipes">
      <p>
        Every fusion that makes a shard (Output Shard: how to make it) or uses it (Input Shard: what you can make with it), in the game&apos;s three kinds.
        Recipes that differ in one input fold into one row (&ldquo;or N others&rdquo;); open a row to see each one.
      </p>
      <p className="mt-2">
        Numbers are per shard made, at your calculator stats ({ironman ? "Ironman: hunting time" : "Normal: Bazaar prices"}), every input got the{" "}
        {ironman ? "fastest" : "cheapest"} way; best first. &ldquo;What can you make with&rdquo; ranks by what the shard you picked saves.
      </p>
    </InfoHint>
  </div>
);

/** What the holder's number means (input mode), in one sentence, beside the headline that first shows it. */
export const HolderHint = ({ name, ironman, keep }: { name: string; ironman: boolean; keep: KeepInfo | null }) => (
  <InfoHint label={`What “saves” means for your ${name}`} title={`Your ${name}`} guide="spare-value">
    <p>
      <b className="font-medium text-gain">Saves</b>: {holderHintText(name, ironman, keep)}; <b className="font-medium text-fg">uses</b>: {name} per fusion.
    </p>
  </InfoHint>
);

/** An opened row's actions ("Use this recipe in the calculator" left out, owner 2026-12-15). Input mode: the way to the
 *  result's own recipes first; Calculate is plain there (it calculates the result its usual way, without your shard). */
export const RecipeActions = ({ fusion, output, className, howToMake }: { fusion: FusionJson; output: string; className?: string; howToMake?: () => void }) => {
  const shard = { id: output, name: nameOf(fusion, output) };
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-2", className)}>
      {howToMake ? (
        <>
          <KitButton onClick={howToMake} data-how-to-make>
            How to make {shard.name}
            <ArrowRight aria-hidden />
          </KitButton>
          <ButtonLink to={shardPageLink(shard)} variant="ghost">
            Open {shard.name}&apos;s page
          </ButtonLink>
          <ButtonLink to={calculatorLink(shard)} variant="ghost">
            Calculate {shard.name}
          </ButtonLink>
        </>
      ) : (
        <>
          <ButtonLink to={calculatorLink(shard)}>Calculate {shard.name}</ButtonLink>
          <ButtonLink to={shardPageLink(shard)} variant="ghost">
            Open {shard.name}&apos;s page
          </ButtonLink>
        </>
      )}
    </div>
  );
};

/** Nothing picked: today's title; the second line names the fields (they stack on phones); a few shards to start from. */
export const EmptyPick = ({ starters, onStart }: { starters: readonly Shard[]; onStart: (shard: Shard) => void }) => (
  <EmptyState title="Select an input shard or output shard to see recipes" className="mt-4 min-h-48">
    <span className="block">Choose an Input Shard to see what you can make with it, or an Output Shard to see how to make it.</span>
    {starters.length > 0 && (
      <span className="mt-3 flex flex-wrap items-center justify-center gap-1.5" data-starters>
        <span className="text-secondary text-fg-meta">Or see how to make</span>
        {starters.map((shard) => (
          <ChipButton key={shard.id} onClick={() => onStart(shard)} aria-label={`How to make ${shard.name}`}>
            <ShardLabel shard={shard} size="s" interactive={false} />
          </ChipButton>
        ))}
      </span>
    )}
  </EmptyState>
);

export const FusionDataError = ({ onRetry }: { onRetry: () => void }) => (
  <ErrorState
    title="Couldn’t load the recipes"
    message="The fusion data didn’t load. Check your connection and try again."
    onRetry={onRetry}
    className="mt-4"
    retryLabel="Retry"
  />
);

/** The first load: the result's own shape in bones (headline, a section head, rows). */
export const ResultBones = ({ rows = 8, headline = true }: { rows?: number; headline?: boolean }) => (
  <div aria-busy="true" aria-label="Loading recipes" role="status" className="mt-4 animate-pulse motion-reduce:animate-none" data-recipes-bones>
    {headline && (
      <div className="flex items-center gap-3">
        <Bone className="h-4 w-72 max-w-3/5" />
        <Bone className="ml-auto h-8 w-32" />
      </div>
    )}
    <div className="mt-5 flex items-end gap-2 border-b border-line-strong pb-1.5">
      <Bone className="h-5 w-32" />
      <Bone className="h-3 w-24" />
    </div>
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex items-center gap-3 border-b border-line py-2.5">
        <Bone className="h-5 w-24" />
        <Bone className="h-5 w-28" />
        <Bone className="hidden h-5 w-20 @[36rem]/recipes:block" />
        <Bone className="ml-auto h-4 w-16" />
      </div>
    ))}
  </div>
);

/** No recipes for the picked side (today's texts) with the way out: the other question for the same shard. */
export const NoRecipes = ({ side, name, onOther, otherCount }: { side: "in" | "out"; name: string; onOther: () => void; otherCount: number }) => (
  <EmptyState title={side === "in" ? "No fusion recipes found using this shard." : "No recipes found to create this shard."} className="mt-4 min-h-48">
    <span className="block">
      {side === "in" ? "This shard might not be used in any fusion recipes." : "This shard might be obtained directly or not fuseable."}
    </span>
    {otherCount > 0 && (
      <KitButton variant="accent" className="mt-3" onClick={onOther} data-other-question>
        {side === "in" ? `How to make ${name}` : `What can you make with ${name}`}
      </KitButton>
    )}
  </EmptyState>
);

/** The filter hides everything: name it and offer Clear. */
export const NoMatches = ({ filter, onClear }: { filter: string; onClear: () => void }) => (
  <EmptyState title={`No recipes match “${filter.trim()}”`} className="mt-4 min-h-32">
    <KitButton variant="accent" className="mt-2" onClick={onClear}>
      Clear filter
    </KitButton>
  </EmptyState>
);

/** An unknown ?out= / ?in= value (was a warning toast; approved rename, S6). */
export const UnknownShard = ({ value }: { value: string }) => (
  <EmptyState title={`No shard called “${value.length > 40 ? `${value.slice(0, 40)}…` : value}”`} className="mt-4 min-h-32">
    Search for it above.
  </EmptyState>
);
