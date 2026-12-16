import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ToolLayout, useToolLayoutMode } from "../../components/ui";
import { ActiveAlternativesModal } from "../../components/modals/ActiveAlternativesModal";
import { InventoryManagementModal } from "../../components/modals/InventoryManagementModal";
import { InventoryOptimizerModal } from "../../components/modals/InventoryOptimizerModal";
import { maxQuantityForRarity, remainingToMax } from "../../constants";
import { useCalculatorState, useCustomRates, useShards } from "../../hooks";
import { hasTarget, isTargetChange } from "../../pages/calculator/calculations";
import { useCalculation } from "../../pages/calculator/useCalculation";
import { useCalculatorDeepLink } from "../../pages/calculator/useDeepLink";
import { useInventoryOptimizer } from "../../pages/calculator/useInventoryOptimizer";
import { useInventoryState } from "../../pages/calculator/useInventoryState";
import type { CalculationFormData } from "../../schemas";
import type { CompletionStep } from "../../services";
import type { RecipeOverride } from "../../types/types";
import { compareShardKeys, loadRecipeOverrides, saveRecipeOverrides, type ProfileType } from "../../utilities";
import { useFirstRunPending, useOwnManageInventory, useYou } from "../profile";
import { recordProfileChoice } from "../profile/firstRun";
import { CalculatorContext, type CalculatorApi, type CalculatorStatus } from "./context";
import { outcomeTargetsOf } from "./outcome";
import { PhoneBar } from "./PhoneBar";
import { ResultsColumn } from "./results/ResultsColumn";
import { SettingsColumn } from "./settings/SettingsColumn";
import { formWithTargets, isSingleOnly, type Target } from "./targets";
import { FusionTreeCard } from "./tree/FusionTreeCard";
import { InspectorRail } from "./tree/InspectorRail";
import { TreeStateProvider } from "./tree/TreeStateProvider";
import { useTargetActionsFor } from "./useTargetActions";

/** Ironman craft penalty is seconds per fusion; Normal is coins per fusion. */
const defaultCraftPenalty = (ironManView: boolean) => (ironManView ? 0.8 : 1000);

/**
 * The Calculator (P5 build, docs/revamp/calculator-revamp.md): settings column · results · inspector rail (ToolLayout), on
 * one contract (`CalculatorContext`, context.ts) the blocks read. This shell owns the calculation (debounced runs on the
 * engine worker, useCalculation), the target list → form projection, the inventory and pinned recipes, the dialogs
 * (Manage Inventory, Optimize Inventory, Active Alternatives), deep links, the optimizer hand-off, the first-run choice and
 * the phone bar.
 *
 * Runs: a target-list change 100 ms after it (through the projection effect), a settings edit 300 ms, custom rates /
 * pins / Use Inventory (and the inventory while Use Inventory is on, B13) 150 ms, and a form change from outside the page
 * (the header chip's profile switch, an import) once, by the outside-form effect.
 */
export const CalculatorShell = () => {
  const { form, setForm, saveEnabled, setSaveEnabledState, targets, setTargets } = useCalculatorState();
  const { customRates } = useCustomRates();
  const { useInventory, setUseInventory, inventory, setInventory, ownedAttributes, setOwnedAttributes, disabledShards, setDisabledShards } =
    useInventoryState();
  const [recipeOverrides, setRecipeOverrides] = useState<RecipeOverride[]>(loadRecipeOverrides);
  useEffect(() => saveRecipeOverrides(recipeOverrides), [recipeOverrides]);
  const { shards } = useShards();
  const byId = useMemo(() => new Map(shards.map((shard) => [shard.id, shard])), [shards]);
  const labels = useMemo(() => Object.fromEntries(shards.map((s) => [s.id, { name: s.name, rarity: s.rarity }])), [shards]);

  const firstRun = useFirstRunPending();
  const [showInventoryModal, setShowInventoryModal] = useState(false);
  const [activeAlternativesOpen, setActiveAlternativesOpen] = useState(false);
  const [showOptimizer, setShowOptimizer] = useState(false);
  const layoutRef = useRef<HTMLDivElement>(null);
  const layout = useToolLayoutMode(layoutRef);

  /** An optimizer step opened here is planned against the inventory that step had (B16), while it is the only target and until the inventory changes. */
  const [stepInventory, setStepInventory] = useState<{ shardId: string; inventory: Map<string, number> } | null>(null);
  const stepActive = stepInventory !== null && targets.length === 1 && targets[0].shard === stepInventory.shardId;
  const calculationInventory = stepActive ? stepInventory.inventory : inventory;
  useEffect(() => setStepInventory(null), [inventory]);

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

  // Every run the page asks for goes through here, so the outside-form effect can tell the page's own edits from others.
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

  // The latest form, for handlers and effects (assigned during render: effects compare against the form just rendered).
  const formRef = useRef(form);
  formRef.current = form;

  /** A settings edit: written and recalculated (300 ms; a target change, never made here, would be 100 ms). */
  const update = useCallback(
    (patch: Partial<CalculationFormData>) => {
      const previous = formRef.current;
      const next = { ...previous, ...patch };
      formRef.current = next;
      setForm(next);
      schedule(next, isTargetChange(previous, next) ? 100 : 300);
    },
    [setForm, schedule],
  );

  // The target list → the form's target fields, then a run (100 ms), once the shards are known (names for one target).
  // Also on the first load: the remembered list becomes the form's target.
  useEffect(() => {
    if (byId.size === 0) return;
    const next = formWithTargets(formRef.current, targets, byId);
    if (next === formRef.current) return;
    formRef.current = next;
    setForm(next);
    schedule(next, 100);
  }, [targets, byId, setForm, schedule]);

  // Inputs outside the form: custom rates, pins, Use Inventory, and the inventory / disabled shards / attributes only while
  // Use Inventory is on (B13).
  const inventoryForRuns = useInventory ? calculationInventory : null;
  const disabledShardsForRuns = useInventory ? disabledShards : null;
  const ownedAttributesForRuns = useInventory ? ownedAttributes : null;
  useEffect(() => {
    if (hasTarget(formRef.current)) schedule(formRef.current, 150);
  }, [customRates, recipeOverrides, inventoryForRuns, useInventory, disabledShardsForRuns, ownedAttributesForRuns, schedule]);

  // A profile switch (here, the header chip, an import) swaps an untouched craft penalty to the new profile's default
  // (0.8 s ↔ 1,000 coins), as CalculatorForm did: one edit, scheduled, so the outside-form effect below skips this commit.
  useEffect(() => {
    const { ironManView, craftPenalty } = formRef.current;
    if (craftPenalty === undefined || craftPenalty === null || craftPenalty === defaultCraftPenalty(!ironManView))
      update({ craftPenalty: defaultCraftPenalty(ironManView) });
  }, [form.ironManView, form.craftPenalty, update]);

  // The form changed outside the page (the header chip's Ironman ↔ Normal switch; an import that sets the levels):
  // recalculate, once. Skipped: a form the page scheduled itself, and a commit in which something already asked for a run
  // (the effects above run first; layout effects run before any passive one, so `runsAtCommitRef` holds the count from
  // before this commit's effects). Keep it after the other effects.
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

  // The header chip's "Manage Inventory" opens this page's dialog (attribute click = target here).
  useOwnManageInventory(() => setShowInventoryModal(true));

  // An import applied while Choose Profile shows answers it (S2 owner decision 3): record the profile it left in the form.
  const importTime = useYou((you) => you.profileMeta?.lastImportTime ?? null);
  const importTimeAtStart = useRef(importTime);
  useEffect(() => {
    if (firstRun && importTime !== null && importTime !== importTimeAtStart.current) recordProfileChoice(form.ironManView ? "ironman" : "normal");
  }, [firstRun, importTime, form.ironManView]);

  const chooseProfile = useCallback(
    (profile: ProfileType) => {
      recordProfileChoice(profile);
      const next = { ...formRef.current, ironManView: profile === "ironman" };
      formRef.current = next;
      setForm(next);
      schedule(next, 100);
    },
    [setForm, schedule],
  );

  const changeUseInventory = useCallback(
    (on: boolean) => {
      setUseInventory(on);
      // The effect above recalculates too; scheduling here marks the run pending in this render, so the other mode's
      // result stays up (stale) instead of blinking out.
      if (hasTarget(formRef.current)) schedule(formRef.current, 150);
    },
    [setUseInventory, schedule],
  );

  /** Each owned attribute that isn't maxed, at what is left to max it, in shard order. */
  const unfinished = useMemo<Target[]>(
    () =>
      [...ownedAttributes]
        .filter(([id, count]) => byId.has(id) && !isSingleOnly(id) && count < maxQuantityForRarity(byId.get(id)!.rarity))
        .sort(([a], [b]) => compareShardKeys(a, b))
        .map(([id, count]) => ({ shard: id, quantity: remainingToMax(byId.get(id)!.rarity, count) })),
    [ownedAttributes, byId],
  );

  const targetActions = useTargetActionsFor({ targets, setTargets, byId, attributes: ownedAttributes, unfinished });

  // A deep link (/?shard=…&qty=…, /?targets=…; the sheet's Calculate) replaces the list (decision 18, Undo toast).
  useCalculatorDeepLink((link) =>
    targetActions.replace(
      link.kind === "multi" ? link.targets.map(({ shard, quantity }) => ({ shard: shard.id, quantity })) : [{ shard: link.shard.id, quantity: link.quantity }],
    ),
  );

  // The optimizer's plan lives here, not in its dialog, so closing it (to open a step here) keeps it.
  const optimizer = useInventoryOptimizer({ form, customRates, recipeOverrides, inventory, disabledShards, ownedAttributes });
  const openOptimizer = useCallback(() => {
    optimizer.ensurePlan();
    setShowOptimizer(true);
  }, [optimizer]);

  // An optimizer step opened here: its quantity, planned against what the absorbs and earlier steps left (B16), Use
  // Inventory on; it replaces the list (decision 18).
  const openStep = (step: CompletionStep) => {
    targetActions.replace([{ shard: step.shardId, quantity: step.quantity }]);
    setUseInventory(true);
    setStepInventory({ shardId: step.shardId, inventory: step.inventoryBefore });
  };

  // Only a result computed in the current mode is shown, except while its replacement is on the way (F09).
  const inventoryMode = useInventory && targets.length === 1;
  const shown = outcome && outcomeForm && (isPending || (outcome.mode === "inventory") === inventoryMode) ? outcome : null;
  const status: CalculatorStatus = targets.length === 0 ? "empty" : shown ? (isPending ? "recalc" : "result") : error && !isCalculating ? "error" : "loading";
  const shownForm = shown ? outcomeForm : null;
  const outcomeTargets = useMemo(() => outcomeTargetsOf(shown, shownForm), [shown, shownForm]);

  const api: CalculatorApi = {
    shared: null,
    form,
    update,
    recalculate: () => hasTarget(formRef.current) && schedule(formRef.current, 150),
    saveEnabled,
    setSaveEnabled: setSaveEnabledState,
    firstRun,
    chooseProfile,
    targets,
    targetActions,
    unfinished,
    shards,
    byId,
    labels,
    useInventory,
    setUseInventory: changeUseInventory,
    inventory: { owned: inventory, forResult: calculationInventory, attributes: ownedAttributes, disabled: disabledShards, setDisabled: setDisabledShards },
    openManageInventory: () => setShowInventoryModal(true),
    canOptimize: inventory.size > 0 && ownedAttributes.size > 0,
    openOptimizer,
    status,
    pending: isPending,
    slow: isSlow,
    progress,
    error: status === "error" ? error : null,
    retry,
    outcome: shown,
    outcomeForm: shownForm,
    outcomeTargets,
    outcomeUsedInventory: !!shown && (shown.mode === "inventory" || shown.remainingInventory !== undefined),
    ironManView: shownForm?.ironManView ?? form.ironManView,
    overrides: recipeOverrides,
    setOverrides: setRecipeOverrides,
    openActiveAlternatives: () => setActiveAlternativesOpen(true),
    layout,
  };

  return (
    <CalculatorContext.Provider value={api}>
      <TreeStateProvider>
        <ToolLayout
          ref={layoutRef}
          mode={layout}
          className="pt-1 pb-6"
          left={<SettingsColumn />}
          leftLabel="Settings"
          main={<ResultsColumn treeCard={<FusionTreeCard />} />}
          right={<InspectorRail />}
          rightLabel="Inspector"
        />
        {layout === "stack" && <PhoneBar />}
      </TreeStateProvider>

      <InventoryManagementModal
        open={showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
        inventory={inventory}
        ownedAttributes={ownedAttributes}
        onInventoryChange={setInventory}
        onOwnedAttributesChange={setOwnedAttributes}
        disabledShards={disabledShards}
        onDisabledShardsChange={setDisabledShards}
        onShardClick={(shardKey) => byId.has(shardKey) && targetActions.attributeClick(shardKey)}
      />

      <InventoryOptimizerModal
        open={showOptimizer}
        onClose={() => setShowOptimizer(false)}
        state={optimizer.state}
        settings={optimizer.settings}
        onSettingsChange={optimizer.setSettings}
        isStale={optimizer.isStale}
        onRecalculate={optimizer.recalculate}
        onOpenInCalculator={openStep}
      />

      {/* Lives here, not in the results, so it stays open while the tree recalculates. */}
      <ActiveAlternativesModal
        open={activeAlternativesOpen}
        onClose={() => setActiveAlternativesOpen(false)}
        recipeOverrides={recipeOverrides}
        rateAsCoinValue={!form.ironManView}
        onRemove={(shardId) => setRecipeOverrides((overrides) => overrides.filter((override) => override.shardId !== shardId))}
        onRemoveAll={() => setRecipeOverrides([])}
      />
    </CalculatorContext.Provider>
  );
};
