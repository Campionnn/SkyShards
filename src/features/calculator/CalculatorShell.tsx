import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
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
import type { RecipeOverride, Shard } from "../../types/types";
import { compareShardKeys, loadRecipeOverrides, saveRecipeOverrides, type ProfileType } from "../../utilities";
import type { CalculatorDeepLink } from "../links";
import { useFirstRunPending, useOwnManageInventory, useYou } from "../profile";
import { recordProfileChoice } from "../profile/firstRun";
import { SharedBanner } from "../share/SharedBanner";
import type { SharedSession } from "../share/sharedSession";
import { useAdoptShared } from "../share/useAdoptShared";
import { CalculatorContext, type CalculatorApi, type CalculatorStatus, type SharedView } from "./context";
import { outcomeTargetsOf } from "./outcome";
import { PhoneBar } from "./PhoneBar";
import { ResultsColumn } from "./results/ResultsColumn";
import { subscribeSavedPins } from "./savedPins";
import { SettingsColumn } from "./settings/SettingsColumn";
import { formWithTargets, isSingleOnly, replaceTargets, type Target } from "./targets";
import { FusionTreeCard } from "./tree/FusionTreeCard";
import { InspectorRail } from "./tree/InspectorRail";
import { TreeStateProvider } from "./tree/TreeStateProvider";
import { useTargetActionsFor } from "./useTargetActions";

/** Ironman craft penalty is seconds per fusion; Normal is coins per fusion. */
const defaultCraftPenalty = (ironManView: boolean) => (ironManView ? 0.8 : 1000);

/** A shared view's price overrides when the link has none for the form's price source (never the viewer's saved ones). */
const NO_PRICES = new Map<string, number>();
const NO_RATES: Readonly<Record<string, number>> = {};

/** Calculator deep links (/?shard=…, /?targets=…, the sheet's Calculate): the player's own calculator only; a shared view ignores them. */
const DeepLinks = ({ onLink }: { onLink: (link: CalculatorDeepLink<Shard>) => void }) => {
  useCalculatorDeepLink(onLink);
  return null;
};

export interface CalculatorShellProps {
  /**
   * A shared link (/c/<code>, /s/<id>; S8, docs/revamp/share-links.md §4): the shell shows its inputs, recalculated, with
   * the form, target list, pins and Use Inventory in memory, and writes nothing. Fixed for the shell's life (the shared page
   * keys it by the link). Absent: the player's own calculator.
   */
  shared?: SharedSession;
}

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
 *
 * Shared view (`shared`): the same page on the link's state held here — the form, target list and pins seeded from the
 * session, its custom rates / prices (never the viewer's), Use Inventory off unless the link has an inventory (on, it plans
 * with the viewer's own inventory, read-only). Edits recalculate as usual; nothing goes to the calculator's stores, so the
 * header chip's profile switch doesn't reach it and its edits don't reach the chip. The banner above, "Use in my
 * calculator" (useAdoptShared) and the phone bar's swap once the banner is out of view.
 */
export const CalculatorShell = ({ shared }: CalculatorShellProps) => {
  const session = shared ?? null;
  const store = useCalculatorState();
  // Shared view: the link's form and target list, in memory (the target list by its own rules: duplicates merged, Chameleon alone).
  const [sessionForm, setSessionForm] = useState<CalculationFormData>(() => session?.state.form ?? store.form);
  const [sessionTargets, setSessionTargets] = useState<Target[]>(() => (session ? replaceTargets([], session.state.targets).next : []));
  const form = session ? sessionForm : store.form;
  const setForm: Dispatch<SetStateAction<CalculationFormData>> = session ? setSessionForm : store.setForm;
  const targets = session ? sessionTargets : store.targets;
  const setTargets: Dispatch<SetStateAction<Target[]>> = session ? setSessionTargets : store.setTargets;
  const saveEnabled = session ? false : store.saveEnabled;

  const { customRates: ownRates } = useCustomRates();
  const customRates = session ? (session.state.customRates ?? NO_RATES) : ownRates;
  // The link's prices belong to its price source: switching the source in the view leaves none.
  const sessionPrices =
    session && session.state.customPrices && form.instantBuyPrices === session.state.form.instantBuyPrices ? session.state.customPrices : NO_PRICES;
  const customPrices = session ? sessionPrices : undefined;

  const own = useInventoryState();
  // Shared view: the link's inventory when it has one (codes from before the owner's 2026-12-16 decision), else the
  // viewer's own, read-only; Use Inventory and "don't use" picks stay in memory.
  const linkInventory = session?.state.inventory ?? null;
  const [sessionUseInventory, setSessionUseInventory] = useState(() => session?.useInventory ?? false);
  const [sessionDisabled, setSessionDisabled] = useState<Set<string> | null>(null);
  const useInventory = session ? sessionUseInventory : own.useInventory;
  const setUseInventory: (on: boolean) => void = session ? setSessionUseInventory : own.setUseInventory;
  const inventory = linkInventory?.owned ?? own.inventory;
  const ownedAttributes = linkInventory?.attributes ?? own.ownedAttributes;
  const disabledShards = session ? (sessionDisabled ?? linkInventory?.disabled ?? own.disabledShards) : own.disabledShards;
  const setDisabledShards: (next: Set<string>) => void = session ? setSessionDisabled : own.setDisabledShards;

  const [recipeOverrides, setRecipeOverrides] = useState<RecipeOverride[]>(() => session?.state.pins ?? loadRecipeOverrides());
  useEffect(() => {
    if (!session) saveRecipeOverrides(recipeOverrides);
  }, [recipeOverrides, session]);
  // "Use in my calculator"'s Undo replaces the saved pins while this page is open: take them over.
  useEffect(() => (session ? undefined : subscribeSavedPins(setRecipeOverrides)), [session]);
  const { shards } = useShards();
  const byId = useMemo(() => new Map(shards.map((shard) => [shard.id, shard])), [shards]);
  const labels = useMemo(() => Object.fromEntries(shards.map((s) => [s.id, { name: s.name, rarity: s.rarity }])), [shards]);

  const firstRunPending = useFirstRunPending();
  // A shared view never asks for the profile (the link has one); "/" asks once the player gets there.
  const firstRun = !session && firstRunPending;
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
    customPrices,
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
  const applyDeepLink = (link: CalculatorDeepLink<Shard>) =>
    targetActions.replace(
      link.kind === "multi" ? link.targets.map(({ shard, quantity }) => ({ shard: shard.id, quantity })) : [{ shard: link.shard.id, quantity: link.quantity }],
    );

  // The optimizer's plan lives here, not in its dialog, so closing it (to open a step here) keeps it.
  const optimizer = useInventoryOptimizer({ form, customRates, recipeOverrides, inventory, disabledShards, ownedAttributes });
  const openOptimizer = useCallback(() => {
    optimizer.ensurePlan();
    setShowOptimizer(true);
  }, [optimizer]);

  // An optimizer step opened here: its quantity, planned against what the absorbs and earlier steps left (B16), Use
  // Inventory on; it replaces the list (decision 18; in a shared view, its list in memory).
  const openStep = (step: CompletionStep) => {
    targetActions.replace([{ shard: step.shardId, quantity: step.quantity }]);
    setUseInventory(true);
    setStepInventory({ shardId: step.shardId, inventory: step.inventoryBefore });
  };

  // Shared view: "Use in my calculator" (+ the tick's state, one for the banner and the phone bar) and whether the banner is
  // still on screen (the phone bar's primary waits until it is not: never two primaries on one screen).
  const { customOffer, adopt } = useAdoptShared(session);
  const [takeCustom, setTakeCustom] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);
  const [bannerOut, setBannerOut] = useState(false);
  useEffect(() => {
    const banner = bannerRef.current;
    if (!banner || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setBannerOut(!entry.isIntersecting));
    observer.observe(banner);
    return () => observer.disconnect();
  }, [session]);
  const sharedView: SharedView | null = session
    ? {
        session,
        customOffer,
        adopt,
        takeCustom,
        setTakeCustom,
        bannerOut,
        customCount: form.ironManView ? Object.keys(customRates).length : sessionPrices.size,
      }
    : null;

  // Only a result computed in the current mode is shown, except while its replacement is on the way (F09).
  const inventoryMode = useInventory && targets.length === 1;
  const shown = outcome && outcomeForm && (isPending || (outcome.mode === "inventory") === inventoryMode) ? outcome : null;
  const status: CalculatorStatus = targets.length === 0 ? "empty" : shown ? (isPending ? "recalc" : "result") : error && !isCalculating ? "error" : "loading";
  const shownForm = shown ? outcomeForm : null;
  const outcomeTargets = useMemo(() => outcomeTargetsOf(shown, shownForm), [shown, shownForm]);

  const api: CalculatorApi = {
    shared: sharedView,
    form,
    update,
    recalculate: () => hasTarget(formRef.current) && schedule(formRef.current, 150),
    saveEnabled,
    // Nothing is saved in a shared view (its footer isn't shown).
    setSaveEnabled: session ? () => {} : store.setSaveEnabledState,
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
      {!session && <DeepLinks onLink={applyDeepLink} />}
      <TreeStateProvider>
        {session && (
          // Title, notes and actions in one column, never 1,000 px apart (review P2-14).
          <div ref={bannerRef} data-shared-banner className="max-w-3xl pt-1 pb-3">
            <SharedBanner />
          </div>
        )}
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

      {/* Manage Inventory edits the player's own inventory, also from a shared view (as on every page). */}
      <InventoryManagementModal
        open={showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
        inventory={own.inventory}
        ownedAttributes={own.ownedAttributes}
        onInventoryChange={own.setInventory}
        onOwnedAttributesChange={own.setOwnedAttributes}
        disabledShards={own.disabledShards}
        onDisabledShardsChange={own.setDisabledShards}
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
