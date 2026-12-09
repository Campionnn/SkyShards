import { KitButton, KitLabel, Pill, SettingRow, SettingSwitchRow, cn } from "../../../components/ui";
import { useCustomPrices, useCustomRates } from "../../../hooks";
import { ImportBadge } from "../../import/ImportBadge";
import type { BadgeField } from "../../import/importText";
import { useCalculator } from "../context";
import { CustomHint, SectionFields } from "./SettingFields";
import { maxStatsPatch, railSections, resetStatsPatch, sectionLabel, sectionValue, type RailSection } from "./values";

// SETTINGS (mockup-spec §2.6; decisions 14/17): Greenhouse "More settings" rows — label, value, chevron — that expand in
// place, one at a time, so the result stays in view while editing. The import's "imported" / "edited" badges (today's
// ImportBadge) on Hunting Fortune, Safari Hunting Fortune and Shard Levels (Kuudra Tier's sits on its field inside Kraken
// Shard); the neutral "custom" pill + a "?" naming the Shards page on Custom rates / prices (D15). Max Stats · Reset Stats
// on the group label (F25 / F26). Normal: "Use Instant Buy Prices" is a direct switch row (F31).

/** The import badge of a row (ImportBadge renders nothing for a field the last import didn't write). */
const BADGE_OF: Partial<Record<RailSection, BadgeField>> = { fortune: "hunterFortune", safari: "safariFortune", levels: "shardLevels" };

/** How many shards use the player's own rate (Ironman) or price for the current price source (Normal). */
const useCustomCount = (): number => {
  const { form } = useCalculator();
  const { customRates } = useCustomRates();
  const { customPrices } = useCustomPrices(form.instantBuyPrices);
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

/** The rows alone (the phone's summary row expands these in place). `open`: the expanded row, one at a time. */
export const SettingRows = ({ open, onOpen }: { open: RailSection | null; onOpen: (section: RailSection | null) => void }) => {
  const { form, update } = useCalculator();
  const custom = useCustomCount();
  const ironMan = form.ironManView;
  return (
    <div className="-mx-1 space-y-px">
      {!ironMan && <SettingSwitchRow label="Use Instant Buy Prices" checked={form.instantBuyPrices} onChange={(on) => update({ instantBuyPrices: on })} />}
      {railSections(ironMan, custom).map((section) => {
        const badge = BADGE_OF[section];
        return (
          <SettingRow
            key={section}
            data-section={section}
            label={sectionLabel(section, ironMan)}
            value={sectionValue(section, form, custom)}
            expanded={open === section}
            onToggle={() => onOpen(open === section ? null : section)}
            adornment={
              badge ? (
                <ImportBadge field={badge} />
              ) : section === "custom" ? (
                <>
                  <Pill>custom</Pill>
                  <CustomHint />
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

export const SettingsGroup = ({ open, onOpen }: { open: RailSection | null; onOpen: (section: RailSection | null) => void }) => (
  <section aria-label="Settings" className="space-y-1">
    <KitLabel actions={<StatButtons className="-mr-1" />}>Settings</KitLabel>
    <SettingRows open={open} onOpen={onOpen} />
  </section>
);
