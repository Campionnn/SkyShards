import { useId, useMemo, useState, type MouseEvent } from "react";
import { cn, LinkButton, ListRowButton, Pill, useContextMenu, useRovingFocus, type RovingItemProps } from "../../../components/ui";
import { useCalculator } from "../context";
import { costText, plural } from "../format";
import { RowPanel } from "./Inspector";
import { Equation, WaysChip } from "./RowParts";
import { farmCost, type FuseStep } from "./steps";
import { stepLabel } from "./rowText";
import { RowName } from "./TreeRowShell";
import { useTreeState } from "./treeState";
import { useRowMenu } from "./useRowMenu";
import { chipOf, chipWords } from "./ways";

// "Fuse in this order" (the Fusion Tree card's Steps view, mockup-spec §3): 1. Farm (Normal: Buy) the Materials Needed in
// one line that leads to that card (hidden when nothing is left to farm), then one numbered row per fusion, leaves →
// target, each with its chip. A list of buttons (aria-expanded = its inspector, the facts as the description), one Tab
// stop: ↑ ↓ Home End move, Enter / Space open or close the inspector, Escape closes it. No done-checkboxes (the Plan board).

const NUMBER = "w-6 shrink-0 text-right text-secondary tabular-nums text-fg-meta";

/** Step 1: what the shown target's materials take to farm (buy), in one line; null when nothing is left to farm. */
const FarmStep = ({ cost }: { cost: number }) => {
  const { ironManView } = useCalculator();
  const toMaterials = () => {
    const card = document.getElementById("calc-materials");
    card?.scrollIntoView({ block: "start" });
    card?.querySelector<HTMLElement>("button, [tabindex]")?.focus({ preventScroll: true });
  };
  return (
    <li className="flex min-h-9 items-center gap-2.5 rounded-control p-1.5 pointer-coarse:min-h-11">
      <span className={NUMBER}>1.</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-body text-fg-body">
        <span>{ironManView ? "Farm the" : "Buy the"}</span>
        <LinkButton onClick={toMaterials} className="text-body pointer-coarse:min-h-11">
          Materials Needed
        </LinkButton>
        <span aria-hidden className="text-fg-meta">
          ·
        </span>
        <span className={cn("whitespace-nowrap tabular-nums", ironManView ? "text-time" : "text-coin")}>{costText(cost, ironManView)}</span>
      </span>
    </li>
  );
};

interface StepRowProps {
  step: FuseStep;
  number: number;
  active: boolean;
  selected: boolean;
  inspecting: boolean;
  item: RovingItemProps;
  onOpen: () => void;
  onMenu?: (e: MouseEvent<HTMLElement>) => void;
}

const StepRow = ({ step, number, active, selected, inspecting, item, onOpen, onMenu }: StepRowProps) => {
  const { labels, ironManView } = useCalculator();
  const { options } = useTreeState();
  const descId = useId();
  const chip = chipOf(options.get(step.shard), false, ironManView);
  const name = labels[step.shard]?.name ?? step.shard;
  const facts = [plural(step.crafts, "fusion"), step.kind === "cycle" ? "Cycle" : null, chipWords(chip)].filter(Boolean).join(", ");
  return (
    <ListRowButton
      {...item}
      data-tree-row={step.key}
      data-row-shard={step.shard}
      data-row-active={active || undefined}
      selected={selected}
      aria-expanded={inspecting}
      aria-label={stepLabel(step, number, (id) => labels[id]?.name ?? id)}
      aria-describedby={descId}
      onClick={onOpen}
      onContextMenu={onMenu}
    >
      <span id={descId} className="sr-only">
        {facts}
      </span>
      <span className={cn(NUMBER, "pt-0.5")}>{number}.</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2 gap-y-0.5">
        <span className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="flex min-h-6 max-w-full min-w-0 items-center gap-1.5">
            <span className="shrink-0 text-body text-fg-muted">{step.kind === "cycle" ? "Run" : "Fuse"}</span>
            <RowName shard={step.shard} quantity={step.quantity} />
            {step.kind === "cycle" && <Pill tone="warn">Cycle</Pill>}
          </span>
          {step.inputs.length > 0 && <Equation inputs={step.inputs} />}
        </span>
        <span className="ml-auto flex min-h-6 shrink-0 items-center gap-2">
          <span className="whitespace-nowrap text-secondary tabular-nums text-fg-meta">
            <b className="font-medium text-fg-body">{step.crafts.toLocaleString("en-US")}</b> {step.crafts === 1 ? "fusion" : "fusions"}
          </span>
          {chip !== null && <WaysChip chip={chip} name={name} open={inspecting} onOpen={onOpen} />}
        </span>
      </span>
    </ListRowButton>
  );
};

/** The Steps view: Farm the Materials Needed, then every fusion leaves → target. */
export const StepsList = () => {
  const { layout, ironManView } = useCalculator();
  const { steps, shown, sel, selFrom, select, inspected } = useTreeState();
  const [active, setActive] = useState<string | null>(null);
  const openMenu = useContextMenu();
  const rowMenu = useRowMenu();
  const marked = layout === "three" ? inspected : sel;
  const byKey = useMemo(() => new Map(steps.map((step) => [step.key, step])), [steps]);
  const preferred = (active !== null && byKey.has(active) ? active : null) ?? (sel ? steps.find((s) => s.shard === sel)?.key : undefined) ?? null;
  const panelKey =
    layout !== "three" && sel && selFrom === "steps"
      ? ((preferred ? steps.find((s) => s.key === preferred && s.shard === sel) : undefined) ?? steps.find((s) => s.shard === sel))?.key
      : undefined;

  const open = (step: FuseStep) => {
    setActive(step.key);
    select(sel === step.shard && (layout === "three" || panelKey === step.key) ? null : step.shard, "steps");
  };

  const roving = useRovingFocus({
    ids: steps.map((step) => step.key),
    activeId: preferred,
    onActiveChange: setActive,
    onActivate: (key) => {
      const step = byKey.get(key);
      if (step) open(step);
    },
    onEscape: () => {
      if (!sel) return false;
      select(null);
    },
  });

  if (!shown) return null;
  const cost = farmCost(shown.result.totalQuantities, shown.data, ironManView);
  // Numbered after "Farm the Materials Needed" when that line shows.
  const first = cost !== null ? 2 : 1;
  return (
    <ol aria-label="Fuse in this order" className="@container/tree -mx-1.5 flex flex-col gap-px">
      {cost !== null && <FarmStep cost={cost} />}
      {steps.map((step, index) => (
        <li key={step.key}>
          <StepRow
            step={step}
            number={index + first}
            active={step.key === roving.activeId}
            selected={marked === step.shard}
            inspecting={panelKey === step.key || (layout === "three" && marked === step.shard)}
            item={roving.getItemProps(step.key)}
            onOpen={() => open(step)}
            onMenu={(e) => {
              setActive(step.key);
              openMenu(
                e,
                rowMenu({
                  shard: step.shard,
                  made: true,
                  onWays: () => {
                    setActive(step.key);
                    select(step.shard, "steps");
                  },
                }),
              );
            }}
          />
          {panelKey === step.key && (
            <RowPanel
              shard={step.shard}
              indent={40}
              onClose={() => {
                select(null);
                requestAnimationFrame(() => roving.focusItem(step.key));
              }}
            />
          )}
        </li>
      ))}
    </ol>
  );
};
