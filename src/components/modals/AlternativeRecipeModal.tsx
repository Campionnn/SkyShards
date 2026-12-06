import { useEffect, useMemo, useState } from "react";
import { Plus, ChevronDown } from "lucide-react";
import { cn, DialogFrame, KitInput, ModalDialog, Pill, Popover, Spinner } from "../ui";
import { NAME_AND_FAMILY_FILTER_CONFIG, formatLargeNumber, formatTime, getRarityColor, matchesSearchQuery, shardIconUrl } from "../../utilities";
import type { AlternativeRecipeOption, CalculationParams, Data, Recipe, Shard } from "../../types/types";
import { CalculationService } from "../../services";
import { dropdownOrder, processAlternatives, sortGroup, sortedGroupKeys, type Alternatives } from "./alternativeOptions";
import { SearchInput } from "./shardPicker";
import { EMPTY_STATE, OPTION_ROW, QTY } from "./styles";

interface AlternativeRecipeModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The direct-acquisition option, plus fusion alternatives grouped by shared input. */
  alternatives: Alternatives;
  onSelect: (recipe: Recipe | null) => void;
  shardName: string;
  data: Data;
  loading: boolean;
  requiredQuantity?: number;
  params: CalculationParams;
}

/** What the modal's option rows need to show cost and pick a recipe. */
interface OptionContext {
  shards: Data["shards"];
  outputShard: Shard | undefined;
  shardName: string;
  format: (value: number) => string;
  /** The role colour of a total: time (Ironman) or coins (Normal). */
  totalTone: string;
  /** Total cost of `requiredQuantity` shards via the option, or null when no quantity is known. */
  totalFor: (option: AlternativeRecipeOption) => number | null;
  select: (recipe: Recipe | null) => void;
}

/** The recipe in use: selected look, not pickable again. */
const optionState = (isCurrent: boolean) => (isCurrent ? "border-select/60 bg-select/10 hover:border-select/60 hover:bg-select/10" : "");

const CurrentBadge = () => <Pill tone="select">Current</Pill>;

const OptionCost = ({ option, context }: { option: AlternativeRecipeOption; context: OptionContext }) => {
  const total = context.totalFor(option);
  return (
    <span className="block text-right tabular-nums">
      <span className="block text-secondary text-fg-body">{context.format(option.timePerShard)}</span>
      {total !== null && <span className={cn("block text-secondary", context.totalTone)}>Total: {context.format(total)}</span>}
    </span>
  );
};

const ShardAmount = ({ quantity, shardId, shard }: { quantity: number; shardId: string; shard: Shard | undefined }) => (
  <span className="flex items-center gap-1.5">
    <span className={QTY}>{quantity}x</span>
    {shard && <img src={shardIconUrl(shardId)} alt={shard.name} className="size-4 object-contain" loading="lazy" />}
    <span className={shard ? getRarityColor(shard.rarity) : "text-fg-body"}>{shard?.name}</span>
  </span>
);

const DirectOption = ({ option, context, rateAsCoinValue }: { option: AlternativeRecipeOption; context: OptionContext; rateAsCoinValue: boolean }) => {
  // Not obtainable directly at all.
  if (option.timePerShard === Infinity) return null;

  return (
    <button type="button" onClick={() => context.select(option.recipe)} className={cn(OPTION_ROW, optionState(option.isCurrent))} disabled={option.isCurrent}>
      <span className="flex items-center gap-2">
        <span aria-hidden className="size-2 rounded-full bg-fg-meta" />
        <span className="text-body font-medium text-fg">{rateAsCoinValue ? "Buy from Bazaar" : "Direct"}</span>
        {option.isCurrent && <CurrentBadge />}
      </span>
      <OptionCost option={option} context={context} />
    </button>
  );
};

/** One fusion recipe as `a + b = output`, stacked on mobile. */
const FusionOption = ({ option, context }: { option: AlternativeRecipeOption; context: OptionContext }) => {
  if (!option.recipe) return null;
  const [firstInput, partner] = option.recipe.inputs;
  const firstShard = context.shards[firstInput];
  const partnerShard = context.shards[partner];
  if (!firstShard || !partnerShard) return null;

  const { outputShard, shardName } = context;
  const outputClass = outputShard ? getRarityColor(outputShard.rarity) : "text-fg-body";
  const outputIcon = outputShard && <img src={shardIconUrl(outputShard.id)} alt={outputShard.name} className="size-4 object-contain" loading="lazy" />;

  return (
    <button type="button" onClick={() => context.select(option.recipe)} className={cn(OPTION_ROW, optionState(option.isCurrent))} disabled={option.isCurrent}>
      <span className="flex min-w-0 items-center gap-3 text-body text-nowrap">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-fg-meta" />
        <span className="flex flex-col sm:hidden">
          <span className="mb-1 ml-5">
            <ShardAmount quantity={firstShard.fuse_amount} shardId={firstInput} shard={firstShard} />
          </span>
          <span className="mb-1 flex items-center gap-1.5">
            <span className="mr-1 text-fg-meta">+</span>
            <ShardAmount quantity={partnerShard.fuse_amount} shardId={partner} shard={partnerShard} />
          </span>
          <span className="my-1 border-t border-line-strong" />
          <span className="ml-5 flex items-center gap-1.5">
            <span className={QTY}>{option.recipe.outputQuantity}x</span>
            {outputIcon}
            <span className={outputClass}>{shardName}</span>
          </span>
        </span>
        <span className="hidden items-center gap-1.5 sm:flex">
          <ShardAmount quantity={firstShard.fuse_amount} shardId={firstInput} shard={firstShard} />
          <span className="mx-0.5 text-fg-meta">+</span>
          <ShardAmount quantity={partnerShard.fuse_amount} shardId={partner} shard={partnerShard} />
          <span className="mx-0.5 text-fg-meta">=</span>
          <span className="flex items-center gap-1.5">
            <span className={QTY}>{option.recipe.outputQuantity}x</span>
            {outputIcon}
            <span className={outputClass}>{shardName}</span>
          </span>
        </span>
        {option.isCurrent && <CurrentBadge />}
      </span>
      <OptionCost option={option} context={context} />
    </button>
  );
};

/** `+ 2x Partner` with Reptile/Current badges: a dropdown row naming the group's other input. */
const PartnerSummary = ({ partnerId, partner, isCurrent }: { partnerId: string; partner: Shard | undefined; isCurrent: boolean }) => (
  <span className="flex min-w-0 items-center gap-1.5 text-secondary">
    <Plus aria-hidden className="size-3.5 shrink-0 text-fg-meta" />
    <span className="tabular-nums text-fg-body">{partner?.fuse_amount || 2}x</span>
    <img src={shardIconUrl(partnerId)} alt={partner?.name} className="size-4 object-contain" loading="lazy" />
    <span className={cn("truncate", partner ? getRarityColor(partner.rarity) : "text-fg-body")}>{partner?.name || partnerId}</span>
    {partner?.family?.includes("Reptile") && <Pill>Reptile</Pill>}
    {isCurrent && <CurrentBadge />}
  </span>
);

interface FusionGroupProps {
  groupShard: string;
  options: AlternativeRecipeOption[];
  context: OptionContext;
}

/**
 * Every recipe sharing `groupShard` as an input: the chosen one shown as an option, and
 * a searchable list of the partners (a kit Popover) to switch between them.
 */
const FusionGroup = ({ groupShard, options, context }: FusionGroupProps) => {
  const [chosenIndex, setChosenIndex] = useState<number | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);

  const { shards } = context;
  const group = sortGroup(options);
  const partnerOf = ([a, b]: [string, string]) => (groupShard === a ? b : a);
  // Until the user picks one, show the current recipe (or the fastest).
  const currentIndex = group.findIndex((option) => option.isCurrent);
  const selectedIndex = chosenIndex ?? (currentIndex >= 0 ? currentIndex : 0);
  const selectedOption = group[selectedIndex] || group[0];
  const groupShardData = shards[groupShard];

  const listed = query.trim()
    ? group.filter((option) => {
        const partner = option.recipe && shards[partnerOf(option.recipe.inputs)];
        return !!partner && matchesSearchQuery(partner, query, NAME_AND_FAMILY_FILTER_CONFIG);
      })
    : dropdownOrder(group, shards);

  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center gap-2">
        {groupShardData && (
          <>
            <img src={shardIconUrl(groupShard)} alt={groupShardData.name} className="size-5 object-contain" loading="lazy" />
            <span className={cn("text-body font-semibold", getRarityColor(groupShardData.rarity))}>{groupShardData.name}</span>
            <span className="text-secondary tabular-nums text-fg-meta">
              ({group.length} recipe{group.length !== 1 ? "s" : ""})
            </span>
          </>
        )}
      </div>

      {selectedOption && <FusionOption option={selectedOption} context={context} />}

      {group.length > 1 && (
        <div className="mt-3" data-dropdown-container>
          <button
            ref={setAnchor}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
            className="focus-ring flex w-full cursor-pointer items-center justify-between gap-2 rounded-control border border-line-control bg-surface-well px-3 py-2.5 text-left transition-colors duration-(--duration-hover) hover:bg-surface-hover"
          >
            {selectedOption?.recipe && (
              <PartnerSummary
                partnerId={partnerOf(selectedOption.recipe.inputs)}
                partner={shards[partnerOf(selectedOption.recipe.inputs)]}
                isCurrent={selectedOption.isCurrent}
              />
            )}
            <span className="flex shrink-0 items-center gap-2">
              {selectedOption && <OptionCost option={selectedOption} context={context} />}
              <ChevronDown
                aria-hidden
                className={cn("size-4 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy", isOpen && "rotate-180")}
              />
            </span>
          </button>

          <Popover
            anchor={anchor}
            open={isOpen}
            onClose={() => setIsOpen(false)}
            label={`Other recipes with ${groupShardData?.name ?? groupShard}`}
            width={anchor?.offsetWidth}
            className="p-0"
          >
            <div className="border-b border-line p-2">
              <SearchInputSmall value={query} onChange={setQuery} />
            </div>
            <div className="scrollbar-dark max-h-52 overflow-y-auto overscroll-contain p-1">
              {listed.length === 0 ? (
                <div className="px-4 py-3 text-center text-secondary text-fg-muted">No shards found</div>
              ) : (
                listed.map((option, idx) => {
                  if (!option.recipe) return null;
                  const partnerId = partnerOf(option.recipe.inputs);
                  const index = group.indexOf(option);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setChosenIndex(index);
                        setIsOpen(false);
                      }}
                      className={cn(
                        "focus-ring-inset flex w-full cursor-pointer items-center justify-between gap-2 rounded-control px-3 py-2.5 text-left transition-colors duration-(--duration-hover)",
                        index === selectedIndex ? "bg-select/10" : "hover:bg-surface-hover",
                      )}
                    >
                      <PartnerSummary partnerId={partnerId} partner={shards[partnerId]} isCurrent={option.isCurrent} />
                      <OptionCost option={option} context={context} />
                    </button>
                  );
                })
              )}
            </div>
          </Popover>
        </div>
      )}
    </div>
  );
};

/** The partner list's own search (first focus when the list opens). */
const SearchInputSmall = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <KitInput
    type="text"
    data-autofocus
    placeholder="Search name or family..."
    aria-label="Search name or family"
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className="h-7 w-full text-secondary"
  />
);

/** Picker for how a tree node's shard is obtained: directly, or via any fusion recipe that makes it. */
export const AlternativeRecipeModal = ({
  isOpen,
  onClose,
  alternatives,
  onSelect,
  shardName,
  data,
  loading,
  requiredQuantity = 1,
  params,
}: AlternativeRecipeModalProps) => {
  const [searchQuery, setSearchQuery] = useState("");

  // Each new set of alternatives starts with every group's dropdown reset.
  const [generation, setGeneration] = useState(0);
  const [lastAlternatives, setLastAlternatives] = useState(alternatives);
  if (alternatives !== lastAlternatives) {
    setLastAlternatives(alternatives);
    setGeneration(generation + 1);
  }

  useEffect(() => {
    if (!isOpen) setSearchQuery("");
  }, [isOpen]);

  const outputShard = useMemo(
    () => (data?.shards ? Object.values(data.shards).find((shard) => shard.name === shardName) : undefined),
    [data?.shards, shardName],
  );
  const processed = useMemo(() => processAlternatives(alternatives, data?.shards, searchQuery), [alternatives, searchQuery, data?.shards]);

  if (!isOpen) return null;

  // A reptile recipe can overshoot: Crocodile multiplies its output, and crafts are whole.
  const totalFor = (option: AlternativeRecipeOption) => {
    if (!(requiredQuantity > 0)) return null;
    if (!option.recipe?.isReptile) return option.timePerShard * requiredQuantity;
    const { crocodileMultiplier } = CalculationService.getInstance().calculateMultipliers(params);
    const outputPerCraft = option.recipe.outputQuantity * crocodileMultiplier;
    return option.timePerShard * Math.ceil(requiredQuantity / outputPerCraft) * outputPerCraft;
  };

  const context: OptionContext = {
    shards: data?.shards ?? {},
    outputShard,
    shardName,
    format: params.rateAsCoinValue ? formatLargeNumber : formatTime,
    totalTone: params.rateAsCoinValue ? "text-coin" : "text-time",
    totalFor,
    select: (recipe) => {
      onSelect(recipe);
      onClose();
    },
  };

  const fusionCount = Object.values(processed.grouped).reduce((sum, group) => sum + group.length, 0);
  const isEmpty = processed.direct === null && fusionCount === 0;

  return (
    <ModalDialog labelledBy="alternative-recipe-title" onClose={onClose} maxWidth="max-w-3xl">
      <DialogFrame
        id="alternative-recipe-title"
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            Alternative Recipes
            <span className="flex min-w-0 items-center gap-1 text-body font-normal text-fg-muted">
              <span>for</span>
              {outputShard && <img src={shardIconUrl(outputShard.id)} alt="" className="size-5 object-contain" loading="lazy" />}
              <span className={cn("truncate", outputShard ? getRarityColor(outputShard.rarity) : "text-fg-muted")}>{shardName}</span>
            </span>
          </span>
        }
        onClose={onClose}
        toolbar={<SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search by input shard name or family..." />}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 text-secondary text-fg-muted">
            <span>Recipes grouped by most common input • Best options shown first</span>
            <span className="tabular-nums">
              {processed.direct && processed.direct.timePerShard !== Infinity ? "1 direct + " : ""}
              {fusionCount} fusion recipe{fusionCount !== 1 ? "s" : ""}
              {searchQuery && ` (filtered)`}
            </span>
          </div>
        }
      >
        {loading ? (
          <div role="status" aria-label="Loading alternatives" className="flex items-center justify-center py-12">
            <Spinner className="size-8 text-go-fg" />
          </div>
        ) : isEmpty ? (
          <div className={EMPTY_STATE}>{searchQuery ? `No alternatives found matching "${searchQuery}"` : "No alternatives found"}</div>
        ) : (
          <div className="space-y-4">
            {processed.direct && <DirectOption option={processed.direct} context={context} rateAsCoinValue={params.rateAsCoinValue} />}
            {sortedGroupKeys(processed.grouped).map((groupShard) => (
              <FusionGroup key={`${generation}-${groupShard}`} groupShard={groupShard} options={processed.grouped[groupShard]} context={context} />
            ))}
          </div>
        )}
      </DialogFrame>
    </ModalDialog>
  );
};
