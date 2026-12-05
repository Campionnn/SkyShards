import { type MouseEvent, type ReactNode } from "react";
import { MoveRight, Settings } from "lucide-react";
import { formatLargeNumber, formatNumber, formatQuantity, getRarityColor, shardIconUrl } from "../../utilities";
import { ShardChip, Tooltip } from "../ui";
import { ShardDescription } from "../ui/ShardDescription";
import { SHARD_DESCRIPTIONS } from "../../constants";
import { renderChevron } from "./treeHelpers";
import type { AlternativeSelectionContext, Data, Recipe, Shard } from "../../types/types";

/**
 * Presentation shared by RecipeTreeNode and InventoryRecipeTreeNode. `ironManView`
 * and `emphasis` are the two axes where the renderers differ, so they are props
 * rather than fixed styling.
 */

/** Wrap a handler so the click doesn't also toggle the row it sits in. */
const stopping = (handler: () => void) => (event: MouseEvent) => {
  event.stopPropagation();
  handler();
};
interface ShardInfoProps {
  quantity: number;
  shard: Shard;
  ironManView: boolean;
  showRate?: boolean;
}

/** Per-hour rate (ironman) or total coin value (bazaar) of `quantity` shards. */
const ShardRate = ({ quantity, shard, ironManView }: Omit<ShardInfoProps, "showRate">) =>
  ironManView ? (
    <>
      <span className="text-slate-300 text-xs font-medium">{formatNumber(shard.rate)}</span>
      <span className="text-slate-500 text-xs mx-0.5">/</span>
      <span className="text-slate-400 text-xs">hr</span>
    </>
  ) : (
    <span className="text-slate-300 text-xs font-medium">{formatLargeNumber(quantity * shard.rate)}</span>
  );

/** `<n>x <icon> <name>` plus the per-hour rate (ironman) or coin value (bazaar). */
export const ShardInfo = ({ quantity, shard, ironManView, showRate = true }: ShardInfoProps) => (
  <>
    <span className="text-white">{formatQuantity(quantity)}x</span>
    <ShardChip shard={shard} />
    {showRate && (
      <div className="text-right min-w-[80px] ml-2">
        <ShardRate quantity={quantity} shard={shard} ironManView={ironManView} />
      </div>
    )}
  </>
);

const DirectBadge = ({ ironManView }: { ironManView: boolean }) => (
  <span className="px-1 py-0.4 text-xs bg-green-500/20 text-green-400 border border-green-500/30 rounded-md flex-shrink-0">
    {ironManView ? "Direct" : "Bazaar"}
  </span>
);

interface DirectShardNodeProps {
  quantity: number;
  shard: Shard;
  ironManView: boolean;
  /** Nodes inside a cycle sit on the cycle's darker background. */
  inCycle?: boolean;
  onShowAlternatives?: () => void;
}

/** A leaf node: shards gathered directly (ironman) or bought from the bazaar. */
export const DirectShardNode = ({ quantity, shard, ironManView, inCycle = false, onShowAlternatives }: DirectShardNodeProps) => (
  <div className={`flex items-center justify-between pl-3.5 pr-1 py-1 ${inCycle ? "bg-slate-900" : "bg-slate-800"} rounded-md border border-slate-600`}>
    <div className="flex items-center space-x-2 p-0.5 text-sm">
      <div className="w-2 h-2 bg-green-400 rounded-full mr-2.5" />
      <ShardInfo quantity={quantity} shard={shard} ironManView={ironManView} showRate={false} />
      <DirectBadge ironManView={ironManView} />
    </div>
    <div className="flex items-center gap-2">
      <div className="text-right">
        <ShardRate quantity={quantity} shard={shard} ironManView={ironManView} />
      </div>
      {onShowAlternatives && <AlternativesButton onClick={stopping(onShowAlternatives)} />}
    </div>
  </div>
);

/** Compact leaf used inside the sub-recipe rows of a cycle. */
export const DirectShardRow = ({ quantity, shard, ironManView }: Omit<DirectShardNodeProps, "inCycle" | "onShowAlternatives">) => (
  <div className="rounded border border-slate-400/50 flex items-center justify-between px-3 py-1.5 text-sm font-medium gap-2">
    <div className="flex items-center gap-2 min-w-0">
      <div className="w-2 h-2 bg-green-400 rounded-full" />
      <ShardInfo quantity={Math.ceil(quantity)} shard={shard} ironManView={ironManView} showRate={false} />
      <DirectBadge ironManView={ironManView} />
    </div>
    <div className="flex items-center gap-2">
      <div className="text-right min-w-[80px] ml-2">
        <ShardRate quantity={quantity} shard={shard} ironManView={ironManView} />
      </div>
    </div>
  </div>
);

interface SubRecipeRowProps {
  quantity: number;
  craftsNeeded: number;
  recipe: Recipe;
  outputShard: Shard;
  shards: Data["shards"];
  isExpanded: boolean;
  onToggle: () => void;
  /** The recipe's inputs, rendered when expanded. */
  children: ReactNode;
}

/** A collapsible `<out> = <in1> + <in2>` row nested under a cycle step or fodder. */
export const SubRecipeRow = ({ quantity, craftsNeeded, recipe, outputShard, shards, isExpanded, onToggle, children }: SubRecipeRowProps) => {
  const input1Shard = shards[recipe.inputs[0]];
  const input2Shard = shards[recipe.inputs[1]];

  return (
    <div className="rounded border border-slate-400/50 overflow-hidden">
      <div className="flex items-center justify-between w-full px-3 py-1.5 hover:bg-slate-800/50 transition-colors cursor-pointer" onClick={stopping(onToggle)}>
        <div className="flex-1 text-left">
          <div className="flex items-center space-x-2">
            {renderChevron(isExpanded)}
            <RecipeDisplay
              outputQuantity={quantity}
              outputShard={outputShard}
              input1Quantity={input1Shard.fuse_amount * craftsNeeded}
              input1Shard={input1Shard}
              input2Quantity={input2Shard.fuse_amount * craftsNeeded}
              input2Shard={input2Shard}
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-right min-w-[80px] ml-2">
            <div className="flex items-center justify-end space-x-1.5">
              <span className="text-xs text-slate-500">fusions</span>
              <span className="font-medium text-white text-xs">{craftsNeeded}</span>
            </div>
          </div>
        </div>
      </div>
      {isExpanded && <div className="border-t border-slate-400/70 pl-3 pr-0.5 py-0.5 flex flex-col gap-0.5">{children}</div>}
    </div>
  );
};

interface RecipeNodeProps {
  outputQuantity: number;
  outputShard: Shard;
  input1Quantity: number;
  input1Shard: Shard;
  input2Quantity: number;
  input2Shard: Shard;
  crafts: number;
  crocProcs: number | null;
  isExpanded: boolean;
  inCycle?: boolean;
  onToggle: () => void;
  onShowAlternatives?: () => void;
  /** The two input subtrees, rendered when expanded. */
  children: ReactNode;
}

/** A fusion node: headline recipe row, fusion count, and its two inputs beneath. */
export const RecipeNode = ({
  outputQuantity,
  outputShard,
  input1Quantity,
  input1Shard,
  input2Quantity,
  input2Shard,
  crafts,
  crocProcs,
  isExpanded,
  inCycle = false,
  onToggle,
  onShowAlternatives,
  children,
}: RecipeNodeProps) => (
  <div className={`${inCycle ? "bg-slate-900" : "bg-slate-800"} border border-slate-600 rounded-md overflow-hidden`}>
    <div
      className="flex items-center justify-between w-full pl-3 pr-1 py-1 hover:bg-slate-700/30 transition-colors cursor-pointer"
      onClick={stopping(onToggle)}
    >
      <div className="flex-1 text-left">
        <div className="flex items-center space-x-1.5">
          {renderChevron(isExpanded)}
          <RecipeSummary
            outputQuantity={outputQuantity}
            outputShard={outputShard}
            input1Quantity={input1Quantity}
            input1Shard={input1Shard}
            input2Quantity={input2Quantity}
            input2Shard={input2Shard}
          />
        </div>
      </div>
      <div className="flex items-center gap-1">
        <FusionCount crafts={crafts} />
        {crocProcs !== null && <CrocodileProcsBadge procs={crocProcs} />}
        {onShowAlternatives && <AlternativesButton onClick={stopping(onShowAlternatives)} />}
      </div>
    </div>
    {isExpanded && <div className="border-t border-slate-600 pl-3 pr-0.5 py-0.5 space-y-0.5">{children}</div>}
  </div>
);

const FusionCount = ({ crafts }: { crafts: number }) => (
  <div className="text-right">
    <div className="flex py-1 px-1.5 gap-1 items-center cursor-pointer">
      <span className="text-xs text-slate-400">fusions</span>
      <span className="font-medium text-slate-300 text-xs">{crafts}</span>
    </div>
  </div>
);

/** The fields of a cycle node both tree shapes share. */
interface CycleTree {
  shard: string;
  quantity: number;
  steps: { outputShard: string; recipe: Recipe }[];
  multiplier: number;
  craftsNeeded: number;
}

interface CycleNodeProps {
  tree: CycleTree;
  shards: Data["shards"];
  crocProcs: number | null;
  isExpanded: boolean;
  ironManView: boolean;
  onToggle: () => void;
  onShowAlternatives?: (shardId: string, context: AlternativeSelectionContext) => void;
  /** Step 1 is the only step with its own input; it expands to show it. */
  firstStepExpanded: boolean;
  onToggleFirstStep: () => void;
  firstStepInput: ReactNode;
  /** The fodder subtrees fed into every run of the cycle. */
  fodder: ReactNode;
}

/** A cycle node: header, its steps (last step first), then the cycle fodder. */
export const CycleNode = ({
  tree,
  shards,
  crocProcs,
  isExpanded,
  ironManView,
  onToggle,
  onShowAlternatives,
  firstStepExpanded,
  onToggleFirstStep,
  firstStepInput,
  fodder,
}: CycleNodeProps) => (
  <div className="flex flex-col border border-slate-400/50 rounded-md bg-slate-900">
    <CycleHeader
      shard={shards[tree.shard]}
      quantity={tree.quantity}
      runCount={tree.craftsNeeded}
      crocProcs={crocProcs}
      isExpanded={isExpanded}
      ironManView={ironManView}
      onToggle={onToggle}
      onShowAlternatives={
        onShowAlternatives &&
        (() => {
          // The recipe that produces the target shard within the cycle
          const step = tree.steps.find((step) => step.outputShard === tree.shard);
          onShowAlternatives(tree.shard, { currentRecipe: step?.recipe || null, requiredQuantity: tree.quantity });
        })
      }
    />

    {isExpanded && (
      <div className="border-t border-slate-400/50 pl-3 pr-0.5 py-0.5 space-y-0.5">
        <div>
          {[...tree.steps].reverse().map((step, stepIndex) => {
            const { recipe } = step;
            const input1Shard = shards[recipe.inputs[0]];
            const input2Shard = shards[recipe.inputs[1]];
            const outputQuantity = recipe.isReptile ? recipe.outputQuantity * tree.multiplier : recipe.outputQuantity;
            const stepNumber = tree.steps.length - stepIndex;

            const display = (
              <RecipeDisplay
                outputQuantity={outputQuantity}
                outputShard={shards[step.outputShard]}
                input1Quantity={input1Shard.fuse_amount}
                input1Shard={input1Shard}
                input2Quantity={input2Shard.fuse_amount}
                input2Shard={input2Shard}
                showStep
                stepNumber={stepNumber}
              />
            );
            const alternativesButton = (
              <div className="flex items-center gap-2">
                {onShowAlternatives && (
                  <AlternativesButton
                    onClick={stopping(() =>
                      onShowAlternatives(step.outputShard, { currentRecipe: recipe, requiredQuantity: tree.craftsNeeded * outputQuantity }),
                    )}
                  />
                )}
              </div>
            );

            if (stepNumber !== 1) {
              return (
                <div key={stepIndex} className="pl-3 pr-1 py-1 rounded border border-slate-400/50 flex items-center justify-between">
                  {display}
                  {alternativesButton}
                </div>
              );
            }

            return (
              <div key={stepIndex} className="rounded border border-slate-400/50 overflow-hidden">
                <div
                  className="flex items-center justify-between w-full pl-3 pr-1 py-1 hover:bg-slate-800/50 transition-colors cursor-pointer"
                  onClick={stopping(onToggleFirstStep)}
                >
                  <div className="flex-1 text-left">
                    <div className="flex items-center space-x-2">
                      {renderChevron(firstStepExpanded)}
                      {display}
                    </div>
                  </div>
                  {alternativesButton}
                </div>
                {firstStepExpanded && (
                  <div className="border-t border-slate-400/50 pl-3 pr-0.5 py-0.5 space-y-1">
                    <div className="space-y-1">{firstStepInput}</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex gap-1.5 py-1 pl-2">
          <div className="text-slate-400 text-xs border-l-1 border-slate-500 pl-1.5">Cycle Fodder</div>
        </div>

        <div className="flex flex-col gap-0.5 mt-0.5">{fodder}</div>
      </div>
    )}
  </div>
);

interface RecipeDisplayProps {
  outputQuantity: number;
  outputShard: Shard;
  input1Quantity: number;
  input1Shard: Shard;
  input2Quantity: number;
  input2Shard: Shard;
  showStep?: boolean;
  stepNumber?: number;
}

/** Compact `<out> = <in1> + <in2>` used for cycle steps and sub-recipes. */
export const RecipeDisplay = ({
  outputQuantity,
  outputShard,
  input1Quantity,
  input1Shard,
  input2Quantity,
  input2Shard,
  showStep = false,
  stepNumber,
}: RecipeDisplayProps) => (
  <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
    {showStep && <span className="font-normal text-xs text-amber-300">Step {stepNumber} :</span>}

    <span className="text-white">{formatQuantity(outputQuantity)}x</span>
    <ShardChip shard={outputShard} />

    <span> = </span>

    <span className="text-slate-400">{formatQuantity(input1Quantity)}x</span>
    <ShardChip shard={input1Shard} />

    <span> + </span>

    <span className="text-slate-400">{formatQuantity(input2Quantity)}x</span>
    {/* Only this one falls back to the shard name when there is no description. */}
    <ShardChip shard={input2Shard} fallbackTitleToName />
  </div>
);

interface TreeShardChipProps {
  shard: Shard;
  /** The node's own output shard is bolder and carries a native title tooltip. */
  emphasis?: boolean;
}

/**
 * Headline variant of the shard chip: names truncate at 8rem so a long recipe still
 * fits on one row. Distinct enough from ui/ShardChip (different spacing, truncation,
 * inline alignment) that sharing one component would mean styling both by prop.
 */
const TreeShardChip = ({ shard, emphasis = false }: TreeShardChipProps) => {
  const shardDesc = SHARD_DESCRIPTIONS[shard.id as keyof typeof SHARD_DESCRIPTIONS];

  return (
    <Tooltip
      content={<ShardDescription record={shardDesc} />}
      title={shardDesc?.title}
      shardName={shard.name}
      shardIcon={shard.id}
      rarity={shard.rarity}
      family={shard.family}
      type={shard.type}
      shardId={shard.id}
      className="cursor-pointer mx-2"
    >
      <div className="flex items-center gap-2">
        <img src={shardIconUrl(shard.id)} alt={shard.name} className="w-5 h-5 object-contain inline-block align-middle flex-shrink-0" loading="lazy" />
        {emphasis ? (
          <span className={`font-medium ${getRarityColor(shard.rarity)} text-sm whitespace-nowrap truncate`} style={{ maxWidth: "8rem" }} title={shard.name}>
            {shard.name}
          </span>
        ) : (
          <span className={getRarityColor(shard.rarity) + " whitespace-nowrap truncate"} style={{ maxWidth: "8rem" }}>
            {shard.name}
          </span>
        )}
      </div>
    </Tooltip>
  );
};

interface RecipeSummaryProps {
  outputQuantity: number;
  outputShard: Shard;
  input1Quantity: number;
  input1Shard: Shard;
  input2Quantity: number;
  input2Shard: Shard;
}

/**
 * The headline row of an expanded recipe node: `<n>x Output = <a>x In1 + <b>x In2`.
 * Wider and truncating, unlike the compact RecipeDisplay used further down the tree.
 *
 * Quantities arrive whole (the calculator keeps node quantities integral); they are
 * formatted rather than floored so a fractional one would read as "0.2x" — visibly
 * odd — instead of silently collapsing to a "0x" node that still lists full inputs.
 */
export const RecipeSummary = ({ outputQuantity, outputShard, input1Quantity, input1Shard, input2Quantity, input2Shard }: RecipeSummaryProps) => (
  <div className="text-white flex items-center">
    <span className="font-medium text-sm">{formatQuantity(outputQuantity)}x</span>

    <TreeShardChip shard={outputShard} emphasis />

    <span className="text-slate-400 text-sm font-medium flex items-center">
      <span className="mr-2 text-white">=</span>
      <span>{formatQuantity(input1Quantity)}x</span>

      <TreeShardChip shard={input1Shard} />

      <span className="mr-2 text-white">+</span>
      <span>{formatQuantity(input2Quantity)}x</span>

      <TreeShardChip shard={input2Shard} />
    </span>
  </div>
);

/**
 * "Gecko" by Lorc (https://game-icons.net/1x1/lorc/gecko.html), CC BY 3.0
 * (https://creativecommons.org/licenses/by/3.0/). Inlined from react-icons' GiGecko so the tree
 * doesn't need the react-icons package for one icon.
 */
const GeckoIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 512 512" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M439.313 23.094c-14.073-.124-34.5 9.153-60.25 28.875-.54-.5-1.12-.986-1.72-1.44-9.96-7.527-24.127-5.554-31.656 4.407-7.408 9.803-5.613 23.7 3.938 31.313-4.674 14.337-1.07 28.65 7.094 40.125-.335 6.702-2.71 12.345-9.97 18-9.175 7.148-18.937 16.258-28.688 26.97-22.286-11.36-39.37-29.202-54-49.595l2.094-.875c36.75-15.54 22.554-40.264-11.03-26.063-6.733-15.916-14.667-22.693-20.75-22.843-8.893-.22-13.83 13.717-5.314 33.874-41.17 17.408-28.02 42.575 11.032 26.062l1.812-.78c14.265 27.902 33.188 47.988 57.5 62.81-17.14 22.89-32.872 50.29-43.47 80.095-14.762-11.55-29.08-16.705-43.467-16.624-19.66.11-39.445 9.975-60.564 26.47l-.594-.938c-22.67-35.828-47.807-22.65-23.906 15.125-31.142 19.703-20.793 46.652 15.156 23.906 19.496 30.818 45.243 18.597 23.907-15.126l-1.97-3.125c36.48-16.268 63.367-10.887 79.313 20.75-1.173 9.542-1.683 19.22-1.47 28.936-31.58 54.99-83.526 108.47-139.905 74.72C56.43 400.583 31.08 290.24 86.03 264.812c-88.86 14-72.12 158.155-11.343 202.093 68.89 49.802 177.1 9.79 226.47-67.5 9.23-9.248 18.042-19.363 26.343-30.125 28.19 9.79 47.533 34.53 54.78 66.564l-1.842-.125c-39.833-2.513-38.174 25.95-1.782 28.25-2.676 42.446 25.93 38.56 28.25 1.78 44.61 2.818 44.1-25.58 1.78-28.25l-3.436-.22c2.32-47.622-21.094-79.984-52.594-105.592 10.95-19.048 20.074-39.302 26.75-60.032 14.804 17.315 36.6 20.202 65.844 11.125 15.61 38.424 42.24 30.015 25.97-11.25 34.28-13.522 29.2-41.947-10.376-26.342-13.374-33.928-40.953-26.72-26.313 10.406l1.97 4.97c-27.402 6.667-38.812-5.483-47.938-26.127 3.577-21.29 4.258-42.663 1.375-63.375-1.377-9.886 5.03-15.268 11.875-20.437 8.062-.07 16.09-2.327 23.313-7.344 9.9 6.767 23.476 4.636 30.78-5.03 7.53-9.96 5.556-24.128-4.405-31.656-.673-.51-1.385-.984-2.094-1.406C469.22 52.58 464.05 23.31 439.312 23.094z" />
  </svg>
);

/** How many Pure Reptile procs the node needs, shown beside the fusion count. */
export const CrocodileProcsBadge = ({ procs }: { procs: number }) => (
  <Tooltip
    content={
      <>
        Crocodile has a chance to double the output of reptile recipes. You need <span className="text-green-400">{procs} Pure Reptile </span> triggers to have
        enough shards for the craft. This is based on average luck
      </>
    }
    title="Pure Reptile"
    shardName="Crocodile"
    shardIcon="R45"
    rarity="rare"
    className="cursor-help"
    showRomanNumerals={false}
  >
    <div className="flex items-center gap-1 px-[5px] py-1 text-xs bg-green-500/20 text-green-400 border border-green-500/30 rounded">
      <span className="text-xs text-green-300 font-extralight">{procs}</span>
      <GeckoIcon className="w-3 h-3 text-green-400" />
    </div>
  </Tooltip>
);

/** The gear that opens the alternative-recipe picker. Sits on every node kind. */
export const AlternativesButton = ({ onClick }: { onClick: (event: MouseEvent) => void }) => (
  <button
    onClick={onClick}
    className="p-1 bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/20 hover:border-blue-500/30 rounded transition-colors cursor-pointer"
    title="Show alternatives"
  >
    <Settings className="w-4 h-4 text-blue-300 hover:text-blue-200" />
  </button>
);

interface CycleHeaderProps {
  shard: Shard;
  quantity: number;
  runCount: number;
  crocProcs: number | null;
  isExpanded: boolean;
  ironManView: boolean;
  onToggle: () => void;
  onShowAlternatives?: () => void;
}

/** Header row of a cycle node — the toggle, craft count, and Pure Reptile badge. */
const CycleHeader = ({ shard, quantity, runCount, crocProcs, isExpanded, ironManView, onToggle, onShowAlternatives }: CycleHeaderProps) => (
  <div className="flex items-center justify-between w-full pl-3 pr-1 py-1 hover:bg-slate-800/50 transition-colors cursor-pointer" onClick={stopping(onToggle)}>
    <div className="flex-1 text-left">
      <div className="flex items-center space-x-2">
        {renderChevron(isExpanded)}
        <div className="flex items-center gap-3">
          <div className="text-xs text-amber-300">{runCount} crafts</div>
          <MoveRight className="w-4 text-amber-400" />
          <div className="flex items-center space-x-2 text-sm">
            <ShardInfo quantity={quantity} shard={shard} ironManView={ironManView} showRate={false} />
            <span className="px-1 py-0.4 text-xs bg-amber-500/20 text-amber-400 border border-amber-400/40 text-[11px] font-medium rounded-md">Cycle</span>
          </div>
        </div>
      </div>
    </div>
    <div className="flex items-center gap-1">
      <FusionCount crafts={runCount} />
      {crocProcs !== null && <CrocodileProcsBadge procs={crocProcs} />}
      {onShowAlternatives && <AlternativesButton onClick={stopping(onShowAlternatives)} />}
    </div>
  </div>
);
