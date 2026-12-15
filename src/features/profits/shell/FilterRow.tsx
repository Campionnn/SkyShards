import { useId, type Ref } from "react";
import { Package, Search } from "lucide-react";
import { cn, InfoHint, Kbd, KitButton, KitInput, KitTooltip, NumberField, Segmented, ToggleChip } from "../../../components/ui";
import type { FusionsView } from "../../../components/profit/profitSettings";
import { HELP, VIEW_OPTIONS } from "./text";

// A table's filter controls (approved mockup, spec §1.3): Fusions' One fusion | Best path, the search (today's placeholders;
// "/" focuses it), Only profitable, Max spread, Inventory's Manage / Import inventory. Today's labels; their `title` help
// moves into InfoHints.

/** "One fusion | Best path" (labels.md L2–L3). `compact` on phones. */
export const ViewSwitch = ({ value, onChange, compact }: { value: FusionsView; onChange: (view: FusionsView) => void; compact?: boolean }) => (
  <Segmented<FusionsView>
    label="Fusions view"
    value={value}
    onChange={onChange}
    options={VIEW_OPTIONS}
    className={cn("shrink-0", compact && "[&>button]:pointer-coarse:min-h-9")}
  />
);

/** The search box: a search icon, today's placeholder, and the "/" key hint while it is empty (desktop). */
export const SearchField = ({
  value,
  onChange,
  placeholder,
  inputRef,
  phone,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  inputRef: Ref<HTMLInputElement>;
  phone: boolean;
  className?: string;
}) => {
  const id = useId();
  return (
    <label htmlFor={id} className={cn("relative block min-w-0", className)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-meta" />
      <span className="sr-only">Search</span>
      <KitInput
        ref={inputRef}
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-keyshortcuts={phone ? undefined : "/"}
        maxLength={100}
        enterKeyHint="search"
        className={cn("w-full pl-8 pointer-coarse:h-11", !phone && "pr-8")}
      />
      {!phone && value === "" && (
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-2 flex -translate-y-1/2">
          <Kbd>/</Kbd>
        </span>
      )}
    </label>
  );
};

/**
 * `ignored`: while a focused / linked shard is shown the filter doesn't apply, so it shows off and disabled, with why in a
 * KitTooltip hint (Greenhouse: disabled + the reason; review round 1, coverage P1).
 */
export const OnlyProfitable = ({ pressed, onChange, ignored }: { pressed: boolean; onChange: (pressed: boolean) => void; ignored?: string }) =>
  ignored ? (
    <KitTooltip label="Only profitable" hint={ignored}>
      <ToggleChip pressed={false} onChange={onChange} disabled>
        Only profitable
      </ToggleChip>
    </KitTooltip>
  ) : (
    <ToggleChip pressed={pressed} onChange={onChange} title={HELP.onlyProfitable}>
      Only profitable
    </ToggleChip>
  );

/** "Max spread" (page-wide; 0 = off). Junk and negatives are refused by the NumberField; an empty field is 0, as today. */
export const MaxSpread = ({ value, onChange, ignored }: { value: number; onChange: (value: number) => void; ignored?: string }) => {
  const id = useId();
  const field = (
    <NumberField
      id={id}
      label="Max spread"
      value={value}
      onChange={(next) => onChange(next ?? 0)}
      emptyValue={0}
      unit="%"
      min={0}
      step={10}
      width="w-20"
      disabled={!!ignored}
    />
  );
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <label htmlFor={id} className={cn("text-secondary whitespace-nowrap text-fg-muted", ignored && "opacity-40")}>
        Max spread
      </label>
      {ignored ? (
        <KitTooltip label="Max spread" hint={ignored}>
          {field}
        </KitTooltip>
      ) : (
        field
      )}
      <InfoHint title="Max spread" label="About Max spread">
        {HELP.maxSpread}
      </InfoHint>
    </div>
  );
};

/** Opens today's InventoryManagementModal: "Import inventory" while it is empty, "Manage inventory" after. */
export const InventoryButton = ({ hasInventory, onClick }: { hasInventory: boolean; onClick: () => void }) => (
  <KitButton variant="neutral" onClick={onClick} title={hasInventory ? HELP.manageInventory : HELP.importInventory}>
    <Package aria-hidden />
    {hasInventory ? "Manage inventory" : "Import inventory"}
  </KitButton>
);
