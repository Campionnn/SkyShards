import { KitButton, KitLabel, Pill, SettingRow, SettingSwitchRow, cn } from "../../../components/ui";
import { useCustomPrices, useCustomRates } from "../../../hooks";
import { ImportBadge } from "../../import/ImportBadge";
import type { BadgeField } from "../../import/importText";
import { useCalculator } from "../context";
import { CustomHint, SectionFields } from "./SettingFields";
import { maxStatsPatch, railSections, resetStatsPatch, sectionLabel, sectionValue, type RailSection } from "./values";

// SETTINGS (mockup-spec §2.6; decisions 14/17): Greenhouse "More settings" rows — label, value, chevron — that expand in
// place. Desktop: every row open by default, each closable, the closed ones remembered (owner, 2026-12-14); phones: one at
// a time inside the Settings summary. The import's "imported" / "edited" badges (today's
// ImportBadge) on Hunting Fortune, Safari Hunting Fortune and Shard Levels (Kuudra Tier's sits on its field inside Kraken
// Shard); the neutral "custom" pill + a "?" naming the Shards page on Custom rates / prices (D15). Max Stats · Reset Stats
// on the group label (F25 / F26). Normal: "Use Instant Buy Prices" is a direct switch row (F31).

/** The import badge of a row (ImportBadge renders nothing for a field the last import didn't write). */
const BADGE_OF: Partial<Record<RailSection, BadgeField>> = { fortune: "hunterFortune", safari: "safariFortune", levels: "shardLevels" };

/** How many shards use the player's own rate (Ironman) or price for the current price source (Normal); a shared view: the link's. */
const useCustomCount = (): number => {
  const { form, shared } = useCalculator();
  const { customRates } = useCustomRates();
  const { customPrices } = useCustomPrices(form.instantBuyPrices);
  if (shared) return shared.customCount;
  return form.ironManView ? Object.values(customRates).filter((rate) => rate !== undefined).length : customPrices.size;
};

export const StatButtons = ({ className }: { className?: string }) => {
  const { form, update } = useCalculator();
  return (
    <span className={cn("flex shrink-0 gap-0.5", className)}>
      <KitButton variant="ghost" onClick={() => update(maxStatsPatch())} className="px-2 pointer-coarse:h-11">
        Max Stats
      </KitButton>
      <KitButton variant="ghost" onClick={() => update(resetStatsPatch(form.ironManView))} className="px-2 pointer-coarse:h-11">
        Reset Stats
      </KitButton>
    </span>
  );
};

/** Which rows are open and how a row toggles: desktop = every row open unless the player closed it (remembered); phone = one at a time. */
export interface RowsOpen {
  isOpen: (section: RailSection) => boolean;
  onToggle: (section: RailSection) => void;
}

/** The rows alone (the phone's summary row expands these in place). */
export const SettingRows = ({ isOpen, onToggle }: RowsOpen) => {
  const { form, update, shared } = useCalculator();
  const custom = useCustomCount();
  const ironMan = form.ironManView;
  return (
    <div className="-mx-1 space-y-px">
      {!ironMan && <SettingSwitchRow label="Use Instant Buy Prices" checked={form.instantBuyPrices} onChange={(on) => update({ instantBuyPrices: on })} />}
      {railSections(ironMan, custom).map((section) => {
        // A shared view shows the link's values: the import's badges (about the player's own form) don't apply.
        const badge = shared ? undefined : BADGE_OF[section];
        return (
          <SettingRow
            key={section}
            data-section={section}
            label={sectionLabel(section, ironMan)}
            value={sectionValue(section, form, custom)}
            expanded={isOpen(section)}
            onToggle={() => onToggle(section)}
            adornment={
              badge ? (
                <ImportBadge field={badge} />
              ) : section === "custom" ? (
                <>
                  <Pill>custom</Pill>
                  {/* "Set on the Shards page…": the player's own; a shared view's are the link's (its fields say so). */}
                  {!shared && <CustomHint />}
                </>
              ) : undefined
            }
          >
            <SectionFields section={section} custom={custom} />
          </SettingRow>
        );
      })}
    </div>
  );
};

export const SettingsGroup = (rows: RowsOpen) => (
  <section aria-label="Settings" className="space-y-1">
    <KitLabel actions={<StatButtons className="-mr-1" />}>Settings</KitLabel>
    <SettingRows {...rows} />
  </section>
);
