import { useState } from "react";
import { loadClosedSettings, saveClosedSettings } from "../../../utilities";
import { Link } from "react-router-dom";
import { Divider, InfoHint, Pill, Segmented, SettingRow } from "../../../components/ui";
import { ImportEntry } from "../../import/ImportEntry";
import { FirstRunCard } from "../../profile/FirstRunCard";
import { SHARED_TEXT } from "../../share/shareText";
import { useCalculator } from "../context";
import { FooterGroup } from "./FooterGroup";
import { InventoryGroup, InventoryLine } from "./InventoryGroup";
import { SettingRows, SettingsGroup, StatButtons } from "./SettingsGroup";
import { TargetsGroup } from "./TargetsGroup";
import { settingsSummary, type RailSection } from "./values";

// The settings column (docs/revamp/calculator-revamp.md §4 phase 2, mockup-spec §2; replaces CalculatorForm +
// InventoryPanel): h1 "Calculator" + "?", Import from Hypixel (Choose Profile on a first visit), TARGET SHARD(S), the
// profile, INVENTORY, SETTINGS rows (open by default on desktop, each closable and remembered), Auto Save + Reset Everything. No outer card: uppercase KitLabel
// groups between Dividers (Greenhouse). The shell owns the column's width (17 rem), stickiness and scroll. Phones (layout
// "stack"): the search on the first screen, one inventory line and one summary row that expands the settings in place;
// every control 44 px on touch. A shared link's view (S8): the "Shared" pill by the h1, no Import entry / Choose Profile,
// no Auto Save / Reset Everything footer.

/**
 * h1 "Calculator" + "?"; a shared link's view adds the "Shared" pill, so the page still says what it is once the banner has
 * scrolled away (share review P2-1). Also the heading of the shared view's loading bones.
 */
export const SettingsHeading = ({ shared = false }: { shared?: boolean }) => (
  <header className="flex min-w-0 items-center gap-1.5">
    <h1 className="text-hero text-fg max-sm:text-title">Calculator</h1>
    <InfoHint title="How the Calculator works" label="How the Calculator works" width={300}>
      Pick a shard and how many; the calculator finds the fastest way (cheapest on the Normal profile) and updates as you change anything. New here?{" "}
      <Link
        to="/guide#calculator"
        className="hit-area focus-ring rounded-inner text-go-fg underline decoration-go-fg/40 underline-offset-[3px] hover:decoration-go-fg"
      >
        Read the Guide
      </Link>
    </InfoHint>
    {shared && (
      <Pill strong className="ml-1">
        {SHARED_TEXT.pill}
      </Pill>
    )}
  </header>
);

const Heading = () => <SettingsHeading shared={useCalculator().shared !== null} />;

/**
 * Import from Hypixel, or on a first visit today's Choose Profile card (Import inside it): the one profile picker then.
 * Neither in a shared view (the import is about the player's own data; the link carries its profile).
 */
const ImportOrFirstRun = () => {
  const { firstRun, form, chooseProfile, shared } = useCalculator();
  if (shared) return null;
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
  const { form, shared } = useCalculator();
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
          <SettingRows isOpen={(section) => open === section} onToggle={(section) => setOpen(open === section ? null : section)} />
          <StatButtons className="-ml-2" />
          {/* Not in a shared view: nothing there is saved (its banner says so, once). */}
          {!shared && (
            <>
              <Rule />
              <FooterGroup />
            </>
          )}
        </div>
      </SettingRow>
    </section>
  );
};

export const SettingsColumn = () => {
  const { layout, firstRun, shared } = useCalculator();
  // Desktop: every settings row open unless the player closed it (owner, 2026-12-14: "have the settings open by default";
  // the closed ones are remembered, `calculator_closed_settings`).
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(loadClosedSettings()));
  const toggleRow = (section: RailSection) => {
    const next = new Set(closed);
    if (!next.delete(section)) next.add(section);
    setClosed(next);
    saveClosedSettings([...next]);
  };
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
      <SettingsGroup isOpen={(section) => !closed.has(section)} onToggle={toggleRow} />
      {/* Auto Save / Reset Everything: not in a shared view (nothing there is saved; its banner says so, once). */}
      {!shared && (
        <>
          <Rule />
          <FooterGroup />
        </>
      )}
    </div>
  );
};
