import { BottomSheet, KitButton, KitLabel, ToggleChip } from "../../components/ui";
import { RARITIES, RARITY_LABEL, TYPE_FILTERS, TYPE_LABEL, type OverrideKind, type Rarity, type TypeFilter } from "./model";
import { showShardsText, type OverrideCounts } from "./text";
import { ChangedChip, OtherChanges, ResetAll } from "./Toolbar";

// The phone's filter sheet (NOTES "Phone"): Rarity and Type as touch chips, and — when anything is changed — "Your numbers":
// Changed (+ the other modes' changes) and Reset all, in one sheet docked above the adhesion ad (the kit BottomSheet: modal,
// Escape and the scrim close it, focus returns). Filters apply at once; "Show N shards" closes it. Reset all closes it
// first, then focus moves to the toast's Undo (the page does that).

export interface FilterSheetProps {
  rarity: Rarity | "all";
  onRarity: (value: Rarity | "all") => void;
  type: TypeFilter;
  onType: (value: TypeFilter) => void;
  kind: OverrideKind;
  counts: OverrideCounts;
  changed: boolean;
  onChanged: (on: boolean) => void;
  onOtherMode: (kind: OverrideKind) => void;
  onResetAll: () => void;
  /** Rows the filters leave (the close button says it). */
  count: number;
  onClose: () => void;
}

export const FilterSheet = ({
  rarity,
  onRarity,
  type,
  onType,
  kind,
  counts,
  changed,
  onChanged,
  onOtherMode,
  onResetAll,
  count,
  onClose,
}: FilterSheetProps) => {
  const yours = changed || counts.rate + counts.buyOrder + counts.instantBuy > 0;
  return (
    <BottomSheet title="Filters" onClose={onClose}>
      <div data-filter-sheet className="space-y-4 px-4 pt-3 pb-4">
        <section>
          <KitLabel className="mb-2">Rarity</KitLabel>
          <div role="group" aria-label="Rarity" className="flex flex-wrap gap-2">
            {(["all", ...RARITIES] as const).map((option) => (
              <ToggleChip key={option} size="touch" pressed={rarity === option} onChange={() => onRarity(option)}>
                {option === "all" ? "All Rarities" : RARITY_LABEL[option]}
              </ToggleChip>
            ))}
          </div>
        </section>
        <section>
          <KitLabel className="mb-2">Type</KitLabel>
          <div role="group" aria-label="Type" className="flex flex-wrap gap-2">
            {TYPE_FILTERS.map((option) => (
              <ToggleChip key={option} size="touch" pressed={type === option} onChange={() => onType(option)}>
                {TYPE_LABEL[option]}
              </ToggleChip>
            ))}
          </div>
        </section>
        {yours && (
          <section>
            <KitLabel className="mb-2">Your numbers</KitLabel>
            <div className="flex flex-wrap items-center gap-2">
              <ChangedChip kind={kind} counts={counts} on={changed} onChange={onChanged} touch />
              <ResetAll kind={kind} count={counts[kind]} onReset={onResetAll} touch />
            </div>
            <div className="mt-1">
              <OtherChanges kind={kind} counts={counts} onGo={onOtherMode} touch />
            </div>
          </section>
        )}
        <KitButton variant="primary" size="touch" className="w-full" onClick={onClose}>
          {showShardsText(count)}
        </KitButton>
      </div>
    </BottomSheet>
  );
};
