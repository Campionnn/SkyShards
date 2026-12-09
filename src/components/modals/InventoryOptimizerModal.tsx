import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, Ban, Calculator, ChevronDown, Check, ChevronRight, GripVertical, RefreshCw, RotateCcw } from "lucide-react";
import { cn, DialogFrame, IconButton, InfoHint, KitButton, KitInput, ModalDialog, Portal } from "../ui";
import { InventoryRecipeTreeNode, useTreeExpansion } from "../tree";
import { CopyTreeModal } from "./CopyTreeModal";
import { noFrillsTreeString, skyHanniTreeString } from "../results/treeExport";
import { useCopyToClipboard } from "../../hooks";
import { ShardLabel } from "../../features/shard";
import { fusedCountToTierLevel } from "../../constants";
import { formatLargeNumber, formatQuantity, formatTime, getRarityColor, type OptimizerSettings } from "../../utilities";
import type { AbsorbStep, AttributeOptimization, CompletionStep, Rarity } from "../../services";
import type { Data } from "../../types/types";
import { EMPTY_STATE, QTY, STATIC_ROW, STRETCHED_BUTTON } from "./styles";

const RARITIES: readonly Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];
const RARITY_LABELS: Record<Rarity, string> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary" };

/** A finished plan, as the calculator page hands it over. */
export interface InventoryOptimizerOutcome {
  plan: AttributeOptimization;
  data: Data;
  ironManView: boolean;
}

export type InventoryOptimizerState =
  { status: "idle" } | { status: "running"; progress: number } | { status: "done"; outcome: InventoryOptimizerOutcome } | { status: "error"; message: string };

interface InventoryOptimizerModalProps {
  open: boolean;
  onClose: () => void;
  /** Owned by the calculator page, so a plan survives closing and reopening the modal. */
  state: InventoryOptimizerState;
  settings: OptimizerSettings;
  /** Saves the settings and plans again with them. */
  onSettingsChange: (settings: OptimizerSettings) => void;
  /** The plan was made for a different inventory or calculator settings. */
  isStale: boolean;
  onRecalculate: () => void;
  /** Opens the calculator on a step: its shard and quantity, planned against the inventory the step was planned with. */
  onOpenInCalculator: (step: CompletionStep) => void;
}

/**
 * "Optimize Inventory": which attributes the owned shards can max, in what order, and
 * what each still costs. The plan comes from services/attributeOptimizer; this only
 * shows it and edits the settings.
 */
export const InventoryOptimizerModal = ({
  open,
  onClose,
  state,
  settings,
  onSettingsChange,
  isStale,
  onRecalculate,
  onOpenInCalculator,
}: InventoryOptimizerModalProps) => {
  // Kept here, above the part that unmounts when closed, so reopening shows the same steps open.
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());
  const outcome = state.status === "done" ? state.outcome : null;
  const [lastOutcome, setLastOutcome] = useState(outcome);
  if (outcome !== lastOutcome) {
    setLastOutcome(outcome);
    if (outcome) setExpandedSteps(new Set());
  }

  if (!open) return null;

  const toggleStep = (shardId: string) =>
    setExpandedSteps((previous) => {
      const next = new Set(previous);
      if (!next.delete(shardId)) next.add(shardId);
      return next;
    });

  const openInCalculator = (step: CompletionStep) => {
    onOpenInCalculator(step);
    onClose();
  };

  return (
    <ModalDialog labelledBy="inventory-optimizer-title" onClose={onClose} maxWidth="max-w-5xl">
      <DialogFrame
        id="inventory-optimizer-title"
        title="Optimize Inventory"
        onClose={onClose}
        toolbar={<SettingsBar settings={settings} onChange={onSettingsChange} disabled={state.status === "running"} />}
        footer={
          <>
            <span className="mr-auto self-center text-secondary text-fg-muted">Uses your current calculator settings and enabled inventory.</span>
            <KitButton variant="accent" size="md" onClick={onRecalculate} disabled={state.status === "running"}>
              <RefreshCw />
              Recalculate
            </KitButton>
            <KitButton size="md" onClick={onClose}>
              Close
            </KitButton>
          </>
        }
      >
        {isStale && state.status === "done" && (
          <div
            data-stale-banner
            className="flex items-center justify-between gap-3 rounded-control border border-warn/25 bg-warn/5 px-3 py-2 text-body text-fg-body"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle aria-hidden className="size-4 shrink-0 text-warn" />
              Your inventory or calculator settings changed since this plan was made.
            </span>
            <KitButton onClick={onRecalculate}>Recalculate</KitButton>
          </div>
        )}
        {(state.status === "running" || state.status === "idle") && <Progress progress={state.status === "running" ? state.progress : 0} />}
        {state.status === "error" && (
          <div role="alert" className="py-10 text-center text-body text-problem">
            {state.message}
          </div>
        )}
        {outcome && <Plan outcome={outcome} expandedSteps={expandedSteps} onToggleStep={toggleStep} onOpenInCalculator={openInCalculator} />}
      </DialogFrame>
    </ModalDialog>
  );
};

const sameOrder = (a: readonly Rarity[], b: readonly Rarity[]) => a.length === b.length && a.every((rarity, index) => rarity === b[index]);

/**
 * Which rarities to max and in what order, and the minimum saving for steps that need extra shards.
 * Reordering only edits a draft: the plan is redone when the player presses Apply, not on every swap.
 */
const SettingsBar = ({ settings, onChange, disabled }: { settings: OptimizerSettings; onChange: (settings: OptimizerSettings) => void; disabled: boolean }) => {
  const { rarityOrder, minSavingsPercent } = settings;

  const [draftOrder, setDraftOrder] = useState<Rarity[]>(rarityOrder);
  // Follow the saved order when it changes from outside (applied, or sanitized on save).
  const [savedOrder, setSavedOrder] = useState(rarityOrder);
  if (!sameOrder(savedOrder, rarityOrder)) {
    setSavedOrder(rarityOrder);
    setDraftOrder(rarityOrder);
  }
  const orderChanged = !sameOrder(draftOrder, rarityOrder);

  return (
    <div className="flex flex-col gap-3 text-secondary lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <RarityOrderPicker order={draftOrder} disabled={disabled} onChange={setDraftOrder} />
        {orderChanged && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-warn">Order changed: apply it to plan again.</span>
            <KitButton variant="accent" onClick={() => onChange({ ...settings, rarityOrder: draftOrder })} disabled={disabled}>
              <Check />
              Apply order
            </KitButton>
            <KitButton onClick={() => setDraftOrder(rarityOrder)} disabled={disabled}>
              <RotateCcw />
              Reset
            </KitButton>
          </div>
        )}
      </div>
      <MinSavingsInput value={minSavingsPercent} disabled={disabled} onCommit={(percent) => onChange({ ...settings, minSavingsPercent: percent })} />
    </div>
  );
};

type DropTarget = { zone: "order"; index: number } | { zone: "ignore" };

interface DragState {
  rarity: Rarity;
  pointerId: number;
  startX: number;
  startY: number;
  /** Where in the chip it was grabbed, so the floating copy stays under the pointer. */
  offsetX: number;
  offsetY: number;
  width: number;
  /** False until the pointer has moved a few pixels, so a plain click never drags. */
  active: boolean;
}

const DRAG_THRESHOLD = 4;

/** A rarity chip: neutral surface, the rarity's name in its colour. */
const CHIP =
  "relative flex items-center gap-0.5 whitespace-nowrap rounded-inner border py-0.5 pr-1.5 pl-0.5 text-secondary font-medium select-none touch-none focus-ring pointer-coarse:min-h-11 pointer-coarse:pr-2.5 pointer-coarse:pl-1.5";

/**
 * The rarities to max, in order, as a row of chips sorted by dragging, with a second row
 * underneath for the rarities to ignore. Changes go to `onChange` as a draft; applying
 * them is up to the caller. Works with mouse, touch and pen (pointer events),
 * and from the keyboard: arrows move a chip, Delete ignores it, Enter brings it back.
 * At least one rarity always stays in the order.
 */
const RarityOrderPicker = ({ order, disabled, onChange }: { order: Rarity[]; disabled: boolean; onChange: (order: Rarity[]) => void }) => {
  const ignored = RARITIES.filter((rarity) => !order.includes(rarity));

  const [drag, setDrag] = useState<DragState | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);

  const orderZoneRef = useRef<HTMLDivElement>(null);
  const ignoreZoneRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef(new Map<Rarity, HTMLElement>());

  // The window listeners below read these instead of re-subscribing on every render.
  const latest = useRef({ order, onChange, drag, target });
  useEffect(() => {
    latest.current = { order, onChange, drag, target };
  });

  const canIgnore = (rarity: Rarity) => order.length > 1 || !order.includes(rarity);

  const apply = (rarity: Rarity, drop: DropTarget, currentOrder: Rarity[]) => {
    const rest = currentOrder.filter((r) => r !== rarity);
    if (drop.zone === "ignore") {
      if (rest.length === 0 || rest.length === currentOrder.length) return;
      onChangeIfDifferent(currentOrder, rest);
      return;
    }
    const next = [...rest];
    next.splice(Math.max(0, Math.min(drop.index, rest.length)), 0, rarity);
    onChangeIfDifferent(currentOrder, next);
  };
  const onChangeIfDifferent = (before: Rarity[], after: Rarity[]) => {
    if (before.length !== after.length || before.some((rarity, index) => rarity !== after[index])) latest.current.onChange(after);
  };

  const hitTest = (x: number, y: number, rarity: Rarity): DropTarget | null => {
    const inside = (element: HTMLElement | null, pad: number) => {
      if (!element) return false;
      const box = element.getBoundingClientRect();
      return x >= box.left - pad && x <= box.right + pad && y >= box.top - pad && y <= box.bottom + pad;
    };
    const currentOrder = latest.current.order;
    if (inside(ignoreZoneRef.current, 8)) {
      return currentOrder.length > 1 || !currentOrder.includes(rarity) ? { zone: "ignore" } : null;
    }
    if (inside(orderZoneRef.current, 4)) {
      // The chips wrap onto more lines on narrow screens: a chip comes before the pointer when its line is above the
      // pointer, or it is on the pointer's line and its middle is left of it.
      let index = 0;
      for (const other of currentOrder) {
        if (other === rarity) continue;
        const chip = chipRefs.current.get(other);
        if (chip) {
          const box = chip.getBoundingClientRect();
          if (y > box.bottom || (y >= box.top && x > box.left + box.width / 2)) index++;
        }
      }
      return { zone: "order", index };
    }
    return null;
  };

  const draggedRarity = drag?.rarity ?? null;
  useEffect(() => {
    if (!draggedRarity) return;

    const reset = () => {
      setDrag(null);
      setPointer(null);
      setTarget(null);
    };
    const onMove = (event: PointerEvent) => {
      const current = latest.current.drag;
      if (!current || event.pointerId !== current.pointerId) return;
      if (!current.active) {
        if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_THRESHOLD) return;
        setDrag({ ...current, active: true });
      }
      event.preventDefault();
      setPointer({ x: event.clientX, y: event.clientY });
      setTarget(hitTest(event.clientX, event.clientY, current.rarity));
    };
    const onUp = (event: PointerEvent) => {
      const { drag: current, target: drop, order: currentOrder } = latest.current;
      if (!current || event.pointerId !== current.pointerId) return;
      if (current.active && drop) apply(current.rarity, drop, currentOrder);
      reset();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        // Escape cancels the drag only: preventDefault also stops the native <dialog> from closing.
        event.preventDefault();
        event.stopPropagation();
        reset();
      }
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", reset);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", reset);
      window.removeEventListener("keydown", onKey, true);
    };
    // hitTest and apply only read refs, so the drag's rarity is all this depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draggedRarity]);

  const startDrag = (rarity: Rarity) => (event: ReactPointerEvent<HTMLElement>) => {
    if (disabled || event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    setDrag({
      rarity,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - box.left,
      offsetY: event.clientY - box.top,
      width: box.width,
      active: false,
    });
  };

  const onChipKeyDown = (rarity: Rarity) => (event: KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    const index = order.indexOf(rarity);
    const inOrder = index !== -1;
    let drop: DropTarget | null = null;
    if (inOrder && event.key === "ArrowLeft" && index > 0) drop = { zone: "order", index: index - 1 };
    else if (inOrder && event.key === "ArrowRight" && index < order.length - 1) drop = { zone: "order", index: index + 1 };
    else if (inOrder && (event.key === "Delete" || event.key === "Backspace") && canIgnore(rarity)) drop = { zone: "ignore" };
    else if (!inOrder && (event.key === "Enter" || event.key === " ")) drop = { zone: "order", index: order.length };
    if (!drop) return;
    event.preventDefault();
    apply(rarity, drop, order);
  };

  const active = drag?.active ? drag : null;
  // The chip the insertion line is drawn on: before the chip now at the drop index, or after the last one.
  const rest = active ? order.filter((rarity) => rarity !== active.rarity) : order;
  const insertBefore = target?.zone === "order" && target.index < rest.length ? rest[target.index] : null;
  const insertAfter = target?.zone === "order" && target.index >= rest.length ? rest[rest.length - 1] : null;
  const ignoreTargeted = target?.zone === "ignore";

  const chip = (rarity: Rarity, label: string, extra: string) => {
    const isDragged = active?.rarity === rarity;
    return (
      <span
        key={rarity}
        ref={(element) => {
          if (element) chipRefs.current.set(rarity, element);
          else chipRefs.current.delete(rarity);
        }}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onPointerDown={startDrag(rarity)}
        onKeyDown={onChipKeyDown(rarity)}
        className={cn(CHIP, disabled ? "cursor-not-allowed opacity-40" : "cursor-grab active:cursor-grabbing", isDragged && "opacity-30", extra)}
      >
        <GripVertical aria-hidden className="size-3 shrink-0 text-fg-meta" />
        <span className={getRarityColor(rarity)}>{label}</span>
        {insertBefore === rarity && <span className="absolute top-0 bottom-0 -left-[5px] w-0.5 rounded-full bg-select" />}
        {insertAfter === rarity && <span className="absolute top-0 -right-[5px] bottom-0 w-0.5 rounded-full bg-select" />}
      </span>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="flex w-32 shrink-0 items-center gap-1 whitespace-nowrap text-fg-muted">
          Max in this order:
          <InfoHint title="Max in this order" label="About the rarity order">
            Drag the rarities into the order to max them in. Drop one in the row below to skip it.
          </InfoHint>
        </span>
        <div
          ref={orderZoneRef}
          role="group"
          aria-label="Rarity order"
          className={cn(
            "flex min-h-[30px] min-w-0 flex-[1_1_16rem] flex-wrap items-center gap-1.5 rounded-control border px-1.5 py-1 transition-colors duration-(--duration-hover)",
            target?.zone === "order" ? "border-select/60 bg-select/5" : "border-line",
          )}
        >
          {order.map((rarity, index) =>
            chip(rarity, `${index + 1}. ${RARITY_LABELS[rarity]}`, cn("border-line-strong bg-surface-control", !disabled && "hover:border-line-control")),
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="flex w-32 shrink-0 items-center gap-1 whitespace-nowrap text-fg-meta">
          <Ban aria-hidden className="size-3" />
          Ignore:
          <InfoHint title="Ignore" label="About ignored rarities">
            Rarities dropped here are not maxed.
          </InfoHint>
        </span>
        <div
          ref={ignoreZoneRef}
          role="group"
          aria-label="Ignored rarities"
          className={cn(
            "flex min-h-[30px] min-w-0 flex-[1_1_16rem] flex-wrap items-center gap-1.5 rounded-control border border-dashed px-1.5 py-1 transition-colors duration-(--duration-hover)",
            ignoreTargeted ? "border-problem bg-problem/10" : "border-line-strong",
          )}
        >
          {ignored.length === 0 && <span className="text-fg-meta italic">Drop a rarity here to skip it</span>}
          {ignored.map((rarity) => chip(rarity, RARITY_LABELS[rarity], "border-line bg-surface-well line-through decoration-fg-meta"))}
        </div>
      </div>

      {active && pointer && (
        // Into the dialog (top layer) through the kit Portal; <body> would sit under it.
        <Portal>
          <span
            style={{ position: "fixed", left: pointer.x - active.offsetX, top: pointer.y - active.offsetY, width: active.width }}
            className={cn(CHIP, "pointer-events-none z-(--z-tooltip) border-select bg-surface-raised shadow-raised")}
          >
            <GripVertical aria-hidden className="size-3 shrink-0 text-fg-muted" />
            <span className={getRarityColor(active.rarity)}>{RARITY_LABELS[active.rarity]}</span>
          </span>
        </Portal>
      )}
    </div>
  );
};

/** Commits on blur or Enter, not per keystroke: every change re-plans. */
const MinSavingsInput = ({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (percent: number) => void }) => {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const percent = Math.min(100, Math.max(0, Math.round(Number(draft))));
    if (!Number.isFinite(percent) || draft.trim() === "") {
      setDraft(String(value));
      return;
    }
    setDraft(String(percent));
    if (percent !== value) onCommit(percent);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") commit();
  };

  return (
    <div className="flex items-center gap-1.5 lg:ml-auto">
      <label className="flex items-center gap-2 text-fg-muted">
        Min. time/coin saving vs. farming or buying
        <span className="flex items-center gap-1 text-fg-body">
          <KitInput
            type="number"
            min={0}
            max={100}
            step={5}
            value={draft}
            disabled={disabled}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={onKeyDown}
            className="h-7 w-16 text-right tabular-nums"
          />
          %
        </span>
      </label>
      <InfoHint title="Min. time/coin saving" label="About the minimum saving">
        Some attributes can't be maxed from your spare shards alone and need extra shards farmed or bought. Those are only planned when using your spares saves
        at least this much of the time or coins it would take to farm or buy the whole attribute from scratch.
      </InfoHint>
    </div>
  );
};

const Progress = ({ progress }: { progress: number }) => (
  <div className="space-y-3 py-10 text-center">
    <div role="status" className="text-body tabular-nums text-fg-body">
      Planning attributes… {Math.round(progress * 100)}%
    </div>
    <div className="mx-auto h-1.5 max-w-sm overflow-hidden rounded-full bg-surface-hover">
      {/* Grows with a transform (scaleX), never a width transition. */}
      <div
        className="h-full origin-left rounded-full bg-go transition-transform duration-(--duration-ink) ease-snappy"
        style={{ transform: `scaleX(${Math.min(1, Math.max(0, progress))})` }}
      />
    </div>
  </div>
);

interface PlanProps {
  outcome: InventoryOptimizerOutcome;
  expandedSteps: Set<string>;
  onToggleStep: (shardId: string) => void;
  onOpenInCalculator: (step: CompletionStep) => void;
}

/** One headline number of the plan: label over value, no icon tile. */
const PlanStat = ({ label, value, tone }: { label: string; value: string; tone?: string }) => (
  <div className={cn(STATIC_ROW, "px-3 py-2")}>
    <p className="text-secondary text-fg-muted">{label}</p>
    <p className={cn("text-title tabular-nums", tone ?? "text-fg")}>{value}</p>
  </div>
);

const Plan = ({ outcome, expandedSteps, onToggleStep, onOpenInCalculator }: PlanProps) => {
  const { plan, data, ironManView } = outcome;
  const formatCost = (cost: number) => (ironManView ? formatTime(cost) : `${formatLargeNumber(cost)} coins`);
  const fromInventory = plan.completions.filter((step) => step.fromInventoryOnly);
  const withMaterials = plan.completions.filter((step) => !step.fromInventoryOnly);
  const leftover = [...plan.remainingInventory.values()].reduce((sum, quantity) => sum + quantity, 0);

  if (plan.absorbs.length === 0 && plan.completions.length === 0) {
    return (
      <div className={EMPTY_STATE}>
        <div>Nothing to do: none of your shards can move an unfinished attribute forward.</div>
        <div className="mt-1 text-secondary text-fg-meta">Import your profile in Manage Inventory so your shards and attribute levels are up to date.</div>
      </div>
    );
  }

  const renderSteps = (steps: CompletionStep[]) =>
    steps.map((step, index) => (
      <CompletionRow
        key={step.shardId}
        index={index + 1}
        step={step}
        data={data}
        ironManView={ironManView}
        expanded={expandedSteps.has(step.shardId)}
        onToggle={() => onToggleStep(step.shardId)}
        formatCost={formatCost}
        onOpenInCalculator={onOpenInCalculator}
      />
    ));

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <PlanStat label="Attributes Maxed" value={String(plan.totals.attributesMaxed)} />
        <PlanStat label="Shards Used" value={formatQuantity(plan.totals.inventoryUsed)} />
        <PlanStat label="Fusions" value={`${plan.totals.craftsNeeded}x`} />
        <PlanStat label={ironManView ? "Extra Time" : "Extra Cost"} value={formatCost(plan.totals.extraCost)} tone={ironManView ? "text-time" : "text-coin"} />
      </div>

      {plan.absorbs.length > 0 && (
        <Section title="Fuse into their own attributes" hint="Free: these shards only move their own attribute forward.">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {plan.absorbs.map((step) => (
              <AbsorbRow key={step.shardId} step={step} data={data} />
            ))}
          </div>
        </Section>
      )}

      {fromInventory.length > 0 && (
        <Section
          title="Complete from your spare shards"
          hint="Fused entirely from shards you have spare; nothing to farm or buy. Click one for its fusion tree."
        >
          {renderSteps(fromInventory)}
        </Section>
      )}

      {withMaterials.length > 0 && (
        <Section
          title={`Complete with a few ${ironManView ? "farmed" : "bought"} shards`}
          hint="Your spare shards cover a good part; the rest is listed. Click one for its fusion tree."
        >
          {renderSteps(withMaterials)}
        </Section>
      )}

      <p className="text-secondary text-fg-meta">
        {formatQuantity(leftover)} shard{leftover !== 1 ? "s" : ""} left over afterwards. Each step assumes the ones above it are done; the calculator itself
        always plans against your whole inventory.
      </p>
    </>
  );
};

const Section = ({ title, hint, children }: { title: string; hint: string; children: ReactNode }) => (
  <section className="space-y-2">
    <div>
      <h3 className="text-body font-semibold text-fg">{title}</h3>
      <p className="text-secondary text-fg-muted">{hint}</p>
    </div>
    <div className="space-y-2">{children}</div>
  </section>
);

/** A step's shard name: today's chip look (20px icon 8px from the name, the row's body type). */
const STEP_NAME = { root: "gap-2", name: "font-normal" };

const levelOf = (data: Data, shardId: string, fused: number) => fusedCountToTierLevel(fused, data.shards[shardId].rarity);

const AbsorbRow = ({ step, data }: { step: AbsorbStep; data: Data }) => (
  <div className={cn(STATIC_ROW, "flex items-center justify-between gap-2 px-3 py-2 text-body")}>
    <div className="flex min-w-0 items-center gap-2">
      <span className={cn(QTY, "shrink-0")}>{step.quantity}x</span>
      <ShardLabel shard={data.shards[step.shardId]} classNames={STEP_NAME} />
    </div>
    <LevelChange from={levelOf(data, step.shardId, step.fusedBefore)} to={levelOf(data, step.shardId, step.fusedAfter)} />
  </div>
);

const LevelChange = ({ from, to }: { from: number; to: number }) => (
  <span className="flex shrink-0 items-center gap-1 text-secondary tabular-nums">
    <span className="text-fg-muted">Lv {from}</span>
    <ArrowRight aria-hidden className="size-3 text-fg-meta" />
    <span className={to >= 10 ? "font-semibold text-gain" : "text-fg-body"}>{to >= 10 ? "Max" : `Lv ${to}`}</span>
  </span>
);

interface CompletionRowProps {
  index: number;
  step: CompletionStep;
  data: Data;
  ironManView: boolean;
  expanded: boolean;
  onToggle: () => void;
  formatCost: (cost: number) => string;
  onOpenInCalculator: (step: CompletionStep) => void;
}

const CompletionRow = ({ index, step, data, ironManView, expanded, onToggle, formatCost, onOpenInCalculator }: CompletionRowProps) => {
  const saved = step.baselineCost - step.extraCost;

  return (
    <div className={cn(STATIC_ROW, "text-body")}>
      {/* No nested controls: the step's toggle is a button whose ::after covers the row (a press anywhere on the row
          opens or closes it, and its focus ring outlines the row); the name (its peek) and "Open in calculator" are
          buttons of their own on top of it. */}
      <div className="relative flex items-center justify-between gap-2 rounded-control px-3 py-2 transition-colors duration-(--duration-hover) has-[[data-stretched]:hover]:bg-surface-hover">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" data-stretched onClick={onToggle} aria-expanded={expanded} className={cn(STRETCHED_BUTTON, "flex shrink-0 items-center gap-2")}>
            {expanded ? (
              <ChevronDown aria-hidden className="size-4 shrink-0 text-fg-meta" />
            ) : (
              <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-meta" />
            )}
            <span className="w-5 shrink-0 text-right text-meta tabular-nums text-fg-meta">{index}.</span>
            <span className={cn(QTY, "shrink-0")}>{step.quantity}x</span>
            <span className="sr-only">{data.shards[step.shardId].name}</span>
          </button>
          {/* The name opens the shard's peek (over the toggle, so its press doesn't also open or close the step). */}
          <span className="relative flex min-w-0">
            <ShardLabel shard={data.shards[step.shardId]} classNames={STEP_NAME} />
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden text-secondary tabular-nums text-fg-muted sm:inline">{step.craftsNeeded} fusions</span>
          <span className="text-secondary font-medium tabular-nums text-fg-body">{formatCost(step.extraCost)}</span>
          <LevelChange from={levelOf(data, step.shardId, step.fusedBefore)} to={10} />
          <IconButton
            variant="accent"
            onClick={() => onOpenInCalculator(step)}
            title="Open in calculator (this plan is kept)"
            aria-label={`Open ${data.shards[step.shardId].name} in the calculator`}
          >
            <Calculator />
          </IconButton>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-line px-3 pt-2 pb-3">
          {step.materials.size > 0 && <ShardList label={ironManView ? "To farm" : "To buy"} shards={step.materials} data={data} />}
          <div className="text-secondary tabular-nums text-fg-muted">
            {step.craftsNeeded} fusions ({formatCost(step.craftCost)})
            {!step.fromInventoryOnly && saved > 0 && (
              <>
                {" "}
                • saves {formatCost(saved)} over making it from scratch ({formatCost(step.baselineCost)})
              </>
            )}
          </div>
          <StepTree step={step} data={data} ironManView={ironManView} />
        </div>
      )}
    </div>
  );
};

/** The step's fusion tree, as in the calculator's inventory results, with its own expand state and export. */
const StepTree = ({ step, data, ironManView }: { step: CompletionStep; data: Data; ironManView: boolean }) => {
  const { expandedStates, toggle, expandAll, collapseAll } = useTreeExpansion(step);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const copyToClipboard = useCopyToClipboard();
  const { tree } = step;
  if (!tree) return null;

  return (
    <div className="rounded-control border border-line bg-surface-well p-2">
      <div className="mb-2 flex flex-wrap items-center justify-end gap-2">
        <KitButton onClick={() => setCopyModalOpen(true)} title="Export this step's fusion tree for the NoFrills or SkyHanni shard tracker">
          Copy Tree
        </KitButton>
        <KitButton onClick={expandAll}>Expand All</KitButton>
        <KitButton onClick={collapseAll}>Collapse All</KitButton>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          <InventoryRecipeTreeNode
            tree={tree}
            data={data}
            isTopLevel
            totalShardsProduced={step.quantity}
            nodeId={`optimizer-${step.shardId}`}
            expandedStates={expandedStates}
            onToggle={toggle}
            ironManView={ironManView}
            remainingInventory={step.remainingInventory}
          />
        </div>
      </div>

      {/* Opens over the optimizer (top layer); Escape closes only this one. */}
      <CopyTreeModal
        open={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        onCopyNoFrills={(options) => void copyToClipboard(noFrillsTreeString(tree, data, options), "NoFrills")}
        onCopySkyHanni={() => void copyToClipboard(skyHanniTreeString(tree, data), "SkyHanni")}
        inventoryMode
      />
    </div>
  );
};

const ShardList = ({ label, shards, data }: { label: string; shards: Map<string, number>; data: Data }) => (
  <div>
    <div className="mb-1 text-meta text-fg-meta">{label}</div>
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {[...shards]
        .sort((a, b) => b[1] - a[1])
        .map(([shardId, quantity]) => {
          const shard = data.shards[shardId];
          return (
            <span key={shardId} className="flex items-center gap-1 text-secondary">
              <span className="tabular-nums text-fg-body">{formatQuantity(quantity)}x</span>
              {shard ? (
                <ShardLabel shard={shard} classNames={{ root: "gap-1", icon: "size-4", name: "text-secondary font-normal" }} />
              ) : (
                <span className="text-fg-body">{shardId}</span>
              )}
            </span>
          );
        })}
    </div>
  </div>
);
