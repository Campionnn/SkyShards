import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import {
  CalculatorForm,
  CalculationResults,
  InventoryCalculationResults,
  InventoryManagementModal,
  ActiveAlternativesModal,
  InventoryOptimizerModal,
  InventoryPanel,
  CalculationProgress,
  CalculatorEmptyState,
  CalculatorErrorState,
  RecalculatingOverlay,
  remainingToMax,
  useTreeExpansion,
} from "../components";
import { useCustomRates, useCalculatorState } from "../hooks";
import { useFirstRunPending, useOwnManageInventory, useYou } from "../features/profile";
import { FirstRunCard } from "../features/profile/FirstRunCard";
import { recordProfileChoice } from "../features/profile/firstRun";
import { ImportBadge } from "../features/import/ImportBadge";
import { ImportEntry } from "../features/import/ImportEntry";
import { DataService, NON_ATTRIBUTE_SHARDS, type CompletionStep } from "../services";
import type { CalculationFormData } from "../schemas";
import type { RecipeOverride, Shard } from "../types/types";
import { loadRecipeOverrides, saveRecipeOverrides, type ProfileType } from "../utilities";
import { hasTarget, isTargetChange } from "./calculator/calculations";
import { useCalculation } from "./calculator/useCalculation";
import { useCalculatorDeepLink } from "./calculator/useDeepLink";
import { useInventoryState } from "./calculator/useInventoryState";
import { useInventoryOptimizer } from "./calculator/useInventoryOptimizer";

/** Multi-shard mode: add a shard to the selection for `quantity`, or set its quantity if it is already selected. */
const withSelectedShard = (form: CalculationFormData, shard: Shard, quantity: number): CalculationFormData => {
  const keys = form.selectedShardKeys ?? [];
  const quantities = form.shardQuantities ?? [];
  return {
    ...form,
    selectedShardKeys: keys.includes(shard.id) ? keys : [...keys, shard.id],
    shardQuantities: quantities.some((item) => item.shard.id === shard.id)
      ? quantities.map((item) => (item.shard.id === shard.id ? { ...item, quantity } : item))
      : [...quantities, { shard, quantity }],
  };
};

/** The Hypixel import's provenance badges after the four imported fields' titles (IMP-06). */
const IMPORT_BADGES = {
  hunterFortune: <ImportBadge field="hunterFortune" />,
  safariFortune: <ImportBadge field="safariFortune" />,
  shardLevels: <ImportBadge field="shardLevels" />,
  kuudraTier: <ImportBadge field="kuudraTier" />,
};

/**
 * The calculator: settings form in the sidebar, results on the right.
 *
 * Every form change reaches `handleCalculate`, which schedules a debounced run (see
 * useCalculation). Runs also restart when anything else that feeds them changes:
 * custom rates, recipe overrides, or the inventory.
 */
export const CalculatorPage = () => {
  const { form, setForm } = useCalculatorState();
  const { customRates } = useCustomRates();
  const { useInventory, setUseInventory, inventory, setInventory, ownedAttributes, setOwnedAttributes, disabledShards, setDisabledShards } =
    useInventoryState();
  const [recipeOverrides, setRecipeOverrides] = useState<RecipeOverride[]>(loadRecipeOverrides);
  useEffect(() => saveRecipeOverrides(recipeOverrides), [recipeOverrides]);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  /** First visit (D8): the inline Choose Profile card instead of the Welcome modal. */
  const firstRun = useFirstRunPending();
  const [showInventoryModal, setShowInventoryModal] = useState(false);
  const [activeAlternativesOpen, setActiveAlternativesOpen] = useState(false);
  const [showOptimizer, setShowOptimizer] = useState(false);
  /** Multi-shard mode: the selected shard whose own tree is shown. */
  const [materialTreeShardKey, setMaterialTreeShardKey] = useState("");
  const inventoryTree = useTreeExpansion();
  /** An optimizer step opened in the calculator is planned against the inventory that step had (B16), until the target or the inventory changes. */
  const [stepInventory, setStepInventory] = useState<{ shardName: string; inventory: Map<string, number> } | null>(null);
  const calculationInventory = stepInventory && stepInventory.shardName === form.shard ? stepInventory.inventory : inventory;

  const {
    outcome,
    outcomeForm,
    error,
    isCalculating,
    isSlow,
    isPending,
    progress,
    schedule: scheduleRun,
    retry,
  } = useCalculation({
    customRates,
    recipeOverrides,
    useInventory,
    inventory: calculationInventory,
    disabledShards,
    ownedAttributes,
  });

  // Every run the page asks for goes through here, so the effect below can tell the page's own form edits from outside ones.
  const scheduledFormRef = useRef<CalculationFormData | null>(null);
  const runsAskedRef = useRef(0);
  const schedule = useCallback(
    (formData: CalculationFormData, delay: number) => {
      scheduledFormRef.current = formData;
      runsAskedRef.current += 1;
      scheduleRun(formData, delay);
    },
    [scheduleRun],
  );

  // Assigned during render, not in an effect: CalculatorForm's effects run before this
  // component's, and when one of them resubmits the form, handleCalculate must already
  // compare against the form that was just rendered.
  const formRef = useRef(form);
  formRef.current = form;

  const handleCalculate = useCallback(
    (formData: CalculationFormData) => {
      const previous = formRef.current;
      setForm(formData);
      schedule(formData, isTargetChange(previous, formData) ? 100 : 300);
    },
    [setForm, schedule],
  );

  // Recalculate when an input outside the form changes. The inventory, its disabled shards and the
  // owned attributes only feed a run while Use Inventory is on (B13: editing them used to recalculate
  // the standard result for nothing); turning it on recalculates with their latest values.
  const inventoryForRuns = useInventory ? inventory : null;
  const disabledShardsForRuns = useInventory ? disabledShards : null;
  const ownedAttributesForRuns = useInventory ? ownedAttributes : null;
  useEffect(() => {
    if (hasTarget(formRef.current)) schedule(formRef.current, 150);
  }, [customRates, recipeOverrides, inventoryForRuns, useInventory, disabledShardsForRuns, ownedAttributesForRuns, schedule]);

  // Editing the inventory ends an opened optimizer step's own inventory.
  useEffect(() => setStepInventory(null), [inventory]);

  // The form changed outside the page and its form (the header chip's Ironman ↔ Normal switch; an import that sets the
  // shard levels): recalculate, once. Skipped: a form the page handed to `schedule` itself, and a commit in which
  // something already asked for a run, e.g. a child asking for a newer form (CalculatorForm swapping the craft penalty to
  // the new profile's default: that form renders next, and it is the one scheduled) or the effect above. All layout
  // effects run before any passive one, so `runsAtCommitRef` holds the count from before this commit's effects. After the
  // other effects on purpose: they run in order.
  const seenFormRef = useRef(form);
  const runsAtCommitRef = useRef(0);
  useLayoutEffect(() => {
    runsAtCommitRef.current = runsAskedRef.current;
  });
  useEffect(() => {
    const previous = seenFormRef.current;
    seenFormRef.current = form;
    if (form === previous || form === scheduledFormRef.current || runsAskedRef.current !== runsAtCommitRef.current) return;
    if (hasTarget(form)) schedule(form, isTargetChange(previous, form) ? 100 : 300);
  }, [form, schedule]);

  // The header chip's "Manage Inventory" opens this page's dialog (attribute click = target, import = levels).
  useOwnManageInventory(() => setShowInventoryModal(true));

  // The first-run choice (or its ✕, which keeps the current profile): skyshards_profile_type, Auto Save on for a first
  // visit (calculator_save_enabled), and the form's profile, as the Welcome modal's choice did.
  // An import applied while Choose Profile shows answers it (owner decision 3): record the profile the import left in the
  // form. Nothing else: the import already wrote the form, and its one recalculation is the outside-form effect's.
  const importTime = useYou((you) => you.profileMeta?.lastImportTime ?? null);
  const importTimeAtStart = useRef(importTime);
  useEffect(() => {
    if (firstRun && importTime !== null && importTime !== importTimeAtStart.current) recordProfileChoice(form.ironManView ? "ironman" : "normal");
  }, [firstRun, importTime, form.ironManView]);

  const handleSelectProfile = (profile: ProfileType) => {
    recordProfileChoice(profile);
    const newForm = { ...form, ironManView: profile === "ironman" };
    setForm(newForm);
    schedule(newForm, 100);
  };

  const handleUseInventoryChange = (enabled: boolean) => {
    setUseInventory(enabled);
    // The effect above recalculates too; scheduling here as well marks the run pending in this
    // same render, so the other mode's result stays up (as a stale result) instead of blinking out.
    if (hasTarget(formRef.current)) schedule(formRef.current, 150);
  };

  // Clicking an attribute in the inventory modal targets that shard, for what is left to max it.
  // In multi-shard mode it joins the selection instead (before, the click set the hidden single
  // target and nothing visible happened); Chameleon, which Select Shards doesn't offer, is
  // targeted on its own.
  const handleShardClickFromInventory = async (shardKey: string) => {
    try {
      const shards = await DataService.getInstance().loadShards();
      const shard = shards.find((s) => s.id === shardKey);
      if (!shard) return;
      const quantity = remainingToMax(shard.rarity, ownedAttributes.get(shardKey));
      const current = formRef.current;
      const updatedForm =
        current.materialsOnly && !NON_ATTRIBUTE_SHARDS.has(shardKey)
          ? withSelectedShard(current, shard, quantity)
          : { ...current, shard: shard.name, quantity, materialsOnly: false };
      setForm(updatedForm);
      schedule(updatedForm, 100);
    } catch (error) {
      console.error("Failed to load shard from key:", error);
    }
  };

  // A deep link (/?shard=…&qty=…, /?targets=…) sets the target(s) the way the inventory click does, and calculates.
  // Multi-Shard Mode doesn't offer Chameleon: a link with nothing else targets it on its own.
  useCalculatorDeepLink((link) => {
    const current = formRef.current;
    const targets = link.kind === "multi" ? link.targets.filter((target) => !NON_ATTRIBUTE_SHARDS.has(target.shard.id)) : [];
    const single = link.kind === "single" ? link : link.targets[0];
    const updatedForm: CalculationFormData =
      targets.length > 0
        ? {
            ...current,
            materialsOnly: true,
            selectedShardKeys: targets.map((target) => target.shard.id),
            shardQuantities: targets.map(({ shard, quantity }) => ({ shard, quantity })),
          }
        : { ...current, shard: single.shard.name, quantity: single.quantity, materialsOnly: false };
    setForm(updatedForm);
    schedule(updatedForm, 100);
  });

  // The plan lives here, not in the modal, so closing it (e.g. to open a step in the calculator) keeps it.
  const optimizer = useInventoryOptimizer({ form, customRates, recipeOverrides, inventory, disabledShards, ownedAttributes });
  const openOptimizer = () => {
    optimizer.ensurePlan();
    setShowOptimizer(true);
  };

  // A step of the optimizer's plan, opened as an inventory calculation: the step's own quantity,
  // planned against what the absorbs and earlier steps left (B16), so the numbers match the step
  // the user was reading. The target's owned shards are already counted as absorbed there.
  const handleOpenFromOptimizer = async (step: CompletionStep) => {
    const shards = await DataService.getInstance().loadShards();
    const shard = shards.find((s) => s.id === step.shardId);
    if (!shard) return;
    const quantity = step.quantity;
    const updatedForm = { ...formRef.current, shard: shard.name, quantity, materialsOnly: false };
    setUseInventory(true);
    setStepInventory({ shardName: shard.name, inventory: step.inventoryBefore });
    setForm(updatedForm);
    schedule(updatedForm, 100);
  };

  const resetRecipeOverrides = () => setRecipeOverrides([]);
  const removeRecipeOverride = (shardId: string) => setRecipeOverrides((overrides) => overrides.filter((override) => override.shardId !== shardId));

  // Only show a result computed in the mode currently selected, except while its replacement is
  // on the way: then the last result stays up (rendered as it was calculated) so nothing blinks out.
  const inventoryMode = useInventory && !form.materialsOnly;
  const shown = outcome && outcomeForm && (isPending || (outcome.mode === "inventory") === inventoryMode) ? outcome : null;
  const shownForm = outcomeForm ?? form;
  const sharedResultProps = {
    recipeOverrides,
    onRecipeOverridesUpdate: setRecipeOverrides,
    onShowActiveAlternatives: () => setActiveAlternativesOpen(true),
    ironManView: shownForm.ironManView,
  };

  return (
    <>
      <div className="min-h-screen space-y-3 py-4">
        <div className="grid grid-cols-1 @3xl:grid-cols-[minmax(22.5rem,2fr)_minmax(0,5fr)] gap-1 @3xl:gap-4">
          {/* Configuration Panel */}
          <div className="min-w-0">
            {/* First visit: Choose Profile, with Import from Hypixel inside it (owner decision 3); else the import entry (IMP-09).
                At the top of the settings, above Show Configuration on phones, so it is never hidden. */}
            {firstRun ? (
              <FirstRunCard current={form.ironManView ? "ironman" : "normal"} onChoose={handleSelectProfile} className="mb-3" />
            ) : (
              <ImportEntry variant="settings" className="mb-3" />
            )}
            <div className="@3xl:hidden mb-3">
              <button
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="w-full px-3 py-2.5 bg-purple-500/10 border border-purple-500/20 hover:border-purple-400/30 rounded-md text-white hover:bg-purple-500/20 flex items-center justify-center space-x-2 transition-colors duration-200 font-medium text-sm cursor-pointer"
              >
                {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                <span>{sidebarOpen ? "Hide" : "Show"} Configuration</span>
              </button>
            </div>

            <div className={`${sidebarOpen ? "block" : "hidden @3xl:block"} space-y-3`}>
              <InventoryPanel
                inventorySize={inventory.size}
                attributeCount={ownedAttributes.size}
                onManage={() => setShowInventoryModal(true)}
                onOptimize={openOptimizer}
              />
              <CalculatorForm
                onSubmit={handleCalculate}
                ownedAttributes={ownedAttributes}
                useInventory={useInventory}
                onUseInventoryChange={handleUseInventoryChange}
                badges={IMPORT_BADGES}
              />
            </div>
          </div>

          {/* Results Panel */}
          <div className="@container min-w-0 space-y-3">
            {isCalculating && !shown && <CalculationProgress progress={progress} />}

            {/* Results stay mounted while recalculating (tree expansion survives); a slow run shows its progress over them. */}
            {shown && (
              <div aria-busy={isPending}>
                {isSlow && <RecalculatingOverlay progress={progress} />}

                {shown.mode === "inventory" && (
                  <InventoryCalculationResults
                    {...sharedResultProps}
                    result={shown.result}
                    data={shown.data}
                    params={shown.params}
                    targetShardName={shown.targetShardName}
                    targetShard={shown.targetShardKey}
                    expandedStates={inventoryTree.expandedStates}
                    onToggle={inventoryTree.toggle}
                    onExpandAll={inventoryTree.expandAll}
                    onCollapseAll={inventoryTree.collapseAll}
                    inventory={calculationInventory}
                    disabledShards={disabledShards}
                    onDisabledShardsChange={setDisabledShards}
                  />
                )}

                {shown.mode === "standard" && (
                  <CalculationResults
                    {...sharedResultProps}
                    result={shown.result}
                    data={shown.data}
                    params={shown.params}
                    targetShardName={shown.targetShardName}
                    targetShard={shown.targetShardKey}
                    materialsOnly={shownForm.materialsOnly}
                    materialShardResults={shown.perShardResults}
                    materialTreeShardKey={materialTreeShardKey}
                    onMaterialTreeShardChange={setMaterialTreeShardKey}
                    remainingInventory={shown.remainingInventory}
                    inventory={inventory}
                    disabledShards={disabledShards}
                    onDisabledShardsChange={setDisabledShards}
                  />
                )}
              </div>
            )}

            {!shown && !isCalculating && (error ? <CalculatorErrorState error={error} onRetry={retry} /> : <CalculatorEmptyState />)}
          </div>
        </div>
      </div>

      <InventoryManagementModal
        open={showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
        inventory={inventory}
        ownedAttributes={ownedAttributes}
        onInventoryChange={setInventory}
        onOwnedAttributesChange={setOwnedAttributes}
        disabledShards={disabledShards}
        onDisabledShardsChange={setDisabledShards}
        onShardClick={handleShardClickFromInventory}
      />

      <InventoryOptimizerModal
        open={showOptimizer}
        onClose={() => setShowOptimizer(false)}
        state={optimizer.state}
        settings={optimizer.settings}
        onSettingsChange={optimizer.setSettings}
        isStale={optimizer.isStale}
        onRecalculate={optimizer.recalculate}
        onOpenInCalculator={(step) => {
          handleOpenFromOptimizer(step).catch((error) => console.error("Failed to open shard from optimizer:", error));
        }}
      />

      {/* Lives here, not in the results, so it stays open while the tree recalculates. */}
      <ActiveAlternativesModal
        open={activeAlternativesOpen}
        onClose={() => setActiveAlternativesOpen(false)}
        recipeOverrides={recipeOverrides}
        rateAsCoinValue={!form.ironManView}
        onRemove={removeRecipeOverride}
        onRemoveAll={resetRecipeOverrides}
      />
    </>
  );
};
