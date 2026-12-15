import { useRef, type ReactNode, type RefObject } from "react";
import { RotateCcw } from "lucide-react";
import { cn, IconButton, LinkButton, NumberField, Pill } from "../../components/ui";
import type { ShardWithDirectInfo } from "../../types/types";
import type { OverrideKind } from "./model";
import { baseText, isBaseValue, junkProblem, ownText, storedValue, valueProblem, type EditKind } from "./numberRules";
import { forgetRowReset, holdRowReset, resetRow, saveOwn, undoRowReset, useOwnValue, useRecentReset } from "./overrides";
import { backWords, fieldLabel, fromWords, resetLabel, unitOf } from "./text";

// A row's number (NOTES "Number cell", "The number field"): the kit NumberField with `commit="blur"` (one save per edit,
// Escape puts back the start value, junk / 0 / negatives refused with the reason) showing the player's own value, else the
// default / live one. Beside it a slot of a FIXED width (the table never moves) holds, in this order: the refusal reason
// (until the next edit) · "back to 850/h · Undo" for 10 s after ↺ (the row's own Undo, held while it has focus) · the neutral
// "custom" Pill + "default 850/h" / "live 25,348" · nothing. ↺ resets and puts focus back in the field. Fuse shards: a quiet
// "none" ("set a rate" when focused). Prices loading "…" (the field disabled unless you have your own), missing "–".

const editKind = (kind: OverrideKind): EditKind => (kind === "rate" ? "rate" : "price");

export interface NumberCellProps {
  kind: OverrideKind;
  shard: ShardWithDirectInfo;
  /** The default rate (null: a Fuse shard) or the live price (null: none, or not loaded yet). */
  base: number | null;
  /** The live prices are loading (prices only). */
  loading: boolean;
  /** rates.json (custom rates equal to their default aren't kept). */
  defaults: Readonly<Record<string, number>>;
}

/** The row's number: its override, the commit, the reset (with the row's own Undo) and the words for both. */
const useRowNumber = ({ kind, shard, base, loading, defaults }: NumberCellProps) => {
  const own = useOwnValue(kind, shard.id);
  const undoValue = useRecentReset(kind, shard.id);
  const ek = editKind(kind);
  const loadingPrice = kind !== "rate" && loading;
  return {
    own,
    undoValue,
    /** One edit: empty = back to the default / live value; the default itself (or as the field rounds it) = no override. */
    commit: (next: number | null) => {
      forgetRowReset(kind, shard.id);
      const value = next === null ? undefined : storedValue(next, ek);
      saveOwn(kind, shard.id, value === undefined || isBaseValue(value, base, ek) ? undefined : value, defaults);
    },
    reset: () => resetRow(kind, shard.id, defaults),
    undo: () => undoRowReset(kind, shard.id, defaults),
    /** The row's Undo doesn't expire while it has focus. */
    holdUndo: (hold: boolean) => holdRowReset(kind, shard.id, hold),
    resetLabel: resetLabel(kind, base),
    backWords: backWords(kind, base, loadingPrice),
    from: fromWords(kind, base, loadingPrice),
    field: {
      value: own ?? base,
      label: fieldLabel(kind, shard.name),
      unit: unitOf(kind),
      formatValue: (value: number) => (own !== undefined ? ownText(value, ek) : baseText(value, ek)),
      validate: (value: number) => valueProblem(value, ek),
      junkReason: () => junkProblem(ek),
      placeholder: kind === "rate" ? "none" : loading ? "…" : "–",
      quiet: kind === "rate" && base === null && own === undefined,
      disabled: loadingPrice && own === undefined,
      width: kind === "rate" ? "w-24" : "w-32",
    },
  };
};

type RowNumber = ReturnType<typeof useRowNumber>;

const Field = ({
  number,
  inputRef,
  renderProblem,
  className,
}: {
  number: RowNumber;
  inputRef?: RefObject<HTMLInputElement | null>;
  renderProblem: (field: ReactNode, problem: ReactNode, refused: boolean) => ReactNode;
  className?: string;
}) => (
  <NumberField
    {...number.field}
    onChange={number.commit}
    commit="blur"
    shorthand
    focusPlaceholder={number.field.quiet ? "set a rate" : undefined}
    inputRef={inputRef}
    renderProblem={renderProblem}
    className={className}
  />
);

/** "custom" + "default 850/h": stacked in the slot below 58 rem of content, one line from there. */
const CustomWords = ({ from, stack = true }: { from: string; stack?: boolean }) => (
  <span
    data-custom
    className={cn(
      "flex items-end gap-x-1.5 text-meta leading-tight whitespace-nowrap text-fg-meta",
      stack ? "flex-col @min-[58rem]/shd:flex-row @min-[58rem]/shd:items-center" : "items-center",
    )}
  >
    <Pill>custom</Pill>
    <span>{from}</span>
  </span>
);

/** "back to 850/h · Undo" (the row's own Undo after ↺, 10 s; held while it has focus). */
const UndoWords = ({ number, name, stack = true, onUndone }: { number: RowNumber; name: string; stack?: boolean; onUndone: () => void }) => (
  <span
    data-row-undo
    className={cn(
      "flex items-end gap-x-1.5 text-meta leading-tight whitespace-nowrap text-fg-meta",
      stack ? "flex-col @min-[58rem]/shd:flex-row @min-[58rem]/shd:items-center" : "items-center",
    )}
  >
    <span role="status">{number.backWords}</span>
    <LinkButton
      className="text-meta pointer-coarse:min-h-11"
      aria-label={`Undo the reset of ${name}`}
      onClick={() => {
        number.undo();
        // The Undo goes away under the focus: it moves on (the field, or the row's Reset link).
        requestAnimationFrame(onUndone);
      }}
      onFocus={() => number.holdUndo(true)}
      onBlur={() => number.holdUndo(false)}
    >
      Undo
    </LinkButton>
  </span>
);

/**
 * Desktop: [slot][field][↺]. The slot and ↺ have fixed widths and at most two lines of `text-meta`, so the row stays 45 px
 * and no column moves when an override, a reason or an Undo appears.
 */
export const NumberCell = (props: NumberCellProps) => {
  const number = useRowNumber(props);
  const input = useRef<HTMLInputElement>(null);
  const focusField = () => input.current?.focus();
  return (
    <Field
      number={number}
      inputRef={input}
      // Block-level: an inline box would sit on the cell's text line and grow the row by its baseline gap.
      className="flex justify-end"
      renderProblem={(field, problem, refused) => (
        <span className="flex items-center justify-end gap-2">
          <span data-number-slot className="flex w-22 shrink-0 justify-end text-right @min-[58rem]/shd:w-44">
            {problem}
            {!refused &&
              (number.undoValue !== undefined ? (
                <UndoWords number={number} name={props.shard.name} onUndone={focusField} />
              ) : (
                number.own !== undefined && <CustomWords from={number.from} />
              ))}
          </span>
          {field}
          <span className="grid size-7 shrink-0 place-items-center">
            {number.own !== undefined && (
              <IconButton
                aria-label={`${props.shard.name}: ${number.resetLabel}`}
                title={number.resetLabel}
                data-row-reset
                onClick={() => {
                  number.reset();
                  // The ↺ goes away with the override: focus stays in the row, on its field (critique P1-4).
                  requestAnimationFrame(focusField);
                }}
              >
                <RotateCcw aria-hidden />
              </IconButton>
            )}
          </span>
        </span>
      )}
    />
  );
};

/** Phone: the field (44 px) and under it a refusal reason, "back to 850/h", or "custom · default 850/h" (else nothing). */
export const PhoneNumber = (props: NumberCellProps) => {
  const number = useRowNumber(props);
  return (
    <Field
      number={number}
      renderProblem={(field, problem, refused) => (
        <span className="inline-flex flex-col items-end gap-0.5">
          {field}
          <span className="flex max-w-44 justify-end text-right whitespace-normal">
            {problem}
            {!refused &&
              (number.undoValue !== undefined ? (
                <span className="text-meta text-fg-meta">{number.backWords}</span>
              ) : (
                number.own !== undefined && <CustomWords from={number.from} stack={false} />
              ))}
          </span>
        </span>
      )}
    />
  );
};

/** The opened row's reset: "↺ Reset to 850/h", then "back to 850/h · Undo" for 10 s (focus passes between them). */
export const ResetLink = (props: NumberCellProps) => {
  const number = useRowNumber(props);
  const box = useRef<HTMLSpanElement>(null);
  const focusButton = () => box.current?.querySelector("button")?.focus();
  if (number.undoValue === undefined && number.own === undefined) return null;
  return (
    <span ref={box} className="block">
      {number.undoValue !== undefined ? (
        <UndoWords number={number} name={props.shard.name} stack={false} onUndone={focusButton} />
      ) : (
        <LinkButton
          className="inline-flex items-center gap-1 pointer-coarse:min-h-11"
          onClick={() => {
            number.reset();
            requestAnimationFrame(focusButton);
          }}
        >
          <RotateCcw aria-hidden className="size-3.5" /> {number.resetLabel}
        </LinkButton>
      )}
    </span>
  );
};
