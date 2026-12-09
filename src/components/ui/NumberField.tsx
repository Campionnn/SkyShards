import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { cn } from "./cn";
import { KitInput } from "./kit";
import { clampNumber, formatNumberText, readNumberText, type NumberFormat } from "./numberText";

// A number entry (docs/design-system/components.md "NumberField"; today's CalculatorForm useFieldText + MoneyInput):
// right-aligned tabular text in the kit's well, an optional unit after it ("%", "s / run", "seconds per craft"), coins in
// shorthand ("2.5m"). It keeps what you type while you type and commits each change that parses (clamped to min / max);
// text that isn't a number marks the field invalid and commits nothing. Enter or leaving the field shows the committed
// value again, so the field always shows the saved value (never a grey placeholder for a real value). When `value` changes
// from outside (a profile switch's default, Reset Stats) the text follows it. A text input, so the wheel never changes it.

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
}: NumberFieldProps) => {
  const own = useId();
  const inputId = id ?? `${own}-input`;
  const unitId = `${own}-unit`;
  const input = useRef<HTMLInputElement>(null);
  const unitRef = useRef<HTMLSpanElement>(null);
  const rules = { format, min, max, integer };

  // The raw text and the value it stands for; the text follows `value` when something else changed it.
  const [field, setField] = useState(() => ({ value, text: formatNumberText(value, format) }));
  let { text } = field;
  if (!Object.is(field.value, value)) {
    text = formatNumberText(value, format);
    setField({ value, text });
  }

  const read = readNumberText(text, rules);
  const wrong = invalid || read.kind === "invalid" || (read.kind === "value" && !read.inRange);

  const commit = (next: number | null, nextText: string) => {
    setField({ value: next, text: nextText });
    if (!Object.is(next, value)) onChange(next);
  };

  const onText = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const r = readNumberText(raw, rules);
    if (r.kind === "invalid") setField({ value, text: raw });
    else commit(r.kind === "empty" ? emptyValue : r.value, raw);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (step && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const base = value ?? emptyValue ?? min ?? 0;
      const next = clampNumber(base + (e.key === "ArrowUp" ? step : -step), rules);
      commit(next, formatNumberText(next, format));
    }
  };

  // Leaving the field shows what it holds: the committed value in its canonical text.
  const onBlur = () => setField({ value, text: formatNumberText(value, format) });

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
  }, [unit]);

  return (
    <div className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      {showLabel && (
        <label htmlFor={inputId} className={cn("text-body text-fg-body", disabled && "opacity-40")}>
          {label}
        </label>
      )}
      {/* The input is the whole box (its own focus ring, hover, invalid border); the unit sits over its right padding. */}
      <div data-number-field className={cn("relative min-w-0", width)}>
        <KitInput
          ref={input}
          id={inputId}
          type="text"
          inputMode={inputMode ?? (format === "coins" ? "text" : integer ? "numeric" : "decimal")}
          autoComplete="off"
          spellCheck={false}
          aria-label={showLabel ? undefined : label}
          invalid={wrong}
          aria-describedby={[unit && unitId, describedBy].filter(Boolean).join(" ") || undefined}
          value={text}
          placeholder={placeholder}
          disabled={disabled}
          onChange={onText}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          className="w-full text-right tabular-nums pointer-coarse:h-11"
        />
        {unit && (
          <span
            ref={unitRef}
            id={unitId}
            className={cn(
              "pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-secondary whitespace-nowrap text-fg-meta",
              disabled && "opacity-40",
            )}
          >
            {unit}
          </span>
        )}
      </div>
    </div>
  );
};
