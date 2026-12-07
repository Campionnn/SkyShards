import { useId, type ReactNode } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { cn, Dropdown, InfoHint, KitButton, KitLabel, MenuItem, surface, Switch } from "../../components/ui";
import { formatCount } from "./importText";
import { describeAdd, manualAddAt, manualValue, type ManualChoices, type ManualSource, type ManualValue } from "./manualSources";

// The import dialog's small pieces (approved mockup /mockup/import): the detail and section toggles, the Sources list,
// the problem row and "Things Hypixel doesn't share". Kit gaps noted in research/import-v2/NOTES.md: a Disclosure
// primitive and ErrorState would replace DetailToggle / SectionToggle / ProblemRow.

const CHEVRON = "transition-transform duration-(--duration-ink) ease-snappy motion-reduce:transition-none";

/** "Sources ▾" / "Details ▾": opens a row's details in place, named after its row ("Hunting Fortune sources"). Narrow lists keep the chevron only. */
export const DetailToggle = ({
  open,
  onToggle,
  label,
  row,
  controls,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  row: string;
  controls: string;
}) => (
  <KitButton
    variant="ghost"
    aria-expanded={open}
    aria-controls={open ? controls : undefined}
    aria-label={`${row} ${label.toLowerCase()}`}
    onClick={onToggle}
    className="-my-1 w-20 shrink-0 justify-end gap-1 px-1.5 text-fg-meta pointer-coarse:h-11 @max-sm/list:w-7"
  >
    <span className="@max-sm/list:hidden">{label}</span>
    <ChevronDown aria-hidden className={cn(CHEVRON, open && "rotate-180")} />
  </KitButton>
);

/** A whole-section disclosure inside a well ("Things Hypixel doesn't share ▾ Century Cake: On · …"); phones put the meta under the title. */
export const SectionToggle = ({
  open,
  onToggle,
  title,
  meta,
  controls,
}: {
  open: boolean;
  onToggle: () => void;
  title: string;
  meta?: ReactNode;
  controls: string;
}) => (
  <button
    type="button"
    aria-expanded={open}
    aria-controls={open ? controls : undefined}
    onClick={onToggle}
    className="focus-ring-inset flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-container px-2.5 py-2 text-left transition-colors duration-(--duration-hover) hover:bg-surface-hover pointer-coarse:min-h-11"
  >
    <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-2">
      <span className="shrink-0 text-body text-fg-body">{title}</span>
      {meta && <span className="min-w-0 text-secondary tabular-nums text-fg-meta sm:truncate">{meta}</span>}
    </span>
    <ChevronDown aria-hidden className={cn("size-3.5 shrink-0 text-fg-meta", CHEVRON, open && "rotate-180")} />
  </button>
);

/** "label … +value" lines and their total (Greenhouse's SourceList); `mine` marks what the player set by hand. */
export const SourceList = ({ lines, total, mine }: { lines: [string, number][]; total: number; mine: ReadonlySet<string> }) => (
  <ul className="space-y-0.5 text-secondary">
    {lines.map(([label, value]) => (
      <li key={label} className="flex justify-between gap-3">
        <span className="min-w-0 truncate text-fg-muted">
          {label}
          {mine.has(label) && <span className="text-fg-meta"> · you set this</span>}
        </span>
        <span className="shrink-0 tabular-nums text-fg-body">+{formatCount(value)}</span>
      </li>
    ))}
    <li className="mt-1 flex justify-between gap-3 border-t border-line pt-1">
      <span className="text-fg-muted">Total</span>
      <span className="shrink-0 font-semibold tabular-nums text-fg">{formatCount(total)}</span>
    </li>
  </ul>
);

/** patterns.md "States" → Error: one problem row with the cause and a fix. */
export const ProblemRow = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-container border border-problem/25 bg-problem/5 px-3 py-2.5">
    <AlertTriangle aria-hidden className="size-4 shrink-0 text-problem" />
    <p className="min-w-48 flex-1 text-body text-fg-body">{children}</p>
    {action}
  </div>
);

// ─── Things Hypixel doesn't share (manual sources; Greenhouse ManualSources) ───

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Off / On sources are a Switch; the rest a field-look Dropdown of the server's options. */
const onOffOptions = (source: ManualSource): { on: ManualValue; off: ManualValue } | null => {
  if (source.input !== "select" || source.options.length !== 2) return null;
  // The server labels them "Off" / "On · +1 Hunting Fortune": match the first word.
  const on = source.options.find((o) => /^on\b/i.test(o.label));
  const off = source.options.find((o) => /^off\b/i.test(o.label));
  return on && off ? { on: on.value, off: off.value } : null;
};

/** An option's name without what it adds ("Level 2 · +10 Safari Hunting Fortune" → "Level 2"): the row's meta line says that. */
const shortLabel = (label: string): string => label.split(" · ")[0];

const optionLabel = (source: ManualSource, value: ManualValue): string =>
  source.input === "select"
    ? (source.options.find((o) => o.value === value)?.label ?? String(value))
    : `${value}${source.number.unit ? ` ${source.number.unit}` : ""}`;

const SourceControl = ({ source, value, onChange, id }: { source: ManualSource; value: ManualValue; onChange: (value: ManualValue) => void; id: string }) => {
  const onOff = onOffOptions(source);
  if (onOff) return <Switch id={id} label={source.label} checked={value === onOff.on} onChange={(checked) => onChange(checked ? onOff.on : onOff.off)} />;
  const options: { value: ManualValue; label: string }[] =
    source.input === "select"
      ? source.options
      : Array.from({ length: Math.floor((source.number.max - source.number.min) / source.number.step) + 1 }, (_, i) => {
          const v = source.number.min + i * source.number.step;
          return { value: v, label: optionLabel(source, v) };
        });
  return (
    <Dropdown
      label={`${source.label}: ${shortLabel(optionLabel(source, value))}`}
      width={176}
      align="end"
      className="h-8 w-32 justify-between pl-2.5 font-normal tabular-nums pointer-coarse:h-11"
      button={<span className="truncate">{shortLabel(optionLabel(source, value))}</span>}
    >
      {(close) =>
        options.map((option) => (
          <MenuItem
            key={String(option.value)}
            checked={option.value === value}
            onSelect={() => {
              onChange(option.value);
              close();
            }}
          >
            {option.label}
          </MenuItem>
        ))
      }
    </Dropdown>
  );
};

export const ManualSources = ({
  sources,
  choices,
  onChange,
  open,
  onToggle,
}: {
  sources: readonly ManualSource[];
  choices: ManualChoices;
  onChange: (id: string, value: ManualValue) => void;
  open: boolean;
  onToggle: () => void;
}) => {
  const id = useId();
  if (sources.length === 0) return null;
  const groups = [...new Set(sources.map((s) => s.group))];
  // What is set (adds something): "Starborn Century Cake on · Hunting Hotspot Level 2"; nothing set: "Nothing set".
  const active = sources.filter((s) => describeAdd(manualAddAt(s, manualValue(s, choices))) !== "0");
  const summary = active.length
    ? active.map((s) => (onOffOptions(s) ? `${s.label} on` : `${s.label} ${shortLabel(optionLabel(s, manualValue(s, choices)))}`)).join(" · ")
    : "Nothing set";
  return (
    <div className={cn(surface.well, "rounded-container")} data-manual-sources>
      <SectionToggle open={open} onToggle={onToggle} title="Things Hypixel doesn't share" meta={summary} controls={`${id}-panel`} />
      {open && (
        <div id={`${id}-panel`} className="border-t border-line pb-1">
          {groups.map((group) => (
            <div key={group}>
              <KitLabel className="px-2.5 pt-2 pb-0.5">{capitalise(group)}</KitLabel>
              <ul className="divide-y divide-line">
                {sources
                  .filter((s) => s.group === group)
                  .map((source) => {
                    const value = manualValue(source, choices);
                    const add = describeAdd(manualAddAt(source, value));
                    const controlId = `${id}-${source.id}`;
                    const onOff = onOffOptions(source) !== null;
                    return (
                      <li key={source.id} className="flex min-h-11 items-center gap-2 px-2.5 py-1.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 text-body text-fg-body">
                            {/* The label clicks a Switch; a Dropdown names itself. */}
                            {onOff ? (
                              <label htmlFor={controlId} className="cursor-pointer">
                                {source.label}
                              </label>
                            ) : (
                              <span>{source.label}</span>
                            )}
                            {source.hint && (
                              <InfoHint title={source.label} width={280}>
                                {source.hint}
                              </InfoHint>
                            )}
                          </div>
                          <div className="text-meta text-fg-meta">{source.condition ?? (add === "0" ? "Adds nothing now" : `Now ${add}`)}</div>
                        </div>
                        <SourceControl source={source} value={value} onChange={(next) => onChange(source.id, next)} id={controlId} />
                      </li>
                    );
                  })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
