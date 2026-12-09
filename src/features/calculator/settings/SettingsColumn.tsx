import { useState } from "react";
import { Link } from "react-router-dom";
import { Divider, InfoHint, Segmented, SettingRow } from "../../../components/ui";
import { ImportEntry } from "../../import/ImportEntry";
import { FirstRunCard } from "../../profile/FirstRunCard";
import { useCalculator } from "../context";
import { FooterGroup } from "./FooterGroup";
import { InventoryGroup, InventoryLine } from "./InventoryGroup";
import { SettingRows, SettingsGroup, StatButtons } from "./SettingsGroup";
import { TargetsGroup } from "./TargetsGroup";
import { settingsSummary, type RailSection } from "./values";

// The settings column (docs/revamp/calculator-revamp.md §4 phase 2, mockup-spec §2; replaces CalculatorForm +
// InventoryPanel): h1 "Calculator" + "?", Import from Hypixel (Choose Profile on a first visit), TARGET SHARD(S), the
// profile, INVENTORY, SETTINGS rows that expand in place, Auto Save + Reset Everything. No outer card: uppercase KitLabel
// groups between Dividers (Greenhouse). The shell owns the column's width (17 rem), stickiness and scroll. Phones (layout
// "stack"): the search on the first screen, one inventory line and one summary row that expands the settings in place;
// every control 44 px on touch.

const Heading = () => (
  <header className="flex min-w-0 items-center gap-1.5">
    <h1 className="text-hero text-fg max-sm:text-title">Calculator</h1>
    <InfoHint title="How the Calculator works" label="How the Calculator works" width={300}>
      Pick a shard and how many; the calculator finds the fastest way (cheapest on the Normal profile) and updates as you change anything. New here?{" "}
      <Link to="/guide" className="hit-area focus-ring rounded-inner text-go-fg underline decoration-go-fg/40 underline-offset-[3px] hover:decoration-go-fg">
        Read the Guide
      </Link>
    </InfoHint>
  </header>
);

/** Import from Hypixel, or on a first visit today's Choose Profile card (Import inside it): the one profile picker then. */
const ImportOrFirstRun = () => {
  const { firstRun, form, chooseProfile } = useCalculator();
  if (firstRun) return <FirstRunCard current={form.ironManView ? "ironman" : "normal"} onChoose={chooseProfile} />;
  return <ImportEntry variant="settings" />;
};

type Profile = "ironman" | "normal";

/** Ironman Profile | Normal Profile (F14): a neutral Segmented; the shell swaps an untouched Craft Penalty with it. */
const ProfileSwitch = () => {
  const { form, update } = useCalculator();
  const current: Profile = form.ironManView ? "ironman" : "normal";
  return (
    <Segmented<Profile>
      label="Profile"
      value={current}
      onChange={(profile) => profile !== current && update({ ironManView: profile === "ironman" })}
      options={[
        { value: "ironman", label: "Ironman Profile" },
        { value: "normal", label: "Normal Profile" },
      ]}
      className="flex w-full [&>button]:flex-1 pointer-coarse:[&>button]:min-h-10"
    />
  );
};

const Rule = () => <Divider className="gap-0" />;

/** Phones: "Settings · HF 153 · 3 of 9 maxed · T5 · 0.8 s", expanding the rows (and Auto Save / Reset Everything) in place. */
const PhoneSettings = () => {
  const { form } = useCalculator();
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState<RailSection | null>(null);
  return (
    <section aria-label="Settings">
      <SettingRow
        variant="summary"
        data-settings-summary
        label="Settings"
        value={settingsSummary(form)}
        panelLabel="Settings"
        expanded={expanded}
        onToggle={() => setExpanded((on) => !on)}
      >
        <div className="space-y-3">
          <SettingRows open={open} onOpen={setOpen} />
          <StatButtons className="-ml-2" />
          <Rule />
          <FooterGroup />
        </div>
      </SettingRow>
    </section>
  );
};

export const SettingsColumn = () => {
  const { layout, firstRun } = useCalculator();
  // Which settings row is open (one at a time); kept here so it survives the rows re-rendering.
  const [open, setOpen] = useState<RailSection | null>(null);
  if (layout === "stack")
    return (
      <div data-settings-column="phone" className="flex min-w-0 flex-col gap-4">
        <Heading />
        <ImportOrFirstRun />
        <TargetsGroup />
        {!firstRun && <ProfileSwitch />}
        <InventoryLine />
        <PhoneSettings />
      </div>
    );
  return (
    <div data-settings-column="desktop" className="flex min-w-0 flex-col gap-3">
      <Heading />
      <ImportOrFirstRun />
      <TargetsGroup />
      <Rule />
      {/* First visit: Choose Profile is the profile picker; the Segmented comes back once a profile is chosen. */}
      {!firstRun && (
        <>
          <ProfileSwitch />
          <Rule />
        </>
      )}
      <InventoryGroup />
      <Rule />
      <SettingsGroup open={open} onOpen={setOpen} />
      <Rule />
      <FooterGroup />
    </div>
  );
};
