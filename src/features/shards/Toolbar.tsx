import { useId, type RefObject } from "react";
import { RotateCcw, Search, X } from "lucide-react";
import { cn, Dropdown, IconButton, Kbd, KitButton, KitInput, KitTooltip, LinkButton, MenuItem, ToggleChip } from "../../components/ui";
import { RARITIES, RARITY_LABEL, TYPE_FILTERS, TYPE_LABEL, type OverrideKind, type Rarity, type TypeFilter } from "./model";
import { alsoChangedHint, elsewhereWords, kindCountWords, kindPlace, otherKinds, type OverrideCounts } from "./text";

// The sticky toolbar's controls (NOTES "What's where"): the search, the Rarity and Type menus, "Changed n" (+ the other
// modes' count) and Reset all, and "Also changed: …" (the other modes' changes as links).

/**
 * The search (today's placeholder): "/" focuses it (the page), Escape or ✕ clear it (✕ gives focus back to it), focusing
 * no longer wipes it (owner 2026-12-15). Enter jumps to the first row's field (the page's toolbar handles it).
 */
export const SearchBox = ({
  value,
  onChange,
  inputRef,
  phone,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  phone: boolean;
  className?: string;
}) => {
  const id = useId();
  return (
    <div className={cn("relative min-w-0", className)}>
      <label htmlFor={id} className="sr-only">
        Search shards
      </label>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-meta" />
      <KitInput
        ref={inputRef}
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value !== "") {
            e.preventDefault();
            onChange("");
          }
        }}
        placeholder="Search by name, perk, or description..."
        aria-keyshortcuts={phone ? undefined : "/"}
        maxLength={100}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        data-shards-search
        className={cn(
          "w-full pl-8 pointer-coarse:h-11 [&::-webkit-search-cancel-button]:appearance-none",
          // Room on the right only for what is there (✕, or the "/" key on desktop): the placeholder is never cut on phones.
          value !== "" ? "pr-9 pointer-coarse:pr-12" : phone ? "pr-3" : "pr-9",
        )}
      />
      <span className="absolute inset-y-0 right-1 flex items-center pointer-coarse:right-0">
        {value !== "" ? (
          <IconButton
            aria-label="Clear search"
            size="sm"
            className="size-6 pointer-coarse:size-11"
            onClick={() => {
              onChange("");
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <X aria-hidden />
          </IconButton>
        ) : (
          !phone && (
            <span aria-hidden className="pointer-events-none flex pr-1">
              <Kbd>/</Kbd>
            </span>
          )
        )}
      </span>
    </div>
  );
};

const MENU_BUTTON = "h-8 px-2.5 text-body pointer-coarse:h-11";

/** Rarity: "All Rarities" or one rarity (name "Rarity: All Rarities"). */
export const RarityMenu = ({ value, onChange }: { value: Rarity | "all"; onChange: (value: Rarity | "all") => void }) => {
  const shown = value === "all" ? "All Rarities" : RARITY_LABEL[value];
  return (
    <Dropdown label={`Rarity: ${shown}`} width={180} className={MENU_BUTTON} button={<span className="truncate">{shown}</span>}>
      {(close) =>
        (["all", ...RARITIES] as const).map((option) => (
          <MenuItem
            key={option}
            checked={value === option}
            onSelect={() => {
              onChange(option);
              close();
            }}
          >
            {option === "all" ? "All Rarities" : RARITY_LABEL[option]}
          </MenuItem>
        ))
      }
    </Dropdown>
  );
};

const TYPE_HINT: Readonly<Record<TypeFilter, string | undefined>> = { all: undefined, direct: "Hunted, fished or dropped", fuse: "Only from fusion" };

/** Type: "All Types", Direct, Fuse (name "Type: All Types"). */
export const TypeMenu = ({ value, onChange }: { value: TypeFilter; onChange: (value: TypeFilter) => void }) => (
  <Dropdown label={`Type: ${TYPE_LABEL[value]}`} width={200} className={MENU_BUTTON} button={<span className="truncate">{TYPE_LABEL[value]}</span>}>
    {(close) =>
      TYPE_FILTERS.map((option) => (
        <MenuItem
          key={option}
          checked={value === option}
          hint={TYPE_HINT[option]}
          onSelect={() => {
            onChange(option);
            close();
          }}
        >
          {TYPE_LABEL[option]}
        </MenuItem>
      ))
    }
  </Dropdown>
);

/**
 * "Changed n" with the other modes' count inside ("Changed 2 · +1 price"; critique P2-6). One behaviour at 0 and n: it
 * filters this mode / source to your changes (the set frozen while on); with 0 here the list says so and offers the other
 * modes' changes as links.
 */
export const ChangedChip = ({
  kind,
  counts,
  on,
  onChange,
  touch,
}: {
  kind: OverrideKind;
  counts: OverrideCounts;
  on: boolean;
  onChange: (on: boolean) => void;
  touch?: boolean;
}) => {
  const elsewhere = elsewhereWords(counts, kind);
  return (
    <KitTooltip label="Only the shards you changed" hint={alsoChangedHint(counts, kind) ?? undefined}>
      <ToggleChip pressed={on} onChange={onChange} size={touch ? "touch" : "sm"}>
        Changed <span className="tabular-nums">{counts[kind]}</span>
        {elsewhere && <span className="text-fg-meta tabular-nums">· {elsewhere}</span>}
      </ToggleChip>
    </KitTooltip>
  );
};

/** With Changed on: "Also changed:" + the other modes' changes as links ("1 Buy Order price"), each going there with Changed on. */
export const OtherChanges = ({
  kind,
  counts,
  onGo,
  touch,
}: {
  kind: OverrideKind;
  counts: OverrideCounts;
  onGo: (kind: OverrideKind) => void;
  touch?: boolean;
}) => {
  const others = otherKinds(counts, kind);
  if (others.length === 0) return null;
  return (
    <span data-also-changed className="flex min-w-0 flex-wrap items-center gap-x-2 text-secondary text-fg-muted">
      Also changed:
      {others.map((other) => (
        <LinkButton key={other} onClick={() => onGo(other)} className={cn("whitespace-nowrap", touch && "min-h-11")}>
          {kindCountWords(other, counts[other])}
        </LinkButton>
      ))}
    </span>
  );
};

/**
 * Reset all (this mode / source). Never `disabled` (focus would drop to the page, audit P1-1): `aria-disabled` with the
 * reason in the tooltip; after a reset the page moves focus to the toast's Undo.
 */
export const ResetAll = ({
  kind,
  count,
  onReset,
  touch,
  buttonRef,
}: {
  kind: OverrideKind;
  count: number;
  onReset: () => void;
  touch?: boolean;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) => {
  const none = count === 0;
  return (
    <KitTooltip label="Reset all" hint={none ? `Nothing changed in ${kindPlace(kind)}` : undefined}>
      <KitButton
        ref={buttonRef}
        variant="ghost"
        size={touch ? "touch" : "sm"}
        onClick={none ? undefined : onReset}
        aria-disabled={none || undefined}
        data-reset-all
        className={cn("shrink-0", none && "cursor-default opacity-40 hover:bg-transparent hover:text-fg-muted")}
      >
        <RotateCcw aria-hidden /> Reset all
      </KitButton>
    </KitTooltip>
  );
};
