import { useCallback, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { cn } from "./cn";
import { KitInput } from "./kit";
import { clampNumber, finishNumberEdit, readNumberEdit, readNumberText, valueText, type NumberEditRules, type NumberFormat } from "./numberText";

// A number entry (docs/design-system/components.md "NumberField"; today's CalculatorForm useFieldText + MoneyInput):
// right-aligned tabular text in the kit's well, an optional unit after it ("%", "s / run", "seconds per craft"), coins in
// shorthand ("2.5m"). It keeps what you type while you type and commits each change that parses (clamped to min / max);
// text that isn't a number marks the field invalid and commits nothing. Enter or leaving the field shows the committed
// value again, so the field always shows the saved value (never a grey placeholder for a real value). When `value` changes
// from outside (a profile switch's default, Reset Stats) the text follows it. A text input, so the wheel never changes it.
//
// `commit="blur"` (S6, the Shards page's rates and prices): typing changes only the text and the edit commits ONCE, on blur
// or Enter (never "2" of "2k"); Enter keeps focus and selects the new text; Escape puts back the text from when the edit
// started and stops there (an open table row stays open; a second Escape reaches it). Refused text (junk, or a number
// `validate` turns down) puts the start value back, marks the field aria-invalid and says why in a polite live region
// (aria-describedby, text-problem) after blur / Enter only — never red while typing — until the next edit.
// `validate` / `junkReason` with `commit="change"` refuse the same way (the last value taken stays).

export interface NumberFieldProps {
  value: number | null;
  onChange: (value: number | null) => void;
  /** The accessible name (and the visible label with `showLabel`). */
  label: string;
  showLabel?: boolean;
  /** After the number, inside the field ("%", "s / run", "seconds per craft"); also the field's description. */
  unit?: string;
  /** `coins`: "200k" / "2.5m" / "2b" in, exact amounts shown in shorthand. */
  format?: NumberFormat;
  min?: number;
  max?: number;
  /** ↑ / ↓ add or take this much (clamped). Without it the arrows do nothing. */
  step?: number;
  integer?: boolean;
  /** Shown only while the field is empty, i.e. for `value === null` ("Empty = ignore key cost" fields). */
  placeholder?: string;
  /** What an empty field means (committed while empty, shown again on blur). Default null. */
  emptyValue?: number | null;
  /** The field box's width class (default `w-24`). */
  width?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  /** The input's id (for a `<label htmlFor>` elsewhere in the row). */
  id?: string;
  inputMode?: "decimal" | "numeric" | "text";
  "aria-describedby"?: string;
  /** "change" (default): each keystroke that parses commits. "blur": one commit per edit (blur / Enter), Escape restores
   *  the start text. */
  commit?: "blur" | "change";
  /** Refuse a parsed number with a reason ("must be above 0"; said as "“-5”: must be above 0"): the start value comes
   *  back. Runs before `min` / `max` clamp (use it instead of a silent clamp). */
  validate?: (value: number) => string | null;
  /** The reason for text that isn't a number ("not a number (try 2k)"; default "not a number"). */
  junkReason?: (text: string) => string;
  /** k / m / b for plain numbers too ("2k"), commas, spaces, a leading "+"; no exponents. Opens the text keyboard. */
  shorthand?: boolean;
  /** The text of a value when not editing ("216" for a default of 215.8). Texts are compared: leaving the text as it was
   *  never commits. */
  formatValue?: (value: number) => string;
  /** While empty and not focused: no fill, a dashed boundary (the control border, ≥ 3:1) and no unit ("none"). */
  quiet?: boolean;
  /** The placeholder while focused ("set a rate"). */
  focusPlaceholder?: string;
  /** Where the reason goes (default: under the field). `field` is the box, `problem` the live region (always mounted:
   *  keep it in the result), `refused` = a reason is showing. The result sits where the box sits. */
  renderProblem?: (field: ReactNode, problem: ReactNode, refused: boolean) => ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}

export const NumberField = ({
  value,
  onChange,
  label,
  showLabel = false,
  unit,
  format = "plain",
  min,
  max,
  step,
  integer = false,
  placeholder,
  emptyValue = null,
  width = "w-24",
  disabled = false,
  invalid = false,
  className,
  id,
  inputMode,
  "aria-describedby": describedBy,
  commit: commitOn = "change",
  validate,
  junkReason,
  shorthand = false,
  formatValue,
  quiet = false,
  focusPlaceholder,
  renderProblem,
  inputRef,
}: NumberFieldProps) => {
  const own = useId();
  const inputId = id ?? `${own}-input`;
  const unitId = `${own}-unit`;
  const problemId = `${own}-problem`;
  const input = useRef<HTMLInputElement>(null);
  const unitRef = useRef<HTMLSpanElement>(null);
  const rules: NumberEditRules = { format, min, max, integer, shorthand, emptyValue, validate, junkReason };
  const onBlurMode = commitOn === "blur";
  /** Refusals are said (after blur / Enter) instead of a red field while typing. */
  const says = onBlurMode || validate !== undefined || junkReason !== undefined;
  const shown = (v: number | null) => valueText(v, format, formatValue);

  // The raw text and the value it stands for; the text follows `value` when something else changed it.
  const [field, setField] = useState(() => ({ value, text: shown(value) }));
  /** `commit="blur"`: the text being typed; null = not editing (the field shows `value`). */
  const [draft, setDraft] = useState<string | null>(null);
  /** The text when this edit started: what Escape and a refused value put back, and what "unchanged" compares with. */
  const start = useRef("");
  const [problem, setProblem] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  let text = field.text;
  if (!Object.is(field.value, value)) {
    text = shown(value);
    setField({ value, text });
    // A new value from outside (a reset, Undo, a profile switch) ends a refusal: its reason no longer describes the field.
    if (problem !== null) setProblem(null);
  }
  if (onBlurMode) text = draft ?? shown(value);

  const read = says ? null : readNumberText(text, rules);
  const wrong = invalid || problem !== null || (read !== null && (read.kind === "invalid" || (read.kind === "value" && !read.inRange)));

  const commit = (next: number | null, nextText: string) => {
    setField({ value: next, text: nextText });
    if (!Object.is(next, value)) onChange(next);
  };

  /** Starts an edit (blur mode) on its first change. */
  const edit = (nextText: string) => {
    if (draft === null) start.current = shown(value);
    setDraft(nextText);
  };

  const onText = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setProblem(null);
    if (onBlurMode) return edit(raw);
    const r = readNumberEdit(raw, rules);
    if (r.kind === "refused") setField({ value, text: raw });
    else commit(r.value, raw);
  };

  /** Ends a blur-mode edit: commits a number or an empty field once; refused text puts the start value back and says why. */
  const finish = () => {
    if (draft === null) return;
    setDraft(null);
    const r = finishNumberEdit(draft, start.current, rules);
    if (r.kind === "refused") setProblem(r.reason);
    else if (r.kind !== "unchanged" && !Object.is(r.value, value)) onChange(r.value);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!onBlurMode) return e.currentTarget.blur();
      finish();
      // Stay in the field with its new text selected (type the next try at once).
      requestAnimationFrame(() => input.current?.select());
    } else if (e.key === "Escape" && onBlurMode) {
      // Only an edit that changed something takes the Escape; else it reaches the row / dialog.
      if ((draft === null || draft === start.current) && problem === null) return;
      e.preventDefault();
      e.stopPropagation();
      setDraft(null);
      setProblem(null);
    } else if (step && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const typed = onBlurMode && draft !== null ? readNumberEdit(draft, rules) : null;
      const base = (typed?.kind === "value" ? typed.value : null) ?? value ?? emptyValue ?? min ?? 0;
      const next = clampNumber(base + (e.key === "ArrowUp" ? step : -step), rules);
      setProblem(null);
      if (onBlurMode) edit(shown(next));
      else commit(next, shown(next));
    }
  };

  // Leaving the field shows what it holds: the committed value in its canonical text (blur mode: the edit ends here).
  const onBlur = () => {
    setFocused(false);
    if (onBlurMode) return finish();
    if (says) {
      const r = readNumberEdit(text, rules);
      if (r.kind === "refused") setProblem(r.reason);
    }
    setField({ value, text: shown(value) });
  };

  const hushed = quiet && text === "" && !focused;

  // The number ends where the unit starts: the input's right padding = the unit's width + its inset + a 6 px gap.
  useLayoutEffect(() => {
    const el = input.current;
    const u = unitRef.current;
    if (!el) return;
    if (!u) {
      el.style.paddingRight = "";
      return;
    }
    const fit = () => (el.style.paddingRight = `${Math.ceil(u.getBoundingClientRect().width) + 16}px`);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(u);
    return () => ro.disconnect();
  }, [unit, hushed]);

  // The caller's ref and ours on the one input.
  const setInput = useCallback(
    (el: HTMLInputElement | null) => {
      input.current = el;
      if (typeof inputRef === "function") inputRef(el);
      else if (inputRef) inputRef.current = el;
    },
    [inputRef],
  );

  const box = (
    // The input is the whole box (its own focus ring, hover, invalid border); the unit sits over its right padding.
    <div data-number-field className={cn("relative min-w-0", width)}>
      <KitInput
        ref={setInput}
        id={inputId}
        type="text"
        inputMode={inputMode ?? (format === "coins" || shorthand ? "text" : integer ? "numeric" : "decimal")}
        enterKeyHint={onBlurMode ? "done" : undefined}
        autoComplete="off"
        spellCheck={false}
        aria-label={showLabel ? undefined : label}
        invalid={wrong}
        aria-describedby={[unit && unitId, problem !== null && problemId, describedBy].filter(Boolean).join(" ") || undefined}
        value={text}
        placeholder={focused && focusPlaceholder ? focusPlaceholder : placeholder}
        disabled={disabled}
        onChange={onText}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={onBlur}
        // Quiet: no fill and a dashed boundary (still the control border, ≥ 3:1), solid once focused.
        className={cn("w-full text-right tabular-nums pointer-coarse:h-11", hushed && "border-dashed bg-transparent")}
      />
      {unit && (
        <span
          // A quiet empty field hides its unit ("none" reads as a value, not as an empty box); it stays the description.
          ref={hushed ? undefined : unitRef}
          id={unitId}
          className={cn(
            "pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-secondary whitespace-nowrap text-fg-meta",
            disabled && "opacity-40",
            hushed && "sr-only",
          )}
        >
          {unit}
        </span>
      )}
    </div>
  );

  // Polite and always mounted, so the reason is announced once when it appears (after blur / Enter).
  const reason = says ? (
    <span id={problemId} aria-live="polite" className="line-clamp-2 min-w-0 text-right text-meta leading-tight whitespace-normal text-problem">
      {problem}
    </span>
  ) : null;

  return (
    <div className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      {showLabel && (
        <label htmlFor={inputId} className={cn("text-body text-fg-body", disabled && "opacity-40")}>
          {label}
        </label>
      )}
      {!says ? (
        box
      ) : renderProblem ? (
        renderProblem(box, reason, problem !== null)
      ) : (
        <div className="inline-flex min-w-0 flex-col items-end">
          {box}
          {reason}
        </div>
      )}
    </div>
  );
};
