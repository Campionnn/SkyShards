import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./cn";
import { InfoHint } from "./InfoHint";
import { Switch } from "./kit";

// Settings rows (docs/design-system/components.md "SettingRow"; Greenhouse "More settings", the Calculator mockup's
// rail/Rows.tsx + its phone summary button): label left, the current value right, a chevron; the row expands in place to
// its fields, so the result stays in view while editing. The parent keeps which row is open (one at a time).

type DataAttributes = { [key: `data-${string}`]: string | number | boolean | undefined };

export type SettingRowProps = DataAttributes & {
  label: ReactNode;
  /** The setting's current value in words ("153", "7 of 9 at 10", "T5 · 2.5m coins / hr"). */
  value: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  /** Pills / an InfoHint after the label ("imported", "custom" + ?): they sit over the row and take their own clicks. */
  adornment?: ReactNode;
  /** The fields, shown under the row while it is expanded. */
  children?: ReactNode;
  /** The expanded region's name (default: `label` when it is text). */
  panelLabel?: string;
  /** The expanded region's id (default: generated). */
  id?: string;
  /**
   * `row` (default): a quiet full-width row, 32 px (44 on touch); put rows in a `-mx-1` list so their text lines up with
   * the column. `summary`: the phone's one bordered "Settings · HF 153 · …" button that opens all the rows.
   */
  variant?: "row" | "summary";
  className?: string;
};

export const SettingRow = ({ label, value, expanded, onToggle, adornment, children, panelLabel, id, variant = "row", className, ...data }: SettingRowProps) => {
  const own = useId();
  const panelId = id ?? `${own}-panel`;
  const hasPanel = expanded && children != null;
  const chevron = (
    <ChevronDown
      aria-hidden
      className={cn(
        "pointer-events-none relative shrink-0 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy",
        variant === "summary" ? "size-4" : "size-3.5",
        expanded && "rotate-180",
      )}
    />
  );
  const panel = hasPanel && (
    <div id={panelId} role="region" aria-label={panelLabel ?? (typeof label === "string" ? label : undefined)} className="kit-fade-in px-1 pt-1.5 pb-3">
      {children}
    </div>
  );

  if (variant === "summary")
    return (
      <div className={className}>
        <button
          type="button"
          {...data}
          aria-expanded={expanded}
          aria-controls={hasPanel ? panelId : undefined}
          onClick={onToggle}
          className={cn(
            "focus-ring flex h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-control border bg-surface-well px-3 text-left transition-colors duration-(--duration-hover)",
            expanded ? "border-select/60" : "border-line-control hover:border-fg-meta",
          )}
        >
          <span className="shrink-0 text-body font-semibold text-fg">{label}</span>
          <span className="min-w-0 flex-1 truncate text-secondary text-fg-muted tabular-nums">· {value}</span>
          {chevron}
        </button>
        {panel}
      </div>
    );

  return (
    <div className={className}>
      <div className="relative flex h-8 min-w-0 items-center gap-1.5 px-1 pointer-coarse:h-11">
        {/* The button covers the whole row (one big target); the texts sit over it without taking clicks. */}
        <button
          type="button"
          {...data}
          aria-expanded={expanded}
          aria-controls={hasPanel ? panelId : undefined}
          onClick={onToggle}
          className={cn(
            "focus-ring-inset absolute inset-0 cursor-pointer rounded-control transition-colors duration-(--duration-hover)",
            expanded ? "bg-surface-hover" : "hover:bg-surface-hover",
          )}
        >
          <span className="sr-only">
            {label}: {value}
          </span>
        </button>
        <span aria-hidden className="pointer-events-none relative shrink-0 text-body text-fg-body">
          {label}
        </span>
        {adornment != null && <span className="relative flex shrink-0 items-center gap-1">{adornment}</span>}
        <span aria-hidden className="pointer-events-none relative ml-auto min-w-0 truncate text-secondary text-fg-muted tabular-nums">
          {value}
        </span>
        {chevron}
      </div>
      {panel}
    </div>
  );
};

export interface SettingSwitchRowProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** An InfoHint body after the label. */
  hint?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** A setting that applies at once ("Use Instant Buy Prices"): a Switch on the row's right, the row's label its name. */
export const SettingSwitchRow = ({ label, checked, onChange, hint, disabled, className }: SettingSwitchRowProps) => {
  const id = useId();
  return (
    <div className={cn("flex h-8 min-w-0 items-center gap-1.5 px-1 pointer-coarse:h-11", className)}>
      {hint == null ? (
        <Switch
          checked={checked}
          onChange={onChange}
          label={label}
          showLabel
          labelSide="start"
          disabled={disabled}
          className="flex h-full min-w-0 flex-1 justify-between"
        />
      ) : (
        <>
          {/* The "?" must not sit inside the label, or pressing it would toggle the switch. */}
          <label htmlFor={id} className={cn("text-body text-fg-body", disabled ? "opacity-40" : "cursor-pointer")}>
            {label}
          </label>
          <InfoHint title={label} label={`About ${label}`}>
            {hint}
          </InfoHint>
          <Switch id={id} checked={checked} onChange={onChange} label={label} disabled={disabled} className="ml-auto" />
        </>
      )}
    </div>
  );
};
