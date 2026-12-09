import { Filter, RotateCcw, Search } from "lucide-react";
import { cn, Dropdown, IconButton, KitInput, MenuItem } from "../ui";
import { RARITY_OPTIONS } from "./shardSearch";

/**
 * Search box + rarity filter + reset shared by the shard-picking dialogs (browse, multi-select,
 * inventory), on the kit (P2.9): KitInput with a search icon (Greenhouse's dialog pattern), a
 * `Dropdown look="field"` with radio items, an IconButton.
 */

interface RarityFilterProps {
  value: string;
  onChange: (value: string) => void;
}

export const RarityFilter = ({ value, onChange }: RarityFilterProps) => {
  const current = RARITY_OPTIONS.find((option) => option.value === value) ?? RARITY_OPTIONS[0];

  return (
    <Dropdown
      label={`Rarity: ${current.label}`}
      width={192}
      align="end"
      className="h-8 shrink-0 gap-2 px-2.5 pointer-coarse:h-11"
      button={
        <span className="flex items-center gap-2">
          <Filter aria-hidden className="size-3.5 text-fg-meta" />
          <span className={cn("whitespace-nowrap", current.color)}>{current.label}</span>
        </span>
      }
    >
      {(close) =>
        RARITY_OPTIONS.map((option) => (
          <MenuItem
            key={option.value}
            checked={value === option.value}
            onSelect={() => {
              onChange(option.value);
              close();
            }}
          >
            <span className={option.color}>{option.label}</span>
          </MenuItem>
        ))
      }
    </Dropdown>
  );
};

export const ResetFiltersButton = ({ onClick }: { onClick: () => void }) => (
  <IconButton variant="neutral" size="md" aria-label="Reset filters" onClick={onClick} className="pointer-coarse:size-11">
    <RotateCcw />
  </IconButton>
);

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Takes the dialog's first focus (ModalDialog's `data-autofocus`). */
  autoFocus?: boolean;
}

// type="text", not "search": Escape closes the dialog in one press (a search field clears itself first).
export const SearchInput = ({ value, onChange, placeholder, autoFocus }: SearchInputProps) => (
  <label className="relative min-w-0 flex-1">
    <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-meta" />
    <KitInput
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder.replace(/\.+$/, "")}
      data-autofocus={autoFocus || undefined}
      className="w-full pl-8 pointer-coarse:h-11"
    />
  </label>
);
